// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { fileURLToPath } from 'node:url';
import { selectedAxe } from '../scripts/accessibility/oracles.mjs';

const prose = (content) => ({ schema: 'klenwriter.document', schema_version: 1, profile: 'prose', content });
const paragraph = (text) => ({ type: 'paragraph', content: text === '' ? [] : [{ type: 'text', text }] });
const documents = {
  empty: prose([paragraph('')]),
  russian: prose([paragraph('Он пришёл из-за леса — и замолчал.')]),
  english: prose([paragraph('Hello, world.')]),
  verse: {
    schema: 'klenwriter.document', schema_version: 1, profile: 'poetry',
    content: [{ type: 'verse', content: [
      { type: 'verse_line', content: [{ type: 'text', text: 'Тиха украинская ночь' }] },
      { type: 'stanza_break', attrs: { blank_lines: 1 } },
      { type: 'verse_line', content: [{ type: 'text', text: 'Прозрачно небо' }] },
    ] }],
  },
  table: prose([
    { type: 'bullet_list', content: [{ type: 'list_item', content: [paragraph('пункт')] }] },
    { type: 'ordered_list', content: [{ type: 'list_item', content: [paragraph('второй')] }] },
    { type: 'table', content: [{ type: 'table_row', content: [
      { type: 'table_header', content: [paragraph('Имя')] },
      { type: 'table_cell', content: [paragraph('Анна')] },
    ] }] },
  ]),
};

const records = new WeakMap();
const call = (page, method, ...args) => page.evaluate(({ method, args }) => window.textStatsHost[method](...args), { method, args });
const frames = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

