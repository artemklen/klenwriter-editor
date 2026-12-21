// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  commitWordGoal, documentCountUnavailable, documentCountsFromReply, formatDocumentCounts,
  formatWordGoalAnnouncement, formatWordGoalProgress, formatWordGoalRejection, isPositiveWordGoal,
  nextWordGoalAnnouncement, parseWordGoal, wordGoalProgress,
} from '../packages/ui/dist/index.js';

test('OSR-331 formatDocumentCounts uses Russian and English number forms', () => {
  const forms = [
    [0, '0 слов, 0 символов', '0 words, 0 characters'],
    [1, '1 слово, 1 символ', '1 word, 1 character'],
    [2, '2 слова, 2 символа', '2 words, 2 characters'],
    [3, '3 слова, 3 символа', '3 words, 3 characters'],
    [4, '4 слова, 4 символа', '4 words, 4 characters'],
    [5, '5 слов, 5 символов', '5 words, 5 characters'],
    [11, '11 слов, 11 символов', '11 words, 11 characters'],
    [12, '12 слов, 12 символов', '12 words, 12 characters'],
    [14, '14 слов, 14 символов', '14 words, 14 characters'],
    [21, '21 слово, 21 символ', '21 words, 21 characters'],
    [22, '22 слова, 22 символа', '22 words, 22 characters'],
    [25, '25 слов, 25 символов', '25 words, 25 characters'],
    [101, '101 слово, 101 символ', '101 words, 101 characters'],
    [111, '111 слов, 111 символов', '111 words, 111 characters'],
    [112, '112 слов, 112 символов', '112 words, 112 characters'],
  ];
  for (const [count, ru, en] of forms) {
    const counts = { wordCount: count, characterCount: count };
    assert.equal(formatDocumentCounts('ru', counts), ru, `ru ${count}`);
    assert.equal(formatDocumentCounts('en', counts), en, `en ${count}`);
  }
  assert.equal(formatDocumentCounts('ru', { wordCount: 1, characterCount: 5 }), '1 слово, 5 символов');
  assert.equal(formatDocumentCounts('en', { wordCount: 2, characterCount: 1 }), '2 words, 1 character');
});

test('OSR-331 documentCountsFromReply accepts only a complete non-negative pair', () => {
  assert.deepEqual(documentCountsFromReply({ status: 'accepted', word_count: 2, character_count: 9, full_text: 'из-за' }), {
    wordCount: 2, characterCount: 9,
  });
  assert.equal(documentCountsFromReply({ status: 'refused', diagnostic: { code: 'kwdj.projection_refused' } }), null);
  assert.equal(documentCountsFromReply({ status: 'accepted', word_count: 4 }), null);
  assert.equal(documentCountsFromReply({ status: 'accepted', character_count: 4 }), null);
  assert.equal(documentCountsFromReply({ status: 'accepted', word_count: 1.5, character_count: 1 }), null);
  assert.equal(documentCountsFromReply({ status: 'accepted', word_count: -1, character_count: 1 }), null);
  assert.equal(documentCountsFromReply({ status: 'accepted', word_count: '2', character_count: 2 }), null);
  assert.equal(documentCountsFromReply(null), null);
  assert.equal(documentCountUnavailable('ru'), 'Объём недоступен');
  assert.equal(documentCountUnavailable('en'), 'Count unavailable');
  assert.equal(/\d/.test(documentCountUnavailable('ru')), false);
  assert.equal(/\d/.test(documentCountUnavailable('en')), false);
});

test('OSR-332 wordGoalProgress is below, exactly at, and above the goal', () => {
  const below = wordGoalProgress(12, 2000);
  assert.deepEqual(below, { words: 12, goal: 2000, ratio: 12 / 2000, remaining: 1988, reached: false, over: 0, state: 'below' });
  const met = wordGoalProgress(2000, 2000);
  assert.deepEqual(met, { words: 2000, goal: 2000, ratio: 1, remaining: 0, reached: true, over: 0, state: 'met' });
  const over = wordGoalProgress(2001, 2000);
  assert.deepEqual(over, { words: 2001, goal: 2000, ratio: 2001 / 2000, remaining: 0, reached: true, over: 1, state: 'over' });
  assert.equal(wordGoalProgress(0, 10).state, 'below');
  assert.equal(wordGoalProgress(0, 10).remaining, 10);
  assert.equal(formatWordGoalProgress('ru', 12, 2000), '12 из 2000, осталось 1988 слов');
  assert.equal(formatWordGoalProgress('en', 12, 2000), '12 of 2000, 1988 words remaining');
  assert.equal(formatWordGoalProgress('ru', 1, 21), '1 из 21, осталось 20 слов');
  assert.equal(formatWordGoalProgress('ru', 2, 5), '2 из 5, осталось 3 слова');
  assert.equal(formatWordGoalProgress('ru', 4, 5), '4 из 5, осталось 1 слово');
  assert.equal(formatWordGoalProgress('ru', 10, 21), '10 из 21, осталось 11 слов');
  assert.equal(formatWordGoalProgress('en', 1, 2), '1 of 2, 1 word remaining');
  assert.equal(formatWordGoalProgress('ru', 2000, 2000), 'Цель достигнута, 2000 из 2000');
  assert.equal(formatWordGoalProgress('en', 2000, 2000), 'Goal reached, 2000 of 2000');
  assert.equal(formatWordGoalProgress('ru', 2001, 2000), 'Цель достигнута, 2001 из 2000, на 1 слово больше');
  assert.equal(formatWordGoalProgress('ru', 2002, 2000), 'Цель достигнута, 2002 из 2000, на 2 слова больше');
  assert.equal(formatWordGoalProgress('ru', 2005, 2000), 'Цель достигнута, 2005 из 2000, на 5 слов больше');
  assert.equal(formatWordGoalProgress('en', 2002, 2000), 'Goal reached, 2002 of 2000, 2 words over');
  assert.equal(formatWordGoalProgress('en', 2001, 2000), 'Goal reached, 2001 of 2000, 1 word over');
});

