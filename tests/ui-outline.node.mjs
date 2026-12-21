// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectOutline, currentOutlineId, headingLevel, outlineChord, outlineCloseLabel, outlineEmptyDocumentLabel,
  outlineEmptyHeadingLabel, outlineFocusId, outlineIndent, outlineLevelLabel, outlineName, outlineOpenLabel,
  outlineScrollDelta, outlineStateLabel,
} from '../packages/ui/dist/index.js';

const heading = (id, level, children, text = null) => ({
  id, typeId: 'org.klenwriter.kwdj/heading', primitive: 'text_block', text, children, level,
});
const paragraph = (id, children) => ({
  id, typeId: 'org.klenwriter.kwdj/paragraph', primitive: 'text_block', text: null, children, level: null,
});
const text = (id, value) => ({
  id, typeId: 'org.klenwriter.kwdj/text', primitive: 'text', text: value, children: [], level: null,
});
const hardBreak = (id) => ({
  id, typeId: 'org.klenwriter.kwdj/hard_break', primitive: 'hard_break', text: null, children: [], level: null,
});
const mapOf = (nodes) => new Map(nodes.map(node => [node.id, node]));

const chord = (patch) => ({
  key: 'o', code: 'KeyO', shiftKey: true, ctrlKey: true, metaKey: false, altKey: false, repeat: false, isComposing: false, ...patch,
});

test('OSR-337 outline labels are Russian and English and name the level and the empty states', () => {
  assert.equal(outlineOpenLabel('ru'), 'Оглавление');
  assert.equal(outlineOpenLabel('en'), 'Outline');
  assert.equal(outlineCloseLabel('ru'), 'Закрыть оглавление');
  assert.equal(outlineCloseLabel('en'), 'Close outline');
  assert.equal(outlineName('ru'), 'Оглавление главы');
  assert.equal(outlineName('en'), 'Chapter outline');
  assert.equal(outlineEmptyDocumentLabel('ru'), 'В документе нет заголовков');
  assert.equal(outlineEmptyDocumentLabel('en'), 'This document has no headings');
  assert.equal(outlineEmptyHeadingLabel('ru'), 'Пустой заголовок');
  assert.equal(outlineEmptyHeadingLabel('en'), 'Empty heading');
  assert.equal(outlineLevelLabel('ru', 2), 'Уровень 2');
  assert.equal(outlineLevelLabel('en', 3), 'Level 3');
  assert.equal(outlineStateLabel('ru', true), 'Оглавление открыто');
  assert.equal(outlineStateLabel('en', false), 'Outline closed');
  assert.notEqual(outlineOpenLabel('ru'), outlineOpenLabel('en'));
  assert.notEqual(outlineEmptyDocumentLabel('ru'), outlineEmptyHeadingLabel('ru'));
  assert.notEqual(outlineStateLabel('ru', true), outlineStateLabel('ru', false));
});

test('OSR-337 the outline chord is Ctrl or Cmd Shift O and ignores repeats and composition', () => {
  assert.equal(outlineChord(chord({})), true);
  assert.equal(outlineChord(chord({ key: 'O' })), true);
  assert.equal(outlineChord(chord({ key: 'щ', code: 'KeyO' })), true);
  assert.equal(outlineChord(chord({ key: 'Щ' })), true);
  assert.equal(outlineChord(chord({ ctrlKey: false, metaKey: true })), true);
  assert.equal(outlineChord(chord({ ctrlKey: true, metaKey: true })), false);
  assert.equal(outlineChord(chord({ shiftKey: false })), false);
  assert.equal(outlineChord(chord({ altKey: true })), false);
  assert.equal(outlineChord(chord({ repeat: true })), false);
  assert.equal(outlineChord(chord({ isComposing: true })), false);
  assert.equal(outlineChord(chord({ key: 'f', code: 'KeyF' })), false);
});

test('OSR-337 heading level is the heading attribute, and indent follows that level', () => {
  assert.equal(headingLevel('org.klenwriter.kwdj/heading', 1), 1);
  assert.equal(headingLevel('org.example/heading', 6), 6);
  assert.equal(headingLevel('org.klenwriter.kwdj/heading', 0), null);
  assert.equal(headingLevel('org.klenwriter.kwdj/heading', 7), null);
  assert.equal(headingLevel('org.klenwriter.kwdj/paragraph', 2), null);
  assert.equal(headingLevel('org.klenwriter.kwdj/subheading', 2), null);
  assert.equal(outlineIndent(1), '0rem');
  assert.equal(outlineIndent(2), '0.75rem');
  assert.equal(outlineIndent(6), '3.75rem');
  assert.equal(outlineIndent(0), '0rem');
});