test.beforeEach(async ({ page }) => {
  const errors = [];
  records.set(page, { errors, mounts: [] });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/ui');
  await page.waitForFunction(() => !!window.ui42, undefined, { timeout: 20000 });
  await page.evaluate(async () => {
    const [wasm, dom, kwdj, ui, clipboardMod, renderMod, packet] = await Promise.all([
      import('@klenwriter/editor-wasm'),
      import('@klenwriter/editor-dom'),
      import('@klenwriter/editor-kwdj'),
      import('@klenwriter/editor-ui'),
      import('/packages/kwdj/clipboard.js'),
      import('@klenwriter/editor-kwdj/dom'),
      fetch('/extensions-packet.json').then((response) => response.json()),
    ]);
    const loaded = await wasm.loadSdkV2WithKwdjTools();
    const codec = clipboardMod.kwdjClipboardCodec({ allow_origin_relative: true, allowed_schemes: ['http', 'https'] });
    const mounts = new Map();
    let serial = 0;
    const settle = async (submission) => {
      if (submission?.status === 'queued') return submission.completion;
      return submission?.status === 'completed' ? submission.response : submission;
    };
    const stateOf = (editor) => {
      const response = editor.read({ kind: 'state' });
      if (response.status !== 'ok' || response.value.kind !== 'state') throw Error(`state ${JSON.stringify(response)}`);
      return response.value.state;
    };
    const canonicalOf = async (editor) => {
      const snap = await settle(editor.submit({ kind: 'snapshot', stamp: editor.capture(), max_bytes: 2097152 }));
      if (snap.status !== 'ok' || snap.value.kind !== 'snapshot') throw Error(`snapshot ${JSON.stringify(snap)}`);
      const released = await settle(editor.submit({ kind: 'release_snapshot', handle: snap.value.handle }));
      if (released.status !== 'ok' || released.value.kind !== 'released') throw Error(`release ${JSON.stringify(released)}`);
      return snap.value.canonical_json;
    };
    const goalOf = (wrapper) => {
      const root = wrapper.querySelector('[data-editor-ui-word-goal]');
      if (!root) return null;
      const progress = root.querySelector('[data-editor-ui-word-goal-progress]');
      const input = root.querySelector('[data-editor-ui-word-goal-input]');
      const clear = root.querySelector('[data-editor-ui-word-goal-clear]');
      const text = progress?.querySelector('[data-editor-ui-word-goal-text]');
      return {
        state: root.dataset.state ?? null,
        words: root.dataset.words ?? null,
        goal: root.dataset.goal ?? null,
        announced: root.dataset.announced ?? '0',
        progressHidden: progress ? progress.hidden : null,
        progressText: text?.textContent ?? null,
        valueText: progress?.getAttribute('aria-valuetext') ?? null,
        valueNow: progress?.getAttribute('aria-valuenow') ?? null,
        valueMax: progress?.getAttribute('aria-valuemax') ?? null,
        name: progress?.getAttribute('aria-label') ?? null,
        tabIndex: progress ? progress.tabIndex : null,
        error: root.querySelector('[data-editor-ui-word-goal-error]')?.textContent ?? '',
        invalid: input?.getAttribute('aria-invalid') ?? null,
        live: root.querySelector('[data-editor-ui-word-goal-live]')?.textContent ?? '',
        input: input ? input.value : null,
        commit: root.querySelector('[data-editor-ui-word-goal-commit]')?.textContent ?? null,
        clearHidden: clear ? clear.hidden : null,
        label: root.querySelector('.kw-ui-word-goal-label')?.textContent ?? null,
      };
    };
    const countsOf = (wrapper) => {
      const el = wrapper.querySelector('[data-editor-ui-counts=document]');
      if (!el) return null;
      const style = getComputedStyle(el);
      return {
        text: el.textContent, name: el.getAttribute('aria-label'), state: el.dataset.state ?? null,
        words: el.dataset.words ?? null, characters: el.dataset.characters ?? null,
        position: style.position, tabIndex: el.tabIndex, busy: el.getAttribute('aria-busy'),
      };
    };
    const expectedLabel = (canonical, locale) => {
      const stats = loaded.kwdj.projectTextStats(new TextEncoder().encode(canonical));
      if (stats.status !== 'accepted') throw Error(`projectTextStats ${JSON.stringify(stats)}`);
      return {
        stats,
        text: ui.formatDocumentCounts(locale, { wordCount: stats.word_count, characterCount: stats.character_count }),
      };
    };
    const profile = () => ({ toolbar: [], insertions: [], blockActions: [], moves: () => [] });
    window.textStatsHost = {
      async mount(config = {}) {
        const id = `stats-${++serial}`;
        const wrapper = document.createElement('section');
        wrapper.id = id;
        wrapper.className = 'ui-fixture';
        const toolbar = document.createElement('div');
        const gutter = document.createElement('div');
        const entry = document.createElement('div');
        const element = document.createElement('div');
        element.id = `${id}-editor`;
        element.className = 'ui-fixture-editor';
        element.setAttribute('aria-label', config.locale === 'en' ? 'Document' : 'Документ');
        for (const [name, node] of Object.entries({ toolbar, gutter, entry })) node.id = `${id}-${name}`;
        wrapper.append(toolbar, element, gutter, entry);
        if (config.width) {
          document.body.style.margin = '0';
          wrapper.style.boxSizing = 'border-box';
          wrapper.style.width = `${config.width}px`;
          wrapper.style.maxWidth = `${config.width}px`;
          wrapper.style.margin = '0';
          wrapper.style.padding = '8px';
        }
        document.querySelector('#ui-mounts').append(wrapper);
        const source = JSON.stringify(config.source);
        const options = {
          abi: 'editor-sdk/2', build_id: loaded.sdk.manifest.build_id, profile: packet.kwdjProfile,
          admission: 'validate', access: 'editable', registry_json: packet.kwdjRegistryJson,
          profile_options_json: JSON.stringify({ identities: { media: [], references: [] }, limits: null }),
        };
        const editor = dom.mountEditor({
          element,
          renderers: renderMod.kwdjBasicRenderers,
          editor: { input: new TextEncoder().encode(source), options, loader: async () => loaded.sdk },
          ...(config.paste ? { clipboard: { codec } } : {}),
        });
        const opened = await editor.ready;
        if (opened.status !== 'ready') throw Error(`mount ${JSON.stringify(opened)}`);
        const before = { canonical: await canonicalOf(editor), history: { ...stateOf(editor).history } };
        const record = { id, wrapper, element, editor, ui: null, locale: config.locale ?? 'ru', mode: 'project', before, goalChanges: [], projections: [] };
        const project = (bytes) => {
          if (record.mode === 'throw') throw Error('controlled count failure');
          if (record.mode === 'refuse') return { status: 'refused' };
          if (record.mode === 'partial') return { status: 'accepted', word_count: 7 };
          if (record.mode === 'defer') {
            const result = loaded.kwdj.projectTextStats(bytes);
            return new Promise((resolve, reject) => {
              record.projections.push((fail) => fail ? reject(Error('delayed refusal')) : resolve(result));
            });
          }
          return loaded.kwdj.projectTextStats(bytes);
        };
        if (config.textStats !== false) {
          const wordGoal = config.wordGoal;
          const created = ui.createEditorUi({
            editor, editorElement: element, slots: { toolbar, gutter, entry }, locale: record.locale, profile,
            textStats: {
              project,
              ...(wordGoal ? { wordGoal: {
                ...(Object.hasOwn(wordGoal, 'words') ? { words: wordGoal.words } : {}),
                ...(wordGoal.editable === true ? { editable: true } : {}),
                onChange: (words) => { record.goalChanges.push(words); },
              } } : {}),
            },
          });
          if (!created || created.status) throw Error(`ui ${JSON.stringify(created)}`);
          const uiReady = await created.ready;
          if (uiReady.status !== 'ready') throw Error(`ui ready ${JSON.stringify(uiReady)}`);
          record.ui = created;
        }
        mounts.set(id, record);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return { id, before, counts: countsOf(wrapper), native: editor.nativeResources() };
      },
      async read(id) {
        const record = mounts.get(id);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const canonical = await canonicalOf(record.editor);
        const state = stateOf(record.editor);
        const label = expectedLabel(canonical, record.locale);
        return {
          counts: countsOf(record.wrapper), canonical, history: state.history, revision: state.stamp.revision,
          label: label.text, stats: { word_count: label.stats.word_count, character_count: label.stats.character_count },
          native: record.editor.nativeResources(), activeId: document.activeElement?.id ?? null,
          lifecycle: record.editor.lifecycle,
          goal: goalOf(record.wrapper), goalChanges: record.goalChanges.slice(),
        };
      },
      async focus(id) {
        const record = mounts.get(id);
        const current = stateOf(record.editor);
        const read = (node) => {
          const response = record.editor.read({ kind: 'node', stamp: current.stamp, node });
          if (response.status !== 'ok' || response.value.kind !== 'node') throw Error('node');
          return response.value.node;
        };
        const walk = (node) => {
          const view = read(node);
          if (typeof view.text === 'string') return view;
          for (const child of view.children) {
            const found = walk(child);
            if (found) return found;
          }
          return null;
        };
        const text = walk(current.root);
        const point = text
          ? { kind: 'text', node: text.id, offset: text.text.length, affinity: 'after' }
          : { kind: 'child', parent: current.root, index: 0, affinity: 'after' };
        const selected = await settle(record.editor.submit({
          kind: 'set_selection', stamp: record.editor.capture(), selection: { anchor: point, focus: point },
        }));
        if (selected.status !== 'ok') throw Error(`selection ${JSON.stringify(selected)}`);
        const bookmark = record.editor.selection.captureBookmark();
        if (bookmark.status !== 'captured') throw Error(`bookmark ${JSON.stringify(bookmark)}`);
        const restored = await settle(record.editor.selection.restoreBookmark(bookmark.bookmark, { policy: 'exact', focus: true }));
        if (restored.status !== 'ok') throw Error(`focus ${JSON.stringify(restored)}`);
        return document.activeElement === record.element;
      },
      async command(id, intent) {
        const record = mounts.get(id);
        const response = await settle(record.editor.submit({
          kind: 'command', stamp: record.editor.capture(), command: kwdj.kwdjCommand(intent), history_hint: { kind: 'isolated' },
        }));
        if (response.status !== 'ok') throw Error(`command ${JSON.stringify(response)}`);
      },
      async history(id, direction) {
        const record = mounts.get(id);
        const response = await settle(record.editor.submit({ kind: 'history', stamp: record.editor.capture(), direction }));
        if (response.status !== 'ok') throw Error(`history ${JSON.stringify(response)}`);
      },
      async paste(id, text) {
        const record = mounts.get(id);
        const source = {
          types: ['text/plain'], items: [{ kind: 'string', type: 'text/plain' }], files: { length: 0 },
          getData: (format) => (format === 'text/plain' ? text : ''),
        };
        const outcome = await record.editor.clipboard.paste(source);
        if (outcome.status !== 'inserted') throw Error(`paste ${JSON.stringify(outcome)}`);
      },
      async replace(id, source) {
        const record = mounts.get(id);
        const result = await record.editor.replace(new TextEncoder().encode(JSON.stringify(source)));
        if (result.status === 'queued') {
          const response = await result.completion;
          if (response.status !== 'ok') throw Error(`replace ${JSON.stringify(response)}`);
          return;
        }
        if (result.status !== 'completed' || result.response.status !== 'ok') throw Error(`replace ${JSON.stringify(result)}`);
      },
      setMode(id, mode) { mounts.get(id).mode = mode; },
      projections(id) { return mounts.get(id).projections.length; },
      settleProjection(id, index, fail = false) { mounts.get(id).projections[index](fail); },
      refresh(id) { mounts.get(id).ui.refresh(); },
      async disconnectEditor(id) {
        const { editor, ui, wrapper } = mounts.get(id);
        const receipt = editor.destroy();
        if (receipt.sdk.status === 'queued') await receipt.sdk.completion;
        ui.refresh();
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return { counts: countsOf(wrapper), goal: goalOf(wrapper) };
      },
      async destroyUi(id) {
        const { ui } = mounts.get(id);
        await ui.destroy().settled;
        return ui.resources().continuations;
      },
      setLocale(id, locale) {
        const record = mounts.get(id);
        record.locale = locale;
        record.ui.setLocale(locale);
      },
      theme(id, name) {
        const record = mounts.get(id);
        const dark = name === 'dark';
        const paper = dark ? 'rgb(40, 39, 42)' : 'rgb(255, 249, 236)';
        const ink = dark ? 'rgb(247, 241, 232)' : 'rgb(52, 44, 35)';
        record.wrapper.style.backgroundColor = paper;
        record.wrapper.style.color = ink;
        for (const node of record.wrapper.querySelectorAll('.kw-ui-entry, .kw-ui-counts, .kw-ui-gutter, .kw-ui-toolbar')) {
          node.style.backgroundColor = paper;
          node.style.color = ink;
        }
        const el = record.wrapper.querySelector('[data-editor-ui-counts=document]');
        const style = getComputedStyle(el);
        const parse = (color) => color.match(/\d+/g).slice(0, 3).map(Number);
        const linear = (channel) => {
          const value = channel / 255;
          return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        };
        const lum = (rgb) => 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
        const fg = lum(parse(style.color));
        const bg = lum(parse(style.backgroundColor));
        return { color: style.color, background: style.backgroundColor, contrast: (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05) };
      },
      overlap(id) {
        const record = mounts.get(id);
        const counts = record.wrapper.querySelector('[data-editor-ui-counts=document]').getBoundingClientRect();
        const box = (rect) => ({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height });
        const hits = (rect) => {
          const dx = Math.min(counts.right, rect.right) - Math.max(counts.left, rect.left);
          const dy = Math.min(counts.bottom, rect.bottom) - Math.max(counts.top, rect.top);
          return dx > 0.5 && dy > 0.5;
        };
        const paragraphs = [...record.element.querySelectorAll('p')].map((node) => ({ hit: hits(node.getBoundingClientRect()) }));
        const gutter = record.wrapper.querySelector('.kw-ui-gutter').getBoundingClientRect();
        const shell = record.wrapper.getBoundingClientRect();
        return {
          counts: box(counts), wrapper: box(shell), paragraphs, gutterHit: hits(gutter),
          position: getComputedStyle(record.wrapper.querySelector('[data-editor-ui-counts=document]')).position,
        };
      },
      composing(id) {
        const record = mounts.get(id);
        const counts = record.wrapper.querySelector('[data-editor-ui-counts=document]');
        const before = counts.textContent;
        record.element.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
        const text = record.element.querySelector('p')?.querySelector('*')?.firstChild ?? record.element.querySelector('p')?.firstChild;
        if (!text || text.nodeType !== Node.TEXT_NODE) throw Error('missing composed text');
        const original = text.data;
        text.data = `${original} черновик`;
        const during = counts.textContent;
        const duringState = counts.dataset.state;
        text.data = original;
        record.element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '' }));
        return { before, during, duringState, after: counts.textContent, countsFocused: document.activeElement === counts };
      },
      async absent(source) {
        const id = `stats-absent-${++serial}`;
        const wrapper = document.createElement('section');
        wrapper.id = id;
        const slots = Object.fromEntries(['toolbar', 'gutter', 'entry'].map((name) => [name, document.createElement('div')]));
        const element = document.createElement('div');
        element.id = `${id}-editor`;
        element.className = 'ui-fixture-editor';
        wrapper.append(slots.toolbar, element, slots.gutter, slots.entry);
        document.querySelector('#ui-mounts').append(wrapper);
        const options = {
          abi: 'editor-sdk/2', build_id: loaded.sdk.manifest.build_id, profile: packet.kwdjProfile,
          admission: 'validate', access: 'editable', registry_json: packet.kwdjRegistryJson,
          profile_options_json: JSON.stringify({ identities: { media: [], references: [] }, limits: null }),
        };
        const editor = dom.mountEditor({
          element, renderers: renderMod.kwdjBasicRenderers,
          editor: { input: new TextEncoder().encode(JSON.stringify(source)), options, loader: async () => loaded.sdk },
        });
        if ((await editor.ready).status !== 'ready') throw Error('absent mount');
        const before = await canonicalOf(editor);
        const history = { ...stateOf(editor).history };
        const created = ui.createEditorUi({
          editor, editorElement: element, slots, locale: 'ru', profile,
        });
        if (created.status) throw Error(JSON.stringify(created));
        if ((await created.ready).status !== 'ready') throw Error('absent ui');
        const invalid = ui.createEditorUi({
          editor, editorElement: element, slots, locale: 'ru', profile, textStats: {},
        });
        const hadCounts = wrapper.querySelector('[data-editor-ui-counts=document]') !== null;
        const after = await canonicalOf(editor);
        const native = editor.nativeResources();
        await created.destroy().settled;
        const receipt = editor.destroy();
        if (receipt.sdk.status === 'queued') await receipt.sdk.completion;
        wrapper.remove();
        return {
          counts: hadCounts,
          invalid: invalid.status === 'ui_refused' && invalid.code === 'ui.invalid_options',
          same: before === after, history, afterHistory: history, native,
        };
      },
      async vanilla(source) {
        const vanilla = await import('/packages/vanilla/index.js');
        const id = `stats-vanilla-${++serial}`;
        const wrapper = document.createElement('section');
        wrapper.id = id;
        const slots = Object.fromEntries(['toolbar', 'gutter', 'entry'].map((name) => {
          const node = document.createElement('div');
          node.id = `${id}-${name}`;
          return [name, node];
        }));
        const element = document.createElement('div');
        element.id = `${id}-editor`;
        element.className = 'ui-fixture-editor';
        element.setAttribute('aria-label', 'Document');
        wrapper.append(slots.toolbar, element, slots.gutter, slots.entry);
        document.querySelector('#ui-mounts').append(wrapper);
        const options = {
          abi: 'editor-sdk/2', build_id: loaded.sdk.manifest.build_id, profile: packet.kwdjProfile,
          admission: 'validate', access: 'editable', registry_json: packet.kwdjRegistryJson,
          profile_options_json: JSON.stringify({ identities: { media: [], references: [] }, limits: null }),
        };
        const editor = vanilla.mount({
          element, locale: 'en', renderers: renderMod.kwdjBasicRenderers,
          editor: { input: new TextEncoder().encode(JSON.stringify(source)), options, loader: async () => loaded.sdk },
          ui: { slots, profile, textStats: { project: (bytes) => loaded.kwdj.projectTextStats(bytes) } },
        });
        const opened = await editor.ready;
        const uiReady = await editor.uiReady;
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const counts = countsOf(wrapper);
        const canonical = await canonicalOf(editor);
        const label = expectedLabel(canonical, 'en');
        mounts.set(id, { id, wrapper, element, editor, ui: null, locale: 'en', mode: 'project' });
        return { id, opened: opened.status, uiReady: uiReady.status, counts, label: label.text, native: editor.nativeResources() };
      },
      rejection(locale, reason) { return ui.formatWordGoalRejection(locale, reason); },
      progressSentence(locale, words, goal) { return ui.formatWordGoalProgress(locale, words, goal); },
      async invalidGoal(source) {
        const id = `stats-goal-${++serial}`;
        const wrapper = document.createElement('section');
        wrapper.id = id;
        const slots = Object.fromEntries(['toolbar', 'gutter', 'entry'].map((name) => [name, document.createElement('div')]));
        const element = document.createElement('div');
        element.id = `${id}-editor`;
        element.className = 'ui-fixture-editor';
        wrapper.append(slots.toolbar, element, slots.gutter, slots.entry);
        document.querySelector('#ui-mounts').append(wrapper);
        const options = {
          abi: 'editor-sdk/2', build_id: loaded.sdk.manifest.build_id, profile: packet.kwdjProfile,
          admission: 'validate', access: 'editable', registry_json: packet.kwdjRegistryJson,
          profile_options_json: JSON.stringify({ identities: { media: [], references: [] }, limits: null }),
        };
        const editor = dom.mountEditor({
          element, renderers: renderMod.kwdjBasicRenderers,
          editor: { input: new TextEncoder().encode(JSON.stringify(source)), options, loader: async () => loaded.sdk },
        });
        if ((await editor.ready).status !== 'ready') throw Error('invalid goal mount');
        const before = await canonicalOf(editor);
        const history = { ...stateOf(editor).history };
        const refused = (wordGoal) => {
          const created = ui.createEditorUi({
            editor, editorElement: element, slots, locale: 'ru', profile,
            textStats: { project: (bytes) => loaded.kwdj.projectTextStats(bytes), wordGoal },
          });
          return created.status === 'ui_refused' && created.code === 'ui.invalid_options';
        };
        const cases = [
          refused({ words: 0 }),
          refused({ words: -3 }),
          refused({ words: 1.5 }),
          refused({ words: '8' }),
          refused({ target: 10 }),
          refused({ editable: 'yes' }),
        ];
        const acceptedNull = ui.createEditorUi({
          editor, editorElement: element, slots, locale: 'ru', profile,
          textStats: { project: (bytes) => loaded.kwdj.projectTextStats(bytes), wordGoal: { words: null, editable: false } },
        });
        if (acceptedNull.status) throw Error(`null goal ${JSON.stringify(acceptedNull)}`);
        if ((await acceptedNull.ready).status !== 'ready') throw Error('null goal ready');
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const after = await canonicalOf(editor);
        const afterHistory = { ...stateOf(editor).history };
        await acceptedNull.destroy().settled;
        const native = editor.nativeResources();
        const receipt = editor.destroy();
        if (receipt.sdk.status === 'queued') await receipt.sdk.completion;
        wrapper.remove();
        return {
          cases, acceptedNull: 'ready', same: before === after, native,
          historySame: history.undo_entries === afterHistory.undo_entries && history.redo_entries === afterHistory.redo_entries,
        };
      },
      goalTheme(id, name) {
        const record = mounts.get(id);
        const dark = name === 'dark';
        const paper = dark ? 'rgb(40, 39, 42)' : 'rgb(255, 249, 236)';
        const ink = dark ? 'rgb(247, 241, 232)' : 'rgb(52, 44, 35)';
        record.wrapper.style.backgroundColor = paper;
        record.wrapper.style.color = ink;
        for (const node of record.wrapper.querySelectorAll('.kw-ui-entry, .kw-ui-counts, .kw-ui-word-goal, .kw-ui-word-goal-progress, .kw-ui-gutter, .kw-ui-toolbar')) {
          node.style.backgroundColor = paper;
          node.style.color = ink;
        }
        const parse = (color) => color.match(/\d+/g).slice(0, 3).map(Number);
        const linear = (channel) => {
          const value = channel / 255;
          return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        };
        const lum = (rgb) => 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
        const contrastOf = (node) => {
          const style = getComputedStyle(node);
          let background = style.backgroundColor;
          if (background === 'rgba(0, 0, 0, 0)' || background === 'transparent') background = paper;
          const fg = lum(parse(style.color));
          const bg = lum(parse(background));
          return { color: style.color, background, contrast: (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05) };
        };
        const progress = record.wrapper.querySelector('[data-editor-ui-word-goal-text]');
        const input = record.wrapper.querySelector('[data-editor-ui-word-goal-input]');
        return { progress: contrastOf(progress), input: input ? contrastOf(input) : null };
      },
      async destroy(id) {
        const record = mounts.get(id);
        if (!record) return null;
        mounts.delete(id);
        if (record.ui) await record.ui.destroy().settled;
        const receipt = record.editor.destroy();
        if (receipt.sdk?.status === 'queued') await receipt.sdk.completion;
        const native = record.editor.nativeResources();
        record.wrapper.remove();
        return native;
      },
    };
  });
});

