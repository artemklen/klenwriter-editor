// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { selectedAxe } from '../scripts/accessibility/oracles.mjs';

const prose = (content) => ({ schema: 'klenwriter.document', schema_version: 1, profile: 'prose', content });
const text = (value) => ({ type: 'text', text: value });
const paragraph = (value) => ({ type: 'paragraph', content: [text(value)] });
const chapter = prose([
  paragraph('Первый абзац про клён.'),
  paragraph('Второй абзац про дом.'),
  paragraph('Третий абзац про дорогу.'),
]);
const quoted = prose([
  { type: 'blockquote', content: [paragraph('Внутри цитаты один.'), paragraph('Внутри цитаты два.')] },
  paragraph('Снаружи цитаты.'),
]);

const records = new WeakMap();
const call = (page, method, ...args) => page.evaluate(({ method, args }) => window.focusHost[method](...args), { method, args });
const frames = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

test.beforeEach(async ({ page }) => {
  const errors = [];
  records.set(page, errors);
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/ui');
  await page.waitForFunction(() => !!window.ui42, undefined, { timeout: 20000 });
  await page.evaluate(async () => {
    const [wasm, dom, kwdj, ui, renderMod, packet] = await Promise.all([
      import('@klenwriter/editor-wasm'),
      import('@klenwriter/editor-dom'),
      import('@klenwriter/editor-kwdj'),
      import('@klenwriter/editor-ui'),
      import('@klenwriter/editor-kwdj/dom'),
      fetch('/extensions-packet.json').then((response) => response.json()),
    ]);
    const loaded = await wasm.loadSdkV2WithKwdjTools();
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
    const parse = (color) => {
      const match = String(color).match(/\d+/g);
      if (!match || match.length < 3) throw Error(`color ${color}`);
      return match.slice(0, 3).map(Number);
    };
    const linear = (channel) => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    };
    const lum = (value) => 0.2126 * linear(value[0]) + 0.7152 * linear(value[1]) + 0.0722 * linear(value[2]);
    const contrast = (front, back) => {
      const a = lum(parse(front));
      const b = lum(parse(back));
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };
    const same = (left, right) => parse(left).every((channel, index) => channel === parse(right)[index]);
    const focusOf = (record) => {
      const root = record.wrapper.querySelector('[data-editor-ui-focus]');
      const button = record.wrapper.querySelector('[data-editor-ui-focus-toggle]');
      const live = record.wrapper.querySelector('[data-editor-ui-focus-state]');
      const paragraphs = [...record.element.querySelectorAll('p')].map((node) => {
        const style = getComputedStyle(node);
        return { text: node.textContent, color: style.color, opacity: style.opacity };
      });
      return {
        present: !!root,
        state: root?.dataset.state ?? null,
        pressed: button?.getAttribute('aria-pressed') ?? null,
        label: button?.textContent ?? '',
        shortcuts: button?.getAttribute('aria-keyshortcuts') ?? null,
        live: live?.textContent ?? '',
        liveRole: live?.getAttribute('role') ?? null,
        liveAtomic: live?.getAttribute('aria-atomic') ?? null,
        editorClass: record.element.className,
        editorColor: getComputedStyle(record.element).color,
        paragraphs,
      };
    };
    const profile = () => ({
      toolbar: [], insertions: [], blockActions: [],
      moves: () => [{
        id: 'up', direction: 'up', label: { ru: 'Выше', en: 'Up' },
        command: { id: 'org.example/not-a-move', payload_json: '{}' },
      }],
    });
    const textsOf = (editor) => {
      const state = stateOf(editor);
      const read = (node) => {
        const response = editor.read({ kind: 'node', stamp: state.stamp, node });
        if (response.status !== 'ok' || response.value.kind !== 'node') throw Error('node');
        return response.value.node;
      };
      const out = [];
      const walk = (node) => {
        const view = read(node);
        if (typeof view.text === 'string') out.push(view);
        for (const child of view.children) walk(child);
      };
      walk(state.root);
      return out;
    };
    window.focusHost = {
      async mount(config = {}) {
        const id = `focus-${++serial}`;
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
        wrapper.append(toolbar, element, gutter, entry);
        document.querySelector('#ui-mounts').append(wrapper);
        const options = {
          abi: 'editor-sdk/2', build_id: loaded.sdk.manifest.build_id, profile: packet.kwdjProfile,
          admission: 'validate', access: 'editable', registry_json: packet.kwdjRegistryJson,
          profile_options_json: JSON.stringify({ identities: { media: [], references: [] }, limits: null }),
        };
        const editor = dom.mountEditor({
          element,
          renderers: renderMod.kwdjBasicRenderers,
          editor: { input: new TextEncoder().encode(JSON.stringify(config.source)), options, loader: async () => loaded.sdk },
        });
        const opened = await editor.ready;
        if (opened.status !== 'ready') throw Error(`mount ${JSON.stringify(opened)}`);
        const record = { id, wrapper, element, editor, ui: null, locale: config.locale ?? 'ru' };
        if (config.focusMode !== false) {
          const created = ui.createEditorUi({
            editor, editorElement: element, slots: { toolbar, gutter, entry }, locale: record.locale, profile,
            ...(config.focusMode === undefined ? { focusMode: true } : config.focusMode === null ? {} : { focusMode: config.focusMode }),
          });
          if (!created || created.status) throw Error(`ui ${JSON.stringify(created)}`);
          const uiReady = await created.ready;
          if (uiReady.status !== 'ready') throw Error(`ui ready ${JSON.stringify(uiReady)}`);
          record.ui = created;
        }
        mounts.set(id, record);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const state = stateOf(editor);
        return {
          id,
          canonical: await canonicalOf(editor),
          history: state.history,
          epoch: state.stamp.history_epoch,
          focus: focusOf(record),
        };
      },
      async read(id) {
        const record = mounts.get(id);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const state = stateOf(record.editor);
        return {
          focus: focusOf(record),
          canonical: await canonicalOf(record.editor),
          history: state.history,
          epoch: state.stamp.history_epoch,
          selection: state.selection,
        };
      },
      async placeCaret(id, index = 0) {
        const record = mounts.get(id);
        const leaves = textsOf(record.editor);
        const leaf = leaves[index];
        if (!leaf?.text) throw Error('no text');
        const point = { kind: 'text', node: leaf.id, offset: leaf.text.length, affinity: 'after' };
        const selected = await settle(record.editor.submit({
          kind: 'set_selection', stamp: record.editor.capture(),
          selection: { anchor: point, focus: point },
        }));
        if (selected.status !== 'ok') throw Error(`selection ${JSON.stringify(selected)}`);
        record.element.focus();
      },
      async selectSpan(id, from, to) {
        const record = mounts.get(id);
        const leaves = textsOf(record.editor);
        const start = leaves[from];
        const end = leaves[to];
        if (!start?.text || !end?.text) throw Error('span');
        const point = (leaf, offset) => ({ kind: 'text', node: leaf.id, offset, affinity: 'after' });
        const selected = await settle(record.editor.submit({
          kind: 'set_selection', stamp: record.editor.capture(),
          selection: { anchor: point(start, 0), focus: point(end, end.text.length) },
        }));
        if (selected.status !== 'ok') throw Error(`span ${JSON.stringify(selected)}`);
        record.element.focus();
      },
      focusEditor(id) {
        mounts.get(id).element.focus();
        return document.activeElement === mounts.get(id).element;
      },
      async typeSlash(id) {
        const record = mounts.get(id);
        record.element.focus();
        const response = await settle(record.editor.submit({
          kind: 'command', stamp: record.editor.capture(),
          command: kwdj.kwdjCommand({ kind: 'insert_text', text: '/' }),
          history_hint: { kind: 'isolated' },
        }));
        if (response.status !== 'ok') throw Error(`type ${JSON.stringify(response)}`);
      },
      composingChord(id) {
        const record = mounts.get(id);
        const before = record.wrapper.querySelector('[data-editor-ui-focus-toggle]')?.getAttribute('aria-pressed');
        const event = new KeyboardEvent('keydown', {
          key: 'F', code: 'KeyF', ctrlKey: true, shiftKey: true, isComposing: true, bubbles: true, cancelable: true,
        });
        record.element.dispatchEvent(event);
        return {
          prevented: event.defaultPrevented,
          isComposing: event.isComposing,
          before,
          after: record.wrapper.querySelector('[data-editor-ui-focus-toggle]')?.getAttribute('aria-pressed'),
        };
      },
      plainChord(id) {
        const record = mounts.get(id);
        const event = new KeyboardEvent('keydown', {
          key: '/', bubbles: true, cancelable: true,
        });
        record.element.dispatchEvent(event);
        return event.defaultPrevented;
      },
      menu(id) {
        const record = mounts.get(id);
        const menu = record.wrapper.querySelector('[role=menu]');
        const editor = getComputedStyle(record.element).color;
        const dim = [...record.element.querySelectorAll('p')].find((node) => !same(getComputedStyle(node).color, editor));
        if (!menu || !dim) return null;
        return {
          open: !menu.hidden && getComputedStyle(menu).display !== 'none',
          menuColor: getComputedStyle(menu).color,
          paragraphColor: getComputedStyle(dim).color,
          same: same(getComputedStyle(menu).color, getComputedStyle(dim).color),
          menuMatchesEditor: same(getComputedStyle(menu).color, editor),
        };
      },
      setLocale(id, locale) {
        const record = mounts.get(id);
        record.locale = locale;
        record.ui.setLocale(locale);
      },
      theme(id, name, refresh = true) {
        const record = mounts.get(id);
        const themes = {
          light: ['rgb(255, 249, 236)', 'rgb(52, 44, 35)'],
          dark: ['rgb(40, 39, 42)', 'rgb(247, 241, 232)'],
          contrast: ['rgb(0, 0, 0)', 'rgb(255, 255, 255)'],
        };
        const pair = themes[name];
        if (!pair) throw Error(`theme ${name}`);
        record.wrapper.style.backgroundColor = pair[0];
        record.wrapper.style.color = pair[1];
        if (refresh) record.ui.refresh();
        const paper = pair[0];
        const rows = [...record.element.querySelectorAll('p')].map((node) => {
          const color = getComputedStyle(node).color;
          return { text: node.textContent, color, ratio: contrast(color, paper) };
        });
        return { rows, editor: getComputedStyle(record.element).color };
      },
      invalid() {
        const editor = mounts.values().next().value?.editor;
        const editorElement = document.createElement('div');
        const toolbar = document.createElement('div');
        const gutter = document.createElement('div');
        const entry = document.createElement('div');
        document.body.append(editorElement, toolbar, gutter, entry);
        const created = ui.createEditorUi({
          editor, editorElement, slots: { toolbar, gutter, entry }, locale: 'ru', profile,
          focusMode: 'on',
        });
        editorElement.remove(); toolbar.remove(); gutter.remove(); entry.remove();
        return !!editor && created?.status === 'ui_refused' && created.code === 'ui.invalid_options';
      },
      async destroy(id) {
        const record = mounts.get(id);
        if (!record) return null;
        record.ui?.destroy();
        const receipt = record.editor.destroy();
        await receipt.settled;
        record.wrapper.remove();
        mounts.delete(id);
        return record.editor.nativeResources();
      },
    };
  });
});

