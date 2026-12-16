// SPDX-License-Identifier: MIT OR Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { documentCountUnavailable, documentCountsFromReply, formatDocumentCounts } from '../packages/ui/dist/index.js';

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