test.afterEach(async ({ page }) => {
  const record = records.get(page);
  const native = await page.evaluate(async () => {
    const host = window.textStatsHost;
    if (!host) return [];
    return Promise.all([...document.querySelectorAll('[id^=stats-]')].map((node) => host.destroy(node.id)));
  });
  for (const resources of native) {
    if (resources) expect(resources.snapshot_handles).toBe(0);
  }
  expect(record.errors).toEqual([]);
});

async function mount(page, source, config = {}) {
  const value = await call(page, 'mount', { source, ...config });
  records.get(page).mounts.push(value.id);
  return value;
}

test('OSR-331 displayed counts equal projectTextStats for empty, Russian prose, English, verse, and table with lists', async ({ page }) => {
  const cases = [
    ['empty', 'ru'],
    ['russian', 'ru'],
    ['english', 'en'],
    ['verse', 'ru'],
    ['table', 'ru'],
  ];
  for (const [name, locale] of cases) {
    const opened = await mount(page, documents[name], { locale });
    const actual = await call(page, 'read', opened.id);
    expect(actual.counts.state, name).toBe('ready');
    expect(actual.counts.text, name).toBe(actual.label);
    expect(actual.counts.name, name).toBe(actual.label);
    expect(Number(actual.counts.words), name).toBe(actual.stats.word_count);
    expect(Number(actual.counts.characters), name).toBe(actual.stats.character_count);
    expect(actual.canonical, name).toBe(opened.before.canonical);
    expect(actual.history.undo_entries, name).toBe(opened.before.history.undo_entries);
    expect(actual.history.redo_entries, name).toBe(opened.before.history.redo_entries);
    expect(actual.native.snapshot_handles, name).toBe(0);
    expect((await call(page, 'destroy', opened.id)).snapshot_handles).toBe(0);
  }
});

