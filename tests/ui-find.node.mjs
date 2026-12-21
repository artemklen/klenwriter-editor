// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectFindSegments, findCaseLabel, findFold, findMatches, findQueryLabel, findReplaceAllLabel,
  findReplaceBlockedLabel, findReplaceLabel, findReplaceOneLabel, findSpanProtected, formatFindStatus,
  formatReplaceResult, replacementKeepsQuery,
} from '../packages/ui/dist/index.js';

const node = (id, primitive, text, children = []) => [id, { id, primitive, text, children }];

test('OSR-333 / OSR-365 find matches across mark boundaries and inline hard breaks', () => {
  const marked = collectFindSegments('root', new Map([
    node('root', 'root', null, ['p']),
    node('p', 'text_block', null, ['a', 'b']),
    node('a', 'text', 'Кл'),
    node('b', 'text', 'ён'),
  ]));
  const across = findMatches(marked, 'клён', false);
  assert.equal(across.length, 1);
  assert.deepEqual(across[0].spans, [
    { node: 'a', from: 0, to: 2 },
    { node: 'b', from: 0, to: 2 },
  ]);

  const broken = collectFindSegments('root', new Map([
    node('root', 'root', null, ['p']),
    node('p', 'text_block', null, ['a', 'br', 'b']),
    node('a', 'text', 'кл'),
    node('br', 'hard_break', null),
    node('b', 'text', 'ён'),
  ]));
  assert.deepEqual(findMatches(broken, 'клён', false), across);
  assert.equal(findMatches(broken, 'кл ён', false).length, 0);
  assert.equal(findMatches(broken, 'кл\nён', false).length, 0);
  assert.equal(findMatches(broken, 'кл', false).length, 1);
  assert.equal(findMatches(broken, 'ён', false).length, 1);
  assert.deepEqual(findMatches(broken, 'кл', false)[0].spans, [{ node: 'a', from: 0, to: 2 }]);
});

test('OSR-333 find does not join text across blocks and treats atoms as boundaries', () => {
  const blocks = collectFindSegments('root', new Map([
    node('root', 'root', null, ['a', 'b']),
    node('a', 'text_block', null, ['ta']),
    node('ta', 'text', 'кл'),
    node('b', 'text_block', null, ['tb']),
    node('tb', 'text', 'ён'),
  ]));
  assert.equal(findMatches(blocks, 'клён', false).length, 0);

  const atom = collectFindSegments('root', new Map([
    node('root', 'root', null, ['p']),
    node('p', 'text_block', null, ['a', 'img', 'b']),
    node('a', 'text', 'ab'),
    node('img', 'inline_atom', null),
    node('b', 'text', 'cd'),
  ]));
  assert.equal(findMatches(atom, 'abcd', false).length, 0);
  assert.equal(findMatches(atom, 'ab', true).length, 1);
});

test('OSR-333 find ignores case unless the author asks, and keeps offsets', () => {
  assert.equal(findFold('Клён'), 'клён');
  assert.equal(findFold('ЁЖ'), 'ёж');
  assert.equal(findFold('𐐀Ё'), '𐐨ё');
  const segments = collectFindSegments('root', new Map([
    node('root', 'root', null, ['p']),
    node('p', 'text_block', null, ['t']),
    node('t', 'text', 'Клён и клён'),
  ]));
  const loose = findMatches(segments, 'клён', false);
  assert.equal(loose.length, 2);
  assert.deepEqual(loose.map(match => [match.from, match.to]), [[0, 4], [7, 11]]);
  assert.equal(findMatches(segments, 'клён', true).length, 1);
  assert.equal(findMatches(segments, 'Клён', true)[0].from, 0);
  assert.equal(findMatches(segments, '', false).length, 0);
  assert.equal(findMatches(segments, 'клён и', false).length, 1);
});

test('OSR-383 both lowercase sigmas match uppercase across marks without shifting UTF-16 offsets', () => {
  const segments = collectFindSegments('p', new Map([
    node('p', 'text_block', null, ['a', 'b']),
    node('a', 'text', '🎵κόσμο'),
    node('b', 'text', 'ς ΚΌΣΜΟΣ'),
  ]));
  for (const query of ['κόσμος', 'κόσμοσ', 'ΚΌΣΜΟΣ']) {
    const matches = findMatches(segments, query, false);
    assert.deepEqual(matches.map(hit => [hit.from, hit.to]), [[2, 8], [9, 15]]);
    assert.deepEqual(matches[0].spans, [
      { node: 'a', from: 2, to: 7 },
      { node: 'b', from: 0, to: 1 },
    ]);
    assert.deepEqual(matches[1].spans, [{ node: 'b', from: 2, to: 8 }]);
  }
  assert.equal(findMatches(segments, 'κόσμοσ', true).length, 0);
  assert.equal(replacementKeepsQuery('κόσμος', 'ΚΌΣΜΟΣ', false), true);
});

