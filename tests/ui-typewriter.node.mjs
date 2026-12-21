// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { TYPEWRITER_ANCHOR, typewriterChord, typewriterLabel, typewriterScroll, typewriterStateLabel } from '../packages/ui/dist/index.js';

const chord = (patch) => ({
  key: 't', code: 'KeyT', shiftKey: true, ctrlKey: true, metaKey: false, altKey: false, repeat: false, isComposing: false, ...patch,
});

test('OSR-336 typewriter labels are Russian and English and the state is distinct', () => {
  assert.equal(typewriterLabel('ru'), 'Печатная машинка');
  assert.equal(typewriterLabel('en'), 'Typewriter');
  assert.notEqual(typewriterLabel('ru'), typewriterLabel('en'));
  assert.equal(typewriterStateLabel('ru', true), 'Печатная машинка включена');
  assert.equal(typewriterStateLabel('ru', false), 'Печатная машинка выключена');
  assert.equal(typewriterStateLabel('en', true), 'Typewriter on');
  assert.equal(typewriterStateLabel('en', false), 'Typewriter off');
  assert.notEqual(typewriterStateLabel('ru', true), typewriterStateLabel('ru', false));
  assert.notEqual(typewriterStateLabel('en', true), typewriterStateLabel('en', false));
});

test('OSR-336 the typewriter chord is Ctrl or Cmd Shift T and ignores repeats and composition', () => {
  assert.equal(TYPEWRITER_ANCHOR, 0.5);
  assert.equal(typewriterChord(chord({})), true);
  assert.equal(typewriterChord(chord({ key: 'T' })), true);
  assert.equal(typewriterChord(chord({ key: 'е', code: 'KeyT' })), true);
  assert.equal(typewriterChord(chord({ ctrlKey: false, metaKey: true })), true);
  assert.equal(typewriterChord(chord({ ctrlKey: true, metaKey: true })), false);
  assert.equal(typewriterChord(chord({ shiftKey: false })), false);
  assert.equal(typewriterChord(chord({ altKey: true })), false);
  assert.equal(typewriterChord(chord({ repeat: true })), false);
  assert.equal(typewriterChord(chord({ isComposing: true })), false);
  assert.equal(typewriterChord(chord({ key: 'f', code: 'KeyF' })), false);
});

test('OSR-336 typewriter scroll holds the caret line and clamps at the document edges', () => {
  const held = typewriterScroll({ scrollTop: 400, maxScroll: 1000, clientHeight: 200, caretTop: 90, caretHeight: 20 });
  assert.equal(held.scrollTop, 400);
  assert.equal(held.caretTop, 90);
  assert.equal(held.anchored, true);

  const middle = typewriterScroll({ scrollTop: 100, maxScroll: 1000, clientHeight: 200, caretTop: 180, caretHeight: 20 });
  assert.equal(middle.scrollTop, 190);
  assert.equal(middle.caretTop, 90);
  assert.equal(middle.anchored, true);
  assert.ok(Math.abs(middle.caretTop + 10 - 100) <= 20);

  const top = typewriterScroll({ scrollTop: 0, maxScroll: 1000, clientHeight: 200, caretTop: 8, caretHeight: 20 });
  assert.equal(top.scrollTop, 0);
  assert.equal(top.caretTop, 8);
  assert.equal(top.anchored, false);
  assert.ok(top.caretTop >= 0 && top.caretTop + 20 <= 200);

  const bottom = typewriterScroll({ scrollTop: 800, maxScroll: 800, clientHeight: 200, caretTop: 160, caretHeight: 20 });
  assert.equal(bottom.scrollTop, 800);
  assert.ok(bottom.scrollTop <= 800);
  assert.equal(bottom.caretTop, 160);
  assert.equal(bottom.anchored, false);
  assert.ok(bottom.caretTop >= 0 && bottom.caretTop + 20 <= 200);

  const tall = typewriterScroll({ scrollTop: 0, maxScroll: 400, clientHeight: 100, caretTop: 0, caretHeight: 180 });
  assert.equal(tall.scrollTop, 0);
  assert.ok(tall.caretTop >= 0);
  assert.ok(tall.scrollTop <= 400);
});