test('OSR-331 counts update after typing, deletion, undo, redo, paste and document replace', async ({ page }) => {
  const opened = await mount(page, documents.russian, { locale: 'ru', paste: true });
  const match = async (step) => {
    const actual = await call(page, 'read', opened.id);
    expect(actual.counts.text, step).toBe(actual.label);
    expect(actual.counts.state, step).toBe('ready');
    expect(actual.native.snapshot_handles, step).toBe(0);
    return actual;
  };
  const initial = await match('open');
  expect(await call(page, 'focus', opened.id)).toBe(true);
  await page.keyboard.type('!');
  await frames(page);
  const typed = await match('type');
  expect(typed.canonical).not.toBe(initial.canonical);
  expect(typed.history.undo_entries).not.toBe('0');
  await page.keyboard.press('Backspace');
  await frames(page);
  const deleted = await match('delete');
  expect(deleted.canonical).toBe(initial.canonical);
  await call(page, 'history', opened.id, 'undo');
  await frames(page);
  const undone = await match('undo');
  expect(undone.history.redo_entries).not.toBe('0');
  await call(page, 'history', opened.id, 'redo');
  await frames(page);
  const redone = await match('redo');
  expect(redone.canonical).toBe(deleted.canonical);
  await call(page, 'focus', opened.id);
  await call(page, 'paste', opened.id, ' вставка');
  await frames(page);
  const pasted = await match('paste');
  expect(pasted.canonical).not.toBe(redone.canonical);
  expect(pasted.canonical).toContain('вставка');
  await call(page, 'replace', opened.id, documents.english);
  await frames(page);
  const replaced = await match('replace');
  expect(replaced.canonical).toContain('Hello, world.');
  expect(replaced.canonical).not.toBe(pasted.canonical);
});