test('OSR-332 parseWordGoal rejects zero, negative, fraction, and non-numeric input and keeps the previous goal', () => {
  assert.deepEqual(parseWordGoal('2000'), { ok: true, words: 2000 });
  assert.deepEqual(parseWordGoal('  2 000  '), { ok: true, words: 2000 });
  assert.deepEqual(parseWordGoal('2\u00A0000'), { ok: true, words: 2000 });
  assert.deepEqual(parseWordGoal('0002'), { ok: true, words: 2 });
  assert.equal(isPositiveWordGoal(2000), true);
  assert.equal(isPositiveWordGoal(0), false);
  assert.equal(isPositiveWordGoal(-1), false);
  assert.equal(isPositiveWordGoal(1.5), false);
  assert.equal(isPositiveWordGoal('2000'), false);
  const refused = [
    ['', 'empty'],
    ['   ', 'empty'],
    ['0', 'zero'],
    ['00', 'zero'],
    ['-1', 'negative'],
    ['-0', 'negative'],
    ['1.5', 'fraction'],
    ['1,5', 'fraction'],
    ['1.0', 'fraction'],
    ['abc', 'not_a_number'],
    ['2a', 'not_a_number'],
    ['+10', 'not_a_number'],
    ['1e3', 'not_a_number'],
  ];
  for (const [input, reason] of refused) {
    assert.deepEqual(parseWordGoal(input), { ok: false, reason }, input);
    assert.deepEqual(commitWordGoal(40, input), { ok: false, words: 40, reason }, input);
    assert.deepEqual(commitWordGoal(null, input), { ok: false, words: null, reason }, input);
    assert.equal(formatWordGoalRejection('ru', reason).length > 0, true, input);
    assert.equal(formatWordGoalRejection('en', reason).length > 0, true, input);
    assert.notEqual(formatWordGoalRejection('ru', reason), formatWordGoalRejection('en', reason), input);
  }
  assert.equal(commitWordGoal(40, '2000').words, 2000);
  assert.equal(formatWordGoalRejection('ru', 'zero'), 'Цель должна быть больше нуля');
  assert.equal(formatWordGoalRejection('en', 'negative'), 'Goal cannot be negative');
  assert.equal(formatWordGoalRejection('ru', 'fraction'), 'Цель должна быть целым числом');
  assert.equal(formatWordGoalRejection('en', 'not_a_number'), 'Goal must be a whole number of words');
  assert.equal(formatWordGoalRejection('ru', 'empty'), 'Введите целое число слов больше нуля');
});

test('OSR-332 a reached goal is announced once until the count drops below it', () => {
  let announced = false;
  const step = (words, goal) => {
    const next = nextWordGoalAnnouncement(announced, words, goal, 'ru');
    announced = next.announced;
    return next.text;
  };
  assert.equal(step(9, 10), null);
  assert.equal(announced, false);
  assert.equal(step(10, 10), 'Цель достигнута: 10 из 10');
  assert.equal(step(11, 10), null);
  assert.equal(step(12, 10), null);
  assert.equal(announced, true);
  assert.equal(step(9, 10), null);
  assert.equal(announced, false);
  assert.equal(step(10, 10), 'Цель достигнута: 10 из 10');
  assert.equal(nextWordGoalAnnouncement(false, 4, null, 'en').text, null);
  assert.equal(formatWordGoalAnnouncement('en', 4, 4), 'Goal reached: 4 of 4');
  assert.equal(nextWordGoalAnnouncement(true, 4, 4, 'en').text, null);
});