test.afterEach(async ({ page }) => {
  const errors = records.get(page);
  const native = await page.evaluate(async () => {
    const host = window.focusHost;
    if (!host) return [];
    return Promise.all([...document.querySelectorAll('[id^=focus-]')].map((node) => host.destroy(node.id)));
  });
  for (const resources of native) {
    if (resources) expect(resources.snapshot_handles).toBe(0);
  }
  expect(errors).toEqual([]);
});

const mount = (page, source, config = {}) => call(page, 'mount', { source, ...config });

test('OSR-335 the author toggles focus from the button and the keyboard without changing the document', async ({ page }) => {
  const plain = await mount(page, chapter, { locale: 'ru', focusMode: null });
  expect(plain.focus.present).toBe(false);
  expect(new Set(plain.focus.paragraphs.map((row) => row.color)).size).toBe(1);
  expect(plain.focus.paragraphs.every((row) => row.opacity === '1')).toBe(true);

  const opened = await mount(page, chapter, { locale: 'ru', focusMode: true });
  expect(opened.focus.present).toBe(true);
  expect(opened.focus.pressed).toBe('false');
  expect(opened.focus.label).toBe('Режим фокуса');
  expect(opened.focus.state).toBe('off');
  expect(opened.focus.editorClass).not.toContain('kw-ui-focus');
  expect(new Set(opened.focus.paragraphs.map((row) => row.color)).size).toBe(1);
  expect(opened.focus.paragraphs[0].color).toBe(plain.focus.paragraphs[0].color);
  expect(opened.canonical).toBe(plain.canonical);

  const button = page.locator(`#${opened.id} [data-editor-ui-focus-toggle]`);
  await expect(button).toBeVisible();
  const box = await button.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(32);
  expect(box?.width).toBeGreaterThanOrEqual(32);
  await button.focus();
  await page.keyboard.press('Enter');
  await frames(page);
  const enabled = await call(page, 'read', opened.id);
  expect(enabled.focus.pressed).toBe('true');
  expect(enabled.focus.state).toBe('on');
  expect(enabled.focus.live).toBe('Режим фокуса включён');
  expect(enabled.focus.liveRole).toBe('status');
  expect(enabled.canonical).toBe(opened.canonical);
  expect(enabled.history.undo_entries).toBe(opened.history.undo_entries);
  expect(enabled.history.redo_entries).toBe(opened.history.redo_entries);
  expect(enabled.epoch).toBe(opened.epoch);

  await call(page, 'focusEditor', opened.id);
  await page.keyboard.press('Control+Shift+F');
  await frames(page);
  const disabled = await call(page, 'read', opened.id);
  expect(disabled.focus.pressed).toBe('false');
  expect(disabled.focus.live).toBe('Режим фокуса выключен');
  expect(disabled.canonical).toBe(opened.canonical);
  expect(disabled.history.undo_entries).toBe(opened.history.undo_entries);
  expect(disabled.epoch).toBe(opened.epoch);
  expect(new Set(disabled.focus.paragraphs.map((row) => row.color)).size).toBe(1);
  expect(disabled.focus.paragraphs[0].color).toBe(plain.focus.paragraphs[0].color);
  const russianChord = await page.locator(`#${opened.id}-editor`).evaluate((editor) => {
    const event = new KeyboardEvent('keydown', {
      key: 'А', code: 'KeyF', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true,
    });
    editor.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(russianChord).toBe(true);
  expect((await call(page, 'read', opened.id)).focus.pressed).toBe('true');
  expect(await call(page, 'invalid')).toBe(true);
});

test('OSR-335 the caret block stays sharp and a multi-block selection keeps every selected block sharp', async ({ page }) => {
  const opened = await mount(page, chapter, { locale: 'ru', focusMode: { enabled: true } });
  expect(opened.focus.pressed).toBe('true');
  await call(page, 'placeCaret', opened.id, 0);
  await frames(page);
  const first = await call(page, 'read', opened.id);
  expect(first.focus.paragraphs[0].color).toBe(first.focus.editorColor);
  expect(first.focus.paragraphs[1].color).not.toBe(first.focus.editorColor);
  expect(first.focus.paragraphs[2].color).toBe(first.focus.paragraphs[1].color);
  expect(first.focus.paragraphs.every((row) => row.opacity === '1')).toBe(true);
  expect(first.canonical).toBe(opened.canonical);
  expect(first.history.undo_entries).toBe(opened.history.undo_entries);
  expect(first.epoch).toBe(opened.epoch);

  await call(page, 'placeCaret', opened.id, 1);
  await frames(page);
  const second = await call(page, 'read', opened.id);
  expect(second.focus.paragraphs[1].color).toBe(second.focus.editorColor);
  expect(second.focus.paragraphs[0].color).not.toBe(second.focus.editorColor);
  expect(second.focus.paragraphs[2].color).toBe(second.focus.paragraphs[0].color);
  expect(second.canonical).toBe(opened.canonical);
  expect(second.epoch).toBe(opened.epoch);

  await call(page, 'selectSpan', opened.id, 0, 1);
  await frames(page);
  const spanned = await call(page, 'read', opened.id);
  expect(spanned.focus.paragraphs[0].color).toBe(spanned.focus.editorColor);
  expect(spanned.focus.paragraphs[1].color).toBe(spanned.focus.editorColor);
  expect(spanned.focus.paragraphs[2].color).not.toBe(spanned.focus.editorColor);
  expect(spanned.canonical).toBe(opened.canonical);
  expect(spanned.history.undo_entries).toBe(opened.history.undo_entries);

  await call(page, 'focusEditor', opened.id);
  await page.keyboard.press('ControlOrMeta+a');
  await frames(page);
  const all = await call(page, 'read', opened.id);
  expect(all.focus.paragraphs.every((row) => row.color === all.focus.editorColor)).toBe(true);
  expect(all.canonical).toBe(opened.canonical);
  expect(all.history.undo_entries).toBe(opened.history.undo_entries);

  const quote = await mount(page, quoted, { locale: 'ru', focusMode: { enabled: true } });
  await call(page, 'placeCaret', quote.id, 0);
  await frames(page);
  const inside = await call(page, 'read', quote.id);
  expect(inside.focus.paragraphs[0].color).toBe(inside.focus.editorColor);
  expect(inside.focus.paragraphs[1].color).not.toBe(inside.focus.editorColor);
  expect(inside.focus.paragraphs[2].color).toBe(inside.focus.paragraphs[1].color);
});

test('OSR-335 dimmed text stays readable in both themes, in Russian and English, and axe-clean', async ({ page }) => {
  const opened = await mount(page, chapter, { locale: 'ru', focusMode: { enabled: true } });
  await call(page, 'placeCaret', opened.id, 0);
  await frames(page);
  // A host theme change alone must repaint, even with a stationary caret.
  await call(page, 'theme', opened.id, 'dark', false);
  await frames(page);
  const idle = await call(page, 'theme', opened.id, 'dark', false);
  expect(new Set(idle.rows.map((row) => row.color)).size).toBeGreaterThan(1);
  for (const row of idle.rows) expect(row.ratio, row.text).toBeGreaterThanOrEqual(4.5);
  for (const name of ['light', 'dark', 'contrast']) {
    await call(page, 'theme', opened.id, name);
    await frames(page);
    const painted = await call(page, 'theme', opened.id, name);
    const colors = new Set(painted.rows.map((row) => row.color));
    expect(colors.size, name).toBeGreaterThan(1);
    for (const row of painted.rows) expect(row.ratio, `${name} ${row.text}`).toBeGreaterThanOrEqual(4.5);
    expect(painted.rows.some((row) => row.color === painted.editor), name).toBe(true);
  }
  const button = page.locator(`#${opened.id} [data-editor-ui-focus-toggle]`);
  await button.focus();
  await expect(button).toBeFocused();
  expect((await call(page, 'read', opened.id)).focus.shortcuts).toBe('Control+Shift+F Meta+Shift+F');
  await call(page, 'setLocale', opened.id, 'en');
  const english = await call(page, 'read', opened.id);
  expect(english.focus.label).toBe('Focus mode');
  expect(english.focus.live).toBe('Focus mode on');
  await call(page, 'theme', opened.id, 'light');
  await frames(page);
  const axe = await new AxeBuilder({ page }).include(`#${opened.id}`).withTags(selectedAxe.tags).analyze();
  expect(axe.violations).toEqual([]);
});

test('OSR-335 typing, a composing chord, and the block menu still work when focus is on', async ({ page }) => {
  const opened = await mount(page, chapter, { locale: 'en', focusMode: { enabled: true } });
  await call(page, 'placeCaret', opened.id, 0);
  await frames(page);
  expect(await call(page, 'plainChord', opened.id)).toBe(false);
  const composing = await call(page, 'composingChord', opened.id);
  expect(composing.isComposing).toBe(true);
  expect(composing.prevented).toBe(false);
  expect(composing.after).toBe(composing.before);
  await call(page, 'typeSlash', opened.id);
  await frames(page);
  const typed = await call(page, 'read', opened.id);
  expect(typed.canonical).toContain('/');
  expect(Number(typed.history.undo_entries)).toBe(Number(opened.history.undo_entries) + 1);
  expect(typed.focus.pressed).toBe('true');
  await page.locator(`#${opened.id} [data-editor-ui-control=move]`).click();
  await frames(page);
  await expect(page.locator(`#${opened.id} [role=menu]`)).toBeVisible();
  const menu = await call(page, 'menu', opened.id);
  expect(menu.open).toBe(true);
  expect(menu.same).toBe(false);
});