test('OSR-331 replacing an unedited chapter at revision zero resets counts and progress', async ({ page }) => {
  const { id } = await mount(page, documents.english, { locale: 'en', wordGoal: { words: 2 } });
  const initial = await call(page, 'read', id);
  expect(initial.revision).toBe('0');
  expect(initial.goal.state).toBe('met');
  await call(page, 'replace', id, documents.empty);
  const replaced = await call(page, 'read', id);
  expect(replaced.revision).toBe('0');
  expect(replaced.counts).toMatchObject({ state: 'ready', words: '0', characters: '0', text: replaced.label });
  expect(replaced.goal).toMatchObject({ state: 'below', words: '0', goal: '2', live: '' });
});

test('OSR-331 an unfinished IME composition is not shown as the document count', async ({ page }) => {
  const opened = await mount(page, documents.russian, { locale: 'ru' });
  expect(await call(page, 'focus', opened.id)).toBe(true);
  const before = await call(page, 'read', opened.id);
  const composition = await call(page, 'composing', opened.id);
  expect(composition.during).toBe(before.counts.text);
  expect(composition.duringState).toBe('ready');
  expect(composition.during).not.toContain('черновик');
  expect(composition.countsFocused).toBe(false);
  await frames(page);
  const after = await call(page, 'read', opened.id);
  expect(after.canonical).toBe(before.canonical);
  expect(after.counts.text).toBe(before.counts.text);
  expect(after.counts.text).toBe(after.label);
  expect(after.lifecycle).toBe('ready');
});

test('OSR-331 a refused or partial count is not shown as current', async ({ page }) => {
  const opened = await mount(page, documents.english, { locale: 'en' });
  expect(await call(page, 'focus', opened.id)).toBe(true);
  const ready = await call(page, 'read', opened.id);
  expect(ready.counts.state).toBe('ready');
  const previous = ready.counts.text;
  for (const mode of ['refuse', 'partial', 'throw']) {
    await call(page, 'setMode', opened.id, mode);
    await call(page, 'command', opened.id, { kind: 'insert_text', text: mode });
    await frames(page);
    const actual = await call(page, 'read', opened.id);
    expect(actual.counts.state, mode).toBe('unavailable');
    expect(actual.counts.text, mode).toBe('Count unavailable');
    expect(actual.counts.text, mode).not.toBe(previous);
    expect(actual.counts.words, mode).toBeNull();
    expect(actual.counts.characters, mode).toBeNull();
    expect(actual.counts.text, mode).not.toContain(String(actual.stats.word_count));
    await call(page, 'setMode', opened.id, 'project');
    await call(page, 'command', opened.id, { kind: 'insert_text', text: ' ' });
    await frames(page);
    const restored = await call(page, 'read', opened.id);
    expect(restored.counts.state, mode).toBe('ready');
    expect(restored.counts.text, mode).toBe(restored.label);
  }
});