test('OSR-337 collectOutline lists headings in order, keeps nested text, and labels an empty heading', () => {
  const nodes = mapOf([
    { id: 'root', typeId: 'org.klenwriter.kwdj/document', primitive: 'root', text: null, children: ['h1', 'quote', 'p'], level: null },
    heading('h1', 1, ['t1']),
    text('t1', 'Глава'),
    { id: 'quote', typeId: 'org.klenwriter.kwdj/blockquote', primitive: 'container', text: null, children: ['h2'], level: null },
    heading('h2', 3, ['strong', 'break', 'tail']),
    text('strong', 'Часть'),
    hardBreak('break'),
    text('tail', 'вторая'),
    paragraph('p', ['empty-text']),
    heading('empty', 2, []),
    text('empty-text', 'не заголовок'),
  ]);
  nodes.get('p').children = ['empty-text'];
  const model = collectOutline('root', nodes);
  assert.ok(model);
  assert.deepEqual(model.entries.map(entry => ({
    id: entry.id, level: entry.level, text: entry.text, empty: entry.empty,
  })), [
    { id: 'h1', level: 1, text: 'Глава', empty: false },
    { id: 'h2', level: 3, text: 'Часть вторая', empty: false },
  ]);
  assert.ok(model.entries[0].order < model.entries[1].order);
  const withEmpty = collectOutline('root', mapOf([
    { id: 'root', typeId: 'doc', primitive: 'root', text: null, children: ['blank', 'spaces'], level: null },
    heading('blank', 4, []),
    heading('spaces', 5, ['gap']),
    text('gap', '  \n'),
  ]));
  assert.deepEqual(withEmpty.entries.map(entry => ({ id: entry.id, level: entry.level, empty: entry.empty, text: entry.text })), [
    { id: 'blank', level: 4, empty: true, text: '' },
    { id: 'spaces', level: 5, empty: true, text: '' },
  ]);
});

test('OSR-337 an admitted chapter with more than 20,000 nodes retains its last heading', () => {
  const body = Array.from({ length: 20_000 }, (_, index) => paragraph(String(index), []));
  const nodes = mapOf([
    { id: 'root', typeId: 'doc', primitive: 'root', children: [...body.map(node => node.id), 'heading'] },
    ...body, heading('heading', 2, ['text']), text('text', 'После абзацев'),
  ]);
  const model = collectOutline('root', nodes);
  assert.deepEqual(model?.entries.map(entry => entry.text), ['После абзацев']);
});

test('OSR-337 the current heading is the section that contains the caret and moves with it', () => {
  const nodes = mapOf([
    { id: 'root', typeId: 'doc', primitive: 'root', text: null, children: ['before', 'h1', 'body', 'h2', 'after'], level: null },
    paragraph('before', ['tb']),
    text('tb', 'До'),
    heading('h1', 1, ['t1']),
    text('t1', 'Глава'),
    paragraph('body', ['t2']),
    text('t2', 'Текст'),
    heading('h2', 2, ['t3']),
    text('t3', 'Раздел'),
    paragraph('after', ['t4']),
    text('t4', 'Дальше'),
  ]);
  const model = collectOutline('root', nodes);
  const current = (id) => currentOutlineId(model.entries, model.order, id);
  assert.equal(current('tb'), null);
  assert.equal(current('t1'), 'h1');
  assert.equal(current('h1'), 'h1');
  assert.equal(current('t2'), 'h1');
  assert.equal(current('body'), 'h1');
  assert.equal(current('t3'), 'h2');
  assert.equal(current('t4'), 'h2');
  assert.equal(current('missing'), null);
  assert.equal(outlineFocusId(null), null);
  assert.equal(outlineFocusId({ focus: { kind: 'text', node: 't2' } }), 't2');
  assert.equal(outlineFocusId({ focus: { kind: 'child', parent: 'blank' } }), 'blank');
  assert.equal(outlineFocusId({ focus: { kind: 'edge', node: 'h2' } }), 'h2');
  assert.equal(currentOutlineId(model.entries, model.order, outlineFocusId({ focus: { kind: 'child', parent: 'h2' } })), 'h2');
});

test('OSR-337 collectOutline refuses a cycle or a missing node and scroll delta only moves an outside heading', () => {
  assert.equal(collectOutline('a', mapOf([
    { id: 'a', typeId: 'doc', primitive: 'root', text: null, children: ['b'], level: null },
    { id: 'b', typeId: 'doc', primitive: 'container', text: null, children: ['a'], level: null },
  ])), null);
  assert.equal(collectOutline('root', mapOf([
    { id: 'root', typeId: 'doc', primitive: 'root', text: null, children: ['gone'], level: null },
  ])), null);
  const inside = outlineScrollDelta({ itemTop: 40, itemBottom: 60, viewTop: 0, viewBottom: 200, pad: 8 });
  assert.equal(inside, 0);
  const below = outlineScrollDelta({ itemTop: 240, itemBottom: 260, viewTop: 0, viewBottom: 200, pad: 8 });
  assert.equal(below, 68);
  const above = outlineScrollDelta({ itemTop: -20, itemBottom: 0, viewTop: 0, viewBottom: 200, pad: 8 });
  assert.equal(above, -28);
});
