// SPDX-License-Identifier: MIT OR Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectFindSegments, findCaseLabel, findFold, findMatches, findQueryLabel, formatFindStatus,
} from '../packages/ui/dist/index.js';

const node = (id, primitive, text, children = []) => [id, { id, primitive, text, children }];

test('OSR-333 find matches across mark boundaries and not across hard_break', () => {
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
  assert.equal(findMatches(broken, 'клён', false).length, 0);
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