test('OSR-331 asynchronous counts hide stale progress, deduplicate refreshes and ignore obsolete results', async ({ page }) => {
  const { id } = await mount(page, documents.english, { locale: 'en', wordGoal: { words: 2 } });
  expect((await call(page, 'read', id)).goal.state).toBe('met');
  await call(page, 'setMode', id, 'defer');
  await call(page, 'replace', id, documents.russian);
  const pending = await call(page, 'read', id);
  expect(pending.counts).toMatchObject({ state: 'pending', busy: 'true', words: null, characters: null });
  expect(pending.counts.text).toBe('Counting…');
  expect(pending.goal).toMatchObject({ progressHidden: true, words: null, live: '' });
  expect(pending.native.snapshot_handles).toBe(0);
  await call(page, 'setLocale', id, 'ru');
  expect((await call(page, 'read', id)).counts.name).toBe('Подсчёт…');
  await call(page, 'setLocale', id, 'en');
  for (let i = 0; i < 3; i++) {
    await call(page, 'refresh', id);
    await frames(page);
  }
  expect(await call(page, 'projections', id)).toBe(1);

  await call(page, 'replace', id, documents.empty);
  await frames(page);
  expect(await call(page, 'projections', id)).toBe(2);
  await call(page, 'settleProjection', id, 1);
  const latest = await call(page, 'read', id);
  expect(latest.counts).toMatchObject({ state: 'ready', text: latest.label, words: '0' });
  expect(latest.goal.state).toBe('below');
  await call(page, 'settleProjection', id, 0);
  expect((await call(page, 'read', id)).counts).toEqual(latest.counts);

  await call(page, 'replace', id, documents.english);
  await frames(page);
  await call(page, 'settleProjection', id, 2, true);
  const failed = await call(page, 'read', id);
  expect(failed.counts).toMatchObject({ state: 'unavailable', text: 'Count unavailable', words: null });
  expect(failed.goal.progressHidden).toBe(true);
});

test('OSR-331 unavailable document hides the cached count and word goal together', async ({ page }) => {
  const { id } = await mount(page, documents.english, { locale: 'en', wordGoal: { words: 2 } });
  expect((await call(page, 'read', id)).goal.state).toBe('met');
  const disconnected = await call(page, 'disconnectEditor', id);
  expect(disconnected.counts).toMatchObject({ state: 'unavailable', words: null, characters: null });
  expect(disconnected.goal).toMatchObject({ progressHidden: true, words: null, live: '' });
});

test('OSR-331 an unresolved host projection does not block UI disposal', async ({ page }) => {
  const { id } = await mount(page, documents.english);
  await call(page, 'setMode', id, 'defer');
  await call(page, 'replace', id, documents.empty);
  await frames(page);
  expect(await call(page, 'projections', id)).toBe(1);
  expect(await call(page, 'destroyUi', id)).toBe(0);
  await call(page, 'settleProjection', id, 0, true);
  await frames(page);
  expect((await call(page, 'read', id)).counts).toBeNull();
});

test('OSR-331 counts are reachable from the keyboard and do not take focus when they update', async ({ page }) => {
  const opened = await mount(page, documents.english, { locale: 'en' });
  const counts = page.locator('[data-editor-ui-counts=document]');
  await expect(counts).toHaveAttribute('tabindex', '0');
  const ready = await call(page, 'read', opened.id);
  await expect(counts).toHaveAccessibleName(ready.label);
  expect(await call(page, 'focus', opened.id)).toBe(true);
  await page.keyboard.type('a');
  await frames(page);
  await expect(page.locator(`#${opened.id}-editor`)).toBeFocused();
  await counts.focus();
  await expect(counts).toBeFocused();
  await call(page, 'setLocale', opened.id, 'ru');
  await expect(counts).toBeFocused();
  const russian = await call(page, 'read', opened.id);
  await expect(counts).toHaveAccessibleName(russian.label);
  expect(russian.label).toMatch(/слов/);
  await call(page, 'setLocale', opened.id, 'en');
  await expect(counts).toBeFocused();
  const english = await call(page, 'read', opened.id);
  await expect(counts).toHaveAccessibleName(english.label);
  expect(english.label).toMatch(/words/);
});

test('OSR-331 counts stay readable in light and dark themes in Russian and English', async ({ page }) => {
  const opened = await mount(page, documents.russian, { locale: 'ru' });
  for (const name of ['light', 'dark']) {
    const theme = await call(page, 'theme', opened.id, name);
    expect(theme.contrast, name).toBeGreaterThanOrEqual(4.5);
    expect(theme.background).not.toBe('rgba(0, 0, 0, 0)');
  }
  const ru = await call(page, 'read', opened.id);
  expect(ru.counts.text).toBe(ru.label);
  await call(page, 'setLocale', opened.id, 'en');
  const en = await call(page, 'read', opened.id);
  expect(en.counts.text).toBe(en.label);
  expect(en.counts.text).not.toBe(ru.counts.text);
  const axe = await new AxeBuilder({ page }).include(`#${opened.id}`).withTags(selectedAxe.tags).analyze();
  expect(axe.violations).toEqual([]);
});

test('OSR-331 counts do not cover the text or the block panel at 390px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const opened = await mount(page, documents.table, { locale: 'ru', width: 390 });
  await frames(page);
  const boxes = await call(page, 'overlap', opened.id);
  expect(boxes.position).toBe('static');
  expect(boxes.counts.width).toBeGreaterThan(0);
  expect(boxes.wrapper.width).toBeLessThanOrEqual(390.5);
  expect(boxes.counts.left).toBeGreaterThanOrEqual(boxes.wrapper.left - 0.5);
  expect(boxes.counts.right).toBeLessThanOrEqual(boxes.wrapper.right + 0.5);
  expect(boxes.paragraphs.some((item) => item.hit)).toBe(false);
  expect(boxes.gutterHit).toBe(false);
  const actual = await call(page, 'read', opened.id);
  expect(actual.counts.text).toBe(actual.label);
});

test('OSR-331 a host without textStats keeps the previous interface and the same canonical bytes', async ({ page }) => {
  const absent = await call(page, 'absent', documents.russian);
  expect(absent.counts).toBe(false);
  expect(absent.invalid).toBe(true);
  expect(absent.same).toBe(true);
  expect(absent.native.snapshot_handles).toBe(0);
});

test('OSR-332 the author and the host set, change, and clear a word goal without touching the document', async ({ page }) => {
  const opened = await mount(page, documents.english, { locale: 'en', wordGoal: { editable: true, words: 50 } });
  const initial = await call(page, 'read', opened.id);
  expect(initial.goal.state).toBe('below');
  expect(initial.goal.goal).toBe('50');
  expect(initial.goal.words).toBe(initial.counts.words);
  expect(initial.goalChanges).toEqual([]);
  expect(initial.counts.text).toBe(initial.label);
  const input = page.locator(`#${opened.id} [data-editor-ui-word-goal-input]`);
  const commit = page.locator(`#${opened.id} [data-editor-ui-word-goal-commit]`);
  await input.fill('2 000');
  await commit.click();
  await frames(page);
  const changed = await call(page, 'read', opened.id);
  expect(changed.goal.goal).toBe('2000');
  expect(changed.goal.input).toBe('2000');
  expect(changed.goal.state).toBe('below');
  expect(changed.goalChanges).toEqual([2000]);
  expect(changed.canonical).toBe(initial.canonical);
  expect(changed.history.undo_entries).toBe(initial.history.undo_entries);
  expect(changed.history.redo_entries).toBe(initial.history.redo_entries);
  await input.fill('2000');
  await commit.click();
  await frames(page);
  const same = await call(page, 'read', opened.id);
  expect(same.goalChanges).toEqual([2000]);
  await page.locator(`#${opened.id} [data-editor-ui-word-goal-clear]`).click();
  await frames(page);
  const cleared = await call(page, 'read', opened.id);
  expect(cleared.goal.state).toBe('none');
  expect(cleared.goal.progressHidden).toBe(true);
  expect(cleared.goal.goal).toBeNull();
  expect(cleared.counts.text).toBe(cleared.label);
  expect(cleared.counts.state).toBe('ready');
  expect(cleared.goalChanges).toEqual([2000, null]);
  expect(cleared.canonical).toBe(opened.before.canonical);
  expect(cleared.history.undo_entries).toBe(opened.before.history.undo_entries);
  expect(cleared.native.snapshot_handles).toBe(0);
});

