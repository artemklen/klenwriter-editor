// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FOCUS_TEXT_CONTRAST, contrastRatio, dimInk, focusLabel, focusPointId, focusStateLabel, sameRgb,
} from '../packages/ui/dist/index.js';

const rgb = (hex) => [0, 2, 4].map(index => parseInt(hex.slice(index + 1, index + 3), 16) / 255);

const themes = {
  light: { ink: rgb('#342c23'), paper: rgb('#fff9ec') },
  dark: { ink: rgb('#f7f1e8'), paper: rgb('#28272a') },
  contrast: { ink: rgb('#ffffff'), paper: rgb('#000000') },
  defaultInk: { ink: rgb('#17201c'), paper: rgb('#ffffff') },
};

test('OSR-335 focus labels are Russian and English and the state is distinct', () => {
  assert.equal(focusLabel('ru'), 'Режим фокуса');
  assert.equal(focusLabel('en'), 'Focus mode');
  assert.notEqual(focusLabel('ru'), focusLabel('en'));
  assert.equal(focusStateLabel('ru', true), 'Режим фокуса включён');
  assert.equal(focusStateLabel('ru', false), 'Режим фокуса выключен');
  assert.equal(focusStateLabel('en', true), 'Focus mode on');
  assert.equal(focusStateLabel('en', false), 'Focus mode off');
  assert.notEqual(focusStateLabel('ru', true), focusStateLabel('ru', false));
  assert.notEqual(focusStateLabel('en', true), focusStateLabel('en', false));
});

test('OSR-335 a selection end after the last child names that child, not an empty block', () => {
  const children = ['first', 'second', 'third'];
  assert.equal(focusPointId({ kind: 'child', parent: 'root', index: 0 }, children), 'first');
  assert.equal(focusPointId({ kind: 'child', parent: 'root', index: 2 }, children), 'third');
  assert.equal(focusPointId({ kind: 'child', parent: 'root', index: 3 }, children), 'third');
  assert.equal(focusPointId({ kind: 'text', node: 'leaf' }, children), 'leaf');
  assert.equal(focusPointId({ kind: 'edge', node: 'atom' }, []), 'atom');
  assert.equal(focusPointId({ kind: 'child', parent: 'root', index: 0 }, []), 'root');
});

test('OSR-335 dimmed ink stays at the editor text contrast floor and differs in both themes', () => {
  assert.equal(FOCUS_TEXT_CONTRAST, 4.5);
  for (const [name, theme] of Object.entries(themes)) {
    const dimmed = dimInk(theme.ink, theme.paper);
    const ratio = contrastRatio(dimmed, theme.paper);
    const sharp = contrastRatio(theme.ink, theme.paper);
    assert.ok(ratio >= FOCUS_TEXT_CONTRAST, `${name} dimmed contrast ${ratio}`);
    assert.ok(sharp > ratio, `${name} dimmed text is quieter than the current block`);
    assert.equal(sameRgb(dimmed, theme.ink), false, `${name} dimmed color differs`);
    const delta = dimmed.reduce((sum, channel, index) => sum + Math.abs(Math.round(channel * 255) - Math.round(theme.ink[index] * 255)), 0);
    assert.ok(delta >= 24, `${name} visible channel delta ${delta}`);
  }
});