test('OSR-333 find status and case labels are Russian and English', () => {
  assert.equal(formatFindStatus('ru', 0, 0), 'Ничего не найдено');
  assert.equal(formatFindStatus('en', 0, 0), 'Nothing found');
  assert.equal(formatFindStatus('ru', 5, 1), '2 из 5');
  assert.equal(formatFindStatus('en', 5, 1), '2 of 5');
  assert.equal(findQueryLabel('ru'), 'Поиск по главе');
  assert.equal(findQueryLabel('en'), 'Find in chapter');
  assert.equal(findCaseLabel('ru', false), 'Регистр: не учитывать');
  assert.equal(findCaseLabel('ru', true), 'Регистр: учитывать');
  assert.equal(findCaseLabel('en', false), 'Case: ignore');
  assert.equal(findCaseLabel('en', true), 'Case: match');
  assert.notEqual(findCaseLabel('ru', false), findCaseLabel('ru', true));
});

test('OSR-333 find steps wrap in document order', () => {
  const segments = collectFindSegments('root', new Map([
    node('root', 'root', null, ['p']),
    node('p', 'text_block', null, ['t']),
    node('t', 'text', 'aa aa aa'),
  ]));
  const matches = findMatches(segments, 'aa', true);
  assert.equal(matches.length, 3);
  const step = (index, delta) => (index + delta + matches.length) % matches.length;
  assert.equal(step(2, 1), 0);
  assert.equal(step(0, -1), 2);
  assert.deepEqual(matches.map(match => match.from), [0, 3, 6]);
});

test('OSR-334 replace labels, protected spans, and the announced result', () => {
  assert.equal(findReplaceLabel('ru'), 'Заменить на');
  assert.equal(findReplaceLabel('en'), 'Replace with');
  assert.equal(findReplaceOneLabel('ru'), 'Заменить');
  assert.equal(findReplaceOneLabel('en'), 'Replace');
  assert.equal(findReplaceAllLabel('ru'), 'Заменить все');
  assert.equal(findReplaceAllLabel('en'), 'Replace all');
  assert.equal(findReplaceBlockedLabel('ru', 'readonly'), 'Замена недоступна: только чтение');
  assert.equal(findReplaceBlockedLabel('en', 'readonly'), 'Replace is unavailable: read-only');
  assert.equal(findReplaceBlockedLabel('ru', 'disabled'), 'Замена недоступна: редактор выключен');
  assert.equal(findReplaceBlockedLabel('en', 'disabled'), 'Replace is unavailable: editor is off');
  assert.equal(findSpanProtected([['org.klenwriter.kwdj/strong']]), false);
  assert.equal(findSpanProtected([['org.klenwriter.kwdj/link'], ['org.klenwriter.kwdj/reference_link']]), true);
  assert.equal(replacementKeepsQuery('кот', 'пёс', false), false);
  assert.equal(replacementKeepsQuery('кот', '', false), false);
  assert.equal(replacementKeepsQuery('кот', 'котёнок', false), true);
  assert.equal(replacementKeepsQuery('кот', 'КОТёнок', false), true);
  assert.equal(replacementKeepsQuery('кот', 'КОТёнок', true), false);
  assert.equal(formatReplaceResult('ru', 2, 1), 'Заменено 2. Пропущено 1');
  assert.equal(formatReplaceResult('en', 1, 0), 'Replaced 1');
  assert.equal(formatReplaceResult('en', 0, 1), 'Skipped 1');
  assert.equal(formatReplaceResult('ru', 0, 0), 'Нечего заменять');
});

test('OSR-365 keeps source offsets through consecutive breaks and resets at a block edge', () => {
  const segments = collectFindSegments('root', new Map([
    node('root', 'root', null, ['p', 'q']),
    node('p', 'text_block', null, ['start', 'a', 'one', 'two', 'b', 'end']),
    node('q', 'text_block', null, ['c']),
    ...['start', 'one', 'two', 'end'].map(id => node(id, 'hard_break', null)),
    node('a', 'text', '🌿кл'), node('b', 'text', 'ён!'), node('c', 'text', 'дальше'),
  ]));
  assert.deepEqual(segments.map(s => s.text), ['🌿клён!', 'дальше']);
  assert.deepEqual(findMatches(segments, 'клён', true)[0].spans, [
    { node: 'a', from: 2, to: 4 }, { node: 'b', from: 0, to: 2 },
  ]);
  assert.equal(findMatches(segments, '!дальше', true).length, 0);
});