test('OSR-332 progress matches the displayed word count below, at, and above the goal', async ({ page }) => {
  const opened = await mount(page, documents.english, { locale: 'en', wordGoal: { editable: true, words: 50 } });
  const input = page.locator(`#${opened.id} [data-editor-ui-word-goal-input]`);
  const commit = page.locator(`#${opened.id} [data-editor-ui-word-goal-commit]`);
  const below = await call(page, 'read', opened.id);
  const words = below.stats.word_count;
  expect(words).toBeGreaterThanOrEqual(2);
  expect(Number(below.counts.words)).toBe(words);
  expect(Number(below.goal.words)).toBe(words);
  expect(below.goal.state).toBe('below');
  expect(below.goal.progressText).toBe(await call(page, 'progressSentence', 'en', words, 50));
  expect(below.goal.valueText).toBe(below.goal.progressText);
  await input.fill(String(words));
  await commit.click();
  await frames(page);
  const met = await call(page, 'read', opened.id);
  expect(met.goal.state).toBe('met');
  expect(Number(met.goal.words)).toBe(met.stats.word_count);
  expect(Number(met.goal.goal)).toBe(words);
  expect(met.goal.progressText).toBe(await call(page, 'progressSentence', 'en', words, words));
  expect(met.counts.text).toBe(met.label);
  await input.fill(String(words - 1));
  await commit.click();
  await frames(page);
  const over = await call(page, 'read', opened.id);
  expect(over.goal.state).toBe('over');
  expect(Number(over.goal.words)).toBe(over.stats.word_count);
  expect(Number(over.goal.goal)).toBe(words - 1);
  expect(over.goal.progressText).toBe(await call(page, 'progressSentence', 'en', words, words - 1));
  expect(over.goal.valueNow).toBe(String(words - 1));
  expect(over.goal.valueMax).toBe(String(words - 1));
  expect(over.canonical).toBe(opened.before.canonical);
});

test('OSR-332 a chapter one word short of 2000 does not show a full progress bar', async ({ page }) => {
  const chapter = prose([paragraph('word '.repeat(1999).trim())]);
  const { id } = await mount(page, chapter, { locale: 'en', wordGoal: { words: 2000 } });
  const current = await call(page, 'read', id);
  expect(current.goal).toMatchObject({ state: 'below', words: '1999', valueNow: '1999', valueMax: '2000' });
  const width = await page.locator(`#${id} [data-editor-ui-word-goal-fill]`).evaluate((node) => node.style.width);
  expect(width).toBe('99.95%');
});

test('OSR-332 reaching the goal is announced once and not again on the next keystroke', async ({ page }) => {
  const opened = await mount(page, documents.english, { locale: 'en', paste: true, wordGoal: { editable: true, words: 10000 } });
  const input = page.locator(`#${opened.id} [data-editor-ui-word-goal-input]`);
  const commit = page.locator(`#${opened.id} [data-editor-ui-word-goal-commit]`);
  const below = await call(page, 'read', opened.id);
  expect(below.goal.state).toBe('below');
  expect(below.goal.announced).toBe('0');
  expect(below.goal.live).toBe('');
  const words = below.stats.word_count;
  await input.fill(String(words));
  await commit.click();
  await frames(page);
  const met = await call(page, 'read', opened.id);
  expect(met.goal.state).toBe('met');
  expect(met.goal.announced).toBe('1');
  expect(met.goal.live).toBe(`Goal reached: ${words} of ${words}`);
  expect(met.goal.progressText).toContain('Goal reached');
  expect(await call(page, 'focus', opened.id)).toBe(true);
  await page.keyboard.type(' more');
  await frames(page);
  const typed = await call(page, 'read', opened.id);
  expect(typed.stats.word_count).toBeGreaterThan(words);
  expect(typed.goal.state).toBe('over');
  expect(typed.goal.announced).toBe('1');
  expect(typed.goal.live).toBe(met.goal.live);
  expect(await page.locator(`#${opened.id}-editor`).evaluate((node) => document.activeElement === node)).toBe(true);
  await input.fill(String(typed.stats.word_count + 20));
  await commit.click();
  await frames(page);
  const dropped = await call(page, 'read', opened.id);
  expect(dropped.goal.state).toBe('below');
  expect(dropped.goal.live).toBe('');
  expect(dropped.goal.announced).toBe('1');
  await input.fill(String(typed.stats.word_count));
  await page.keyboard.press('Enter');
  await frames(page);
  const again = await call(page, 'read', opened.id);
  expect(again.goal.state).toBe('met');
  expect(again.goal.announced).toBe('2');
  expect(again.goal.live).toBe(`Goal reached: ${typed.stats.word_count} of ${typed.stats.word_count}`);
});

test('OSR-332 an invalid goal is refused, the reason is shown, and the previous goal stays', async ({ page }) => {
  const opened = await mount(page, documents.russian, { locale: 'ru', wordGoal: { editable: true, words: 40 } });
  const input = page.locator(`#${opened.id} [data-editor-ui-word-goal-input]`);
  const commit = page.locator(`#${opened.id} [data-editor-ui-word-goal-commit]`);
  const before = await call(page, 'read', opened.id);
  expect(before.goal.goal).toBe('40');
  const cases = [
    ['0', 'zero'],
    ['00', 'zero'],
    ['-3', 'negative'],
    ['-0', 'negative'],
    ['1.5', 'fraction'],
    ['1,5', 'fraction'],
    ['1.0', 'fraction'],
    ['abc', 'not_a_number'],
    ['2a', 'not_a_number'],
    ['', 'empty'],
    ['   ', 'empty'],
  ];
  for (const [raw, reason] of cases) {
    await input.fill(raw);
    await commit.click();
    await frames(page);
    const actual = await call(page, 'read', opened.id);
    expect(actual.goal.goal, raw).toBe('40');
    expect(actual.goal.state, raw).toBe('below');
    expect(actual.goal.error, raw).toBe(await call(page, 'rejection', 'ru', reason));
    expect(actual.goal.invalid, raw).toBe('true');
    expect(actual.goalChanges, raw).toEqual([]);
    expect(actual.canonical, raw).toBe(before.canonical);
    expect(actual.history.undo_entries, raw).toBe(before.history.undo_entries);
    expect(actual.counts.text, raw).toBe(actual.label);
  }
  await call(page, 'setLocale', opened.id, 'en');
  const translated = await call(page, 'read', opened.id);
  expect(translated.goal.error).toBe('Enter a whole number of words greater than zero');
  expect(translated.goal.invalid).toBe('true');
  await input.fill('nope');
  await commit.click();
  await frames(page);
  const english = await call(page, 'read', opened.id);
  expect(english.goal.error).toBe(await call(page, 'rejection', 'en', 'not_a_number'));
  expect(english.goal.goal).toBe('40');
  const host = await call(page, 'invalidGoal', documents.russian);
  expect(host.cases).toEqual([true, true, true, true, true, true]);
  expect(host.acceptedNull).toBe('ready');
  expect(host.same).toBe(true);
  expect(host.historySame).toBe(true);
  expect(host.native.snapshot_handles).toBe(0);
});

test('OSR-332 the goal is keyboard reachable, labeled in Russian and English, readable in both themes, and axe-clean', async ({ page }) => {
  const opened = await mount(page, documents.russian, { locale: 'ru', wordGoal: { editable: true, words: 20 } });
  const input = page.locator(`#${opened.id} [data-editor-ui-word-goal-input]`);
  const progress = page.locator(`#${opened.id} [data-editor-ui-word-goal-progress]`);
  await expect(input).toHaveAttribute('id', /.+/);
  await expect(page.locator(`#${opened.id} .kw-ui-word-goal-label`)).toHaveAttribute('for', await input.getAttribute('id'));
  const russian = await call(page, 'read', opened.id);
  expect(russian.goal.label).toBe('Цель, слов');
  expect(russian.goal.commit).toBe('Изменить цель');
  expect(russian.goal.name).toBe('Прогресс цели');
  expect(russian.goal.progressText).toContain('из');
  await expect(progress).toHaveAttribute('tabindex', '0');
  await progress.focus();
  await expect(progress).toBeFocused();
  await input.focus();
  await expect(input).toBeFocused();
  const commit = page.locator(`#${opened.id} [data-editor-ui-word-goal-commit]`);
  const clear = page.locator(`#${opened.id} [data-editor-ui-word-goal-clear]`);
  // macOS WebKit can skip buttons whose tab order is only implicit.
  await expect(commit).toHaveAttribute('tabindex', '0');
  await expect(clear).toHaveAttribute('tabindex', '0');
  await page.keyboard.press('Tab');
  await expect(commit).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(clear).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(commit).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(input).toBeFocused();
  for (const name of ['light', 'dark']) {
    const theme = await call(page, 'goalTheme', opened.id, name);
    expect(theme.progress.contrast, name).toBeGreaterThanOrEqual(4.5);
    expect(theme.input.contrast, name).toBeGreaterThanOrEqual(4.5);
  }
  await call(page, 'setLocale', opened.id, 'en');
  const english = await call(page, 'read', opened.id);
  expect(english.goal.label).toBe('Word goal');
  expect(english.goal.commit).toBe('Change goal');
  expect(english.goal.name).toBe('Goal progress');
  expect(english.goal.progressText).toContain('of');
  expect(english.counts.text).toBe(english.label);
  const axeRu = await new AxeBuilder({ page }).include(`#${opened.id}`).withTags(selectedAxe.tags).analyze();
  expect(axeRu.violations).toEqual([]);
  await call(page, 'setLocale', opened.id, 'ru');
  const axe = await new AxeBuilder({ page }).include(`#${opened.id}`).withTags(selectedAxe.tags).analyze();
  expect(axe.violations).toEqual([]);
});

test('OSR-332 without a word goal the interface matches the word count', async ({ page }) => {
  const plain = await mount(page, documents.russian, { locale: 'ru' });
  expect(await page.locator(`#${plain.id} [data-editor-ui-word-goal]`).count()).toBe(0);
  const counts = await call(page, 'read', plain.id);
  expect(counts.goal).toBeNull();
  expect(counts.counts.text).toBe(counts.label);
  expect(counts.counts.name).toBe(counts.label);
  const idle = await mount(page, documents.english, { locale: 'en', wordGoal: { editable: true } });
  const editable = await call(page, 'read', idle.id);
  expect(editable.goal.state).toBe('none');
  expect(editable.goal.progressHidden).toBe(true);
  expect(editable.goal.live).toBe('');
  expect(editable.counts.text).toBe(editable.label);
  expect(editable.counts.name).toBe(editable.label);
  expect(editable.canonical).toBe(idle.before.canonical);
  const hostOnly = await mount(page, documents.english, { locale: 'en', wordGoal: { words: 2 } });
  const fixed = await call(page, 'read', hostOnly.id);
  expect(fixed.goal.input).toBeNull();
  expect(fixed.goal.commit).toBeNull();
  expect(fixed.goal.goal).toBe('2');
  expect(Number(fixed.goal.words)).toBe(fixed.stats.word_count);
  expect(fixed.counts.text).toBe(fixed.label);
  expect(fixed.canonical).toBe(hostOnly.before.canonical);
  expect(fixed.history.undo_entries).toBe(hostOnly.before.history.undo_entries);
});

test('OSR-331 vanilla mount shows the same count when the host opts in', async ({ page }) => {
  await page.route('**/packages/vanilla/index.js', (route) => route.fulfill({
    path: fileURLToPath(new URL('../packages/vanilla/dist/index.js', import.meta.url)),
    contentType: 'text/javascript',
  }));
  const opened = await call(page, 'vanilla', documents.english);
  expect(opened.opened).toBe('ready');
  expect(opened.uiReady).toBe('ready');
  expect(opened.counts.text).toBe(opened.label);
  expect(opened.counts.name).toBe(opened.label);
  expect(opened.native.snapshot_handles).toBe(0);
  await call(page, 'replace', opened.id, documents.empty);
  await expect(page.locator(`#${opened.id} [data-editor-ui-counts]`)).toHaveText('0 words, 0 characters');
});
