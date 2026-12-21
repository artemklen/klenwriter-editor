// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { selectedAxe } from '../scripts/accessibility/oracles.mjs';

const prose = (content) => ({ schema: 'klenwriter.document', schema_version: 1, profile: 'prose', content });
const text = (value) => ({ type: 'text', text: value });
const paragraph = (value) => ({ type: 'paragraph', content: [text(value)] });
const long = prose(Array.from({ length: 48 }, (_, index) => paragraph(`Строка ${index + 1}. Клён.`)));

const records = new WeakMap();
const call = (page, method, ...args) => page.evaluate(({ method, args }) => window.typewriterHost[method](...args), { method, args });
const frames = (page) => page.evaluate(() => new Promise((resolve) => {
  let left = 4;
  const step = () => { if (--left <= 0) resolve(); else requestAnimationFrame(step); };
  requestAnimationFrame(step);
}));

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
    const lineOf = (editor) => {
      const selection = getSelection();
      if (!selection || selection.rangeCount < 1 || !selection.focusNode || !editor.contains(selection.focusNode)) return null;
      const range = document.createRange();
      const offset = selection.focusOffset;
      const node = selection.focusNode;
      range.setStart(node, offset);
      range.collapse(true);
      let rect = [...range.getClientRects()].find((item) => item.height > 0) ?? null;
      if (!rect && node.nodeType === Node.TEXT_NODE) {
        const start = Math.max(0, offset - 1);
        const end = Math.min(node.length, Math.max(offset + 1, start + 1));
        if (end > start) {
          range.setStart(node, start);
          range.setEnd(node, end);
          rect = [...range.getClientRects()].find((item) => item.height > 0) ?? null;
        }
      }
      if (!rect) {
        const host = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
        const block = host?.closest('[data-editor-node]');
        const boxes = block ? [...block.getClientRects()].filter((item) => item.height > 0) : [];
        rect = boxes.length === 1 ? boxes[0] : null;
      }
      if (!rect) return null;
      const box = editor.getBoundingClientRect();
      const top = rect.top - (box.top + editor.clientTop);
      const { height } = rect;
      const client = editor.clientHeight;
      return {
        top,
        height,
        bottom: top + height,
        client,
        scrollTop: editor.scrollTop,
        scrollHeight: editor.scrollHeight,
        max: Math.max(0, editor.scrollHeight - client),
        centerDelta: Math.abs(top + height / 2 - client / 2),
        visible: top >= -2 && top + height <= client + 2,
        collapsed: selection.isCollapsed,
        active: document.activeElement === editor || editor.contains(document.activeElement),
      };
    };
    const profile = () => ({
      toolbar: [], insertions: [], blockActions: [],
      moves: () => [{
        id: 'up', direction: 'up', label: { ru: 'Выше', en: 'Up' },
        command: { id: 'org.example/not-a-move', payload_json: '{}' },
      }],
    });
    window.typewriterHost = {
      async mount(config = {}) {
        const id = `typewriter-${++serial}`;
        const wrapper = document.createElement('section');
        wrapper.id = id;
        wrapper.className = 'ui-fixture';
        const toolbar = document.createElement('div');
        const gutter = document.createElement('div');
        const entry = document.createElement('div');
        const element = document.createElement('div');
        element.id = `${id}-editor`;
        element.className = 'ui-fixture-editor';
        element.style.boxSizing = 'border-box';
        element.style.width = '720px';
        if (config.page) {
          element.style.height = 'auto';
          element.style.overflow = 'visible';
        } else {
          element.style.height = '240px';
          element.style.overflowY = 'auto';
        }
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
        const created = ui.createEditorUi({
          editor, editorElement: element, slots: { toolbar, gutter, entry }, locale: record.locale, profile,
          ...(config.typewriter === undefined || config.typewriter === null ? {} : { typewriter: config.typewriter }),
        });
        if (!created || created.status) throw Error(`ui ${JSON.stringify(created)}`);
        const uiReady = await created.ready;
        if (uiReady.status !== 'ready') throw Error(`ui ready ${JSON.stringify(uiReady)}`);
        record.ui = created;
        mounts.set(id, record);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const state = stateOf(editor);
        const root = wrapper.querySelector('[data-editor-ui-typewriter]');
        const button = wrapper.querySelector('[data-editor-ui-typewriter-toggle]');
        const live = wrapper.querySelector('[data-editor-ui-typewriter-state]');
        return {
          id,
          canonical: await canonicalOf(editor),
          history: state.history,
          epoch: state.stamp.history_epoch,
          present: !!root,
          pressed: button?.getAttribute('aria-pressed') ?? null,
          label: button?.textContent ?? '',
          state: root?.dataset.state ?? null,
          shortcuts: button?.getAttribute('aria-keyshortcuts') ?? null,
          live: live?.textContent ?? '',
          liveRole: live?.getAttribute('role') ?? null,
        };
      },
      async read(id) {
        const record = mounts.get(id);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const state = stateOf(record.editor);
        const root = record.wrapper.querySelector('[data-editor-ui-typewriter]');
        const button = record.wrapper.querySelector('[data-editor-ui-typewriter-toggle]');
        const live = record.wrapper.querySelector('[data-editor-ui-typewriter-state]');
        return {
          present: !!root,
          pressed: button?.getAttribute('aria-pressed') ?? null,
          label: button?.textContent ?? '',
          state: root?.dataset.state ?? null,
          shortcuts: button?.getAttribute('aria-keyshortcuts') ?? null,
          live: live?.textContent ?? '',
          liveRole: live?.getAttribute('role') ?? null,
          liveAtomic: live?.getAttribute('aria-atomic') ?? null,
          canonical: await canonicalOf(record.editor),
          history: state.history,
          epoch: state.stamp.history_epoch,
          line: lineOf(record.element),
        };
      },
      async placeCaret(id, index = 0) {
        const record = mounts.get(id);
        const leaves = textsOf(record.editor);
        const leaf = leaves[index];
        if (!leaf?.text) throw Error('no text');
        const point = { kind: 'text', node: leaf.id, offset: Math.min(1, leaf.text.length), affinity: 'after' };
        const selected = await settle(record.editor.submit({
          kind: 'set_selection', stamp: record.editor.capture(),
          selection: { anchor: point, focus: point },
        }));
        if (selected.status !== 'ok') throw Error(`selection ${JSON.stringify(selected)}`);
        record.element.focus();
        return leaves.length;
      },
      focusEditor(id) {
        const record = mounts.get(id);
        record.element.focus();
        return document.activeElement === record.element;
      },
      scrollTo(id, top) {
        const record = mounts.get(id);
        const max = Math.max(0, record.element.scrollHeight - record.element.clientHeight);
        record.element.scrollTop = top === 'end' ? max : top;
        return { scrollTop: record.element.scrollTop, scrollHeight: record.element.scrollHeight, max };
      },
      viewport(id) {
        const record = mounts.get(id);
        const line = lineOf(record.element);
        if (!line) return null;
        const top = line.top + record.element.getBoundingClientRect().top + record.element.clientTop;
        const height = line.height;
        const client = window.innerHeight;
        return {
          top, height, client, scrollY: window.scrollY,
          centerDelta: Math.abs(top + height / 2 - client / 2),
          visible: top >= -2 && top + height <= client + 2,
        };
      },
      parkViewport(id) {
        const record = mounts.get(id);
        const line = lineOf(record.element);
        if (!line) throw Error('no line');
        const top = line.top + record.element.getBoundingClientRect().top + record.element.clientTop;
        window.scrollTo(0, window.scrollY + top - 8);
        return window.scrollY;
      },
      park(id) {
        const record = mounts.get(id);
        const line = lineOf(record.element);
        if (!line) throw Error('no line');
        const next = record.element.scrollTop + line.top - 4;
        record.element.scrollTop = Math.max(0, Math.min(line.max, next));
        return lineOf(record.element);
      },
      composingChord(id) {
        const record = mounts.get(id);
        const before = record.wrapper.querySelector('[data-editor-ui-typewriter-toggle]')?.getAttribute('aria-pressed');
        const event = new KeyboardEvent('keydown', {
          key: 'T', code: 'KeyT', ctrlKey: true, shiftKey: true, isComposing: true, bubbles: true, cancelable: true,
        });
        record.element.dispatchEvent(event);
        return {
          prevented: event.defaultPrevented,
          before,
          after: record.wrapper.querySelector('[data-editor-ui-typewriter-toggle]')?.getAttribute('aria-pressed'),
        };
      },
      async compose(id) {
        const record = mounts.get(id);
        const before = await canonicalOf(record.editor);
        const pressed = record.wrapper.querySelector('[data-editor-ui-typewriter-toggle]')?.getAttribute('aria-pressed');
        record.element.focus();
        const start = new CompositionEvent('compositionstart', { bubbles: true, data: '' });
        record.element.dispatchEvent(start);
        const text = record.element.querySelector('p')?.querySelector('*')?.firstChild ?? record.element.querySelector('p')?.firstChild;
        if (!text || text.nodeType !== Node.TEXT_NODE) throw Error('missing composed text');
        const original = text.data;
        text.data = `${original}я`;
        record.element.dispatchEvent(new CompositionEvent('compositionupdate', { bubbles: true, data: 'я' }));
        text.data = original;
        const end = new CompositionEvent('compositionend', { bubbles: true, data: '' });
        record.element.dispatchEvent(end);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return {
          startPrevented: start.defaultPrevented,
          endPrevented: end.defaultPrevented,
          pressed,
          afterPressed: record.wrapper.querySelector('[data-editor-ui-typewriter-toggle]')?.getAttribute('aria-pressed'),
          canonical: await canonicalOf(record.editor),
          before,
        };
      },
      async typeLetter(id) {
        const record = mounts.get(id);
        record.element.focus();
        const response = await settle(record.editor.submit({
          kind: 'command', stamp: record.editor.capture(),
          command: kwdj.kwdjCommand({ kind: 'insert_text', text: 'я' }),
          history_hint: { kind: 'isolated' },
        }));
        if (response.status !== 'ok') throw Error(`type ${JSON.stringify(response)}`);
      },
      menu(id) {
        const record = mounts.get(id);
        const menu = record.wrapper.querySelector('[role=menu]');
        return { open: !!menu && !menu.hidden && getComputedStyle(menu).display !== 'none' };
      },
      setLocale(id, locale) {
        const record = mounts.get(id);
        record.locale = locale;
        record.ui.setLocale(locale);
      },
      theme(id, name) {
        const record = mounts.get(id);
        const themes = {
          light: ['rgb(255, 249, 236)', 'rgb(52, 44, 35)'],
          dark: ['rgb(40, 39, 42)', 'rgb(247, 241, 232)'],
        };
        const pair = themes[name];
        if (!pair) throw Error(`theme ${name}`);
        const entry = record.wrapper.querySelector('.kw-ui-entry');
        entry.style.backgroundColor = pair[0];
        entry.style.color = pair[1];
        record.wrapper.style.backgroundColor = pair[0];
        record.wrapper.style.color = pair[1];
        const button = record.wrapper.querySelector('[data-editor-ui-typewriter-toggle]');
        const color = getComputedStyle(button).color;
        const background = getComputedStyle(entry).backgroundColor;
        return { color, background, ratio: contrast(color, background), label: button.textContent };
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
          typewriter: 'on',
        });
        editorElement.remove(); toolbar.remove(); gutter.remove(); entry.remove();
        return !!editor && created?.status === 'ui_refused' && created.code === 'ui.invalid_options';
      },
      async destroy(id) {
        const record = mounts.get(id);
        if (!record) return null;
        const uiReceipt = record.ui?.destroy();
        if (uiReceipt?.settled) await uiReceipt.settled;
        const receipt = record.editor.destroy();
        await receipt.settled;
        record.wrapper.remove();
        mounts.delete(id);
        return { native: record.editor.nativeResources() };
      },
    };
  });
});

test.afterEach(async ({ page }) => {
  const errors = records.get(page);
  const native = await page.evaluate(async () => {
    const host = window.typewriterHost;
    if (!host) return [];
    return Promise.all([...document.querySelectorAll('[id^=typewriter-]')].map((node) => host.destroy(node.id)));
  });
  for (const resources of native) {
    if (resources?.native) expect(resources.native.snapshot_handles).toBe(0);
  }
  expect(errors).toEqual([]);
});

const mount = (page, source, config = {}) => call(page, 'mount', { source, ...config });
const withinLine = (line, earlier) => Math.abs(line.top - earlier.top) <= Math.max(line.height, earlier.height) + 1;

test('OSR-336 the author toggles typewriter from the button and the keyboard without changing the document', async ({ page }) => {
  const absent = await mount(page, long, { locale: 'ru', typewriter: null });
  expect(absent.present).toBe(false);
  expect(absent.pressed).toBe(null);

  const opened = await mount(page, long, { locale: 'ru', typewriter: true });
  expect(opened.present).toBe(true);
  expect(opened.pressed).toBe('false');
  expect(opened.label).toBe('Печатная машинка');
  expect(opened.state).toBe('off');
  expect(opened.canonical).toBe(absent.canonical);

  const button = page.locator(`#${opened.id} [data-editor-ui-typewriter-toggle]`);
  await expect(button).toBeVisible();
  const box = await button.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(32);
  expect(box?.width).toBeGreaterThanOrEqual(32);
  await button.focus();
  await page.keyboard.press('Enter');
  await frames(page);
  const enabled = await call(page, 'read', opened.id);
  expect(enabled.pressed).toBe('true');
  expect(enabled.state).toBe('on');
  expect(enabled.live).toBe('Печатная машинка включена');
  expect(enabled.liveRole).toBe('status');
  expect(enabled.liveAtomic).toBe('true');
  expect(enabled.canonical).toBe(opened.canonical);
  expect(enabled.history.undo_entries).toBe(opened.history.undo_entries);
  expect(enabled.history.redo_entries).toBe(opened.history.redo_entries);
  expect(enabled.epoch).toBe(opened.epoch);

  await call(page, 'focusEditor', opened.id);
  await page.keyboard.press('Control+Shift+T');
  await frames(page);
  const disabled = await call(page, 'read', opened.id);
  expect(disabled.pressed).toBe('false');
  expect(disabled.live).toBe('Печатная машинка выключена');
  expect(disabled.canonical).toBe(opened.canonical);
  expect(disabled.history.undo_entries).toBe(opened.history.undo_entries);
  expect(disabled.epoch).toBe(opened.epoch);
  expect(await call(page, 'invalid')).toBe(true);

  const started = await mount(page, long, { locale: 'ru', typewriter: { enabled: true } });
  expect(started.pressed).toBe('true');
  expect(started.state).toBe('on');
  expect(started.live).toBe('Печатная машинка включена');
  expect(started.canonical).toBe(absent.canonical);
});

test('OSR-336 the caret line stays at one height after typing, Enter, and keyboard movement', async ({ page }) => {
  const opened = await mount(page, long, { locale: 'ru', typewriter: { enabled: true } });
  await page.locator(`#${opened.id}-editor p`).nth(20).click();
  await frames(page);
  const parked = await call(page, 'park', opened.id);
  expect(parked.centerDelta).toBeGreaterThan(parked.height);

  await call(page, 'focusEditor', opened.id);
  await page.keyboard.press('ArrowDown');
  await frames(page);
  const held = await call(page, 'read', opened.id);
  expect(held.line.visible, JSON.stringify(held.line)).toBe(true);
  expect(held.line.centerDelta, JSON.stringify(held.line)).toBeLessThanOrEqual(held.line.height + 1);
  expect(held.line.active).toBe(true);
  expect(held.canonical).toBe(opened.canonical);
  expect(held.history.undo_entries).toBe(opened.history.undo_entries);

  await page.keyboard.type('a');
  await frames(page);
  const typed = await call(page, 'read', opened.id);
  expect(typed.canonical).toContain('a');
  expect(Number(typed.history.undo_entries)).toBe(Number(opened.history.undo_entries) + 1);
  expect(typed.line.visible, JSON.stringify(typed.line)).toBe(true);
  expect(typed.line.centerDelta, JSON.stringify(typed.line)).toBeLessThanOrEqual(typed.line.height + 1);
  expect(withinLine(typed.line, held.line), JSON.stringify({ held: held.line, typed: typed.line })).toBe(true);

  await page.keyboard.press('Enter');
  await frames(page);
  const entered = await call(page, 'read', opened.id);
  expect(entered.line.visible, JSON.stringify(entered.line)).toBe(true);
  expect(entered.line.centerDelta, JSON.stringify(entered.line)).toBeLessThanOrEqual(entered.line.height + 1);
  expect(withinLine(entered.line, held.line), JSON.stringify({ held: held.line, entered: entered.line })).toBe(true);
  expect(Number(entered.history.undo_entries)).toBeGreaterThan(Number(typed.history.undo_entries));

  await page.keyboard.press('ArrowUp');
  await frames(page);
  await page.keyboard.press('ArrowDown');
  await frames(page);
  const moved = await call(page, 'read', opened.id);
  expect(moved.line.visible, JSON.stringify(moved.line)).toBe(true);
  expect(moved.line.centerDelta, JSON.stringify(moved.line)).toBeLessThanOrEqual(moved.line.height + 1);
  expect(withinLine(moved.line, held.line), JSON.stringify({ held: held.line, moved: moved.line })).toBe(true);
  expect(moved.line.active).toBe(true);
  expect(moved.epoch).toBe(entered.epoch);
});

test('OSR-336 the held arrow follows individual blank lines between hard breaks', async ({ page }) => {
  const source = structuredClone(long);
  source.content[15].content = [text('Первая строка'), ...Array.from({ length: 12 }, () => ({ type: 'hard_break' })), text('После')];
  const opened = await mount(page, source, { typewriter: { enabled: true } });
  const editor = page.locator(`#${opened.id}-editor`);
  await editor.locator('p').nth(14).click();
  await frames(page);
  await page.keyboard.down('ArrowDown');
  try {
    await frames(page);
    const first = await call(page, 'read', opened.id);
    expect(first.line.centerDelta).toBeLessThanOrEqual(first.line.height + 1);
    for (let step = 0; step < 3; step++) {
      await page.keyboard.down('ArrowDown');
      await frames(page);
      const blank = await editor.evaluate((element) => {
        const selection = getSelection();
        const next = selection.focusNode.childNodes[selection.focusOffset];
        if (next?.nodeName !== 'BR') throw Error('Expected a caret before a hard break');
        const rect = next.getBoundingClientRect();
        const box = element.getBoundingClientRect();
        return { height: rect.height, delta: Math.abs(rect.top + rect.height / 2 - box.top - element.clientHeight / 2) };
      });
      expect(blank.height).toBeGreaterThan(0);
      expect(blank.delta).toBeLessThanOrEqual(blank.height + 1);
    }
  } finally {
    await page.keyboard.up('ArrowDown');
  }
  const after = await call(page, 'read', opened.id);
  expect(after.canonical).toBe(opened.canonical);
  expect(after.history).toEqual(opened.history);
});

test('OSR-336 the caret line stays at one height when the page itself scrolls', async ({ page }) => {
  const opened = await mount(page, long, { locale: 'ru', typewriter: { enabled: true }, page: true });
  await page.locator(`#${opened.id}-editor p`).nth(24).click();
  await frames(page);
  await call(page, 'parkViewport', opened.id);
  await frames(page);
  const parked = await call(page, 'viewport', opened.id);
  expect(parked.centerDelta, JSON.stringify(parked)).toBeGreaterThan(parked.height);
  await page.keyboard.press('ArrowDown');
  await frames(page);
  const held = await call(page, 'viewport', opened.id);
  expect(held.visible, JSON.stringify(held)).toBe(true);
  expect(held.centerDelta, JSON.stringify(held)).toBeLessThanOrEqual(held.height + 1);
  const read = await call(page, 'read', opened.id);
  expect(read.canonical).toBe(opened.canonical);
  expect(read.history.undo_entries).toBe(opened.history.undo_entries);
});

test('OSR-336 a body overflow shell still holds the caret in the window', async ({ page }) => {
  await page.evaluate(() => {
    document.documentElement.style.overflow = 'visible';
    document.body.style.overflow = 'auto';
    document.body.style.height = '100vh';
    document.body.style.margin = '0';
  });
  const opened = await mount(page, long, { locale: 'ru', typewriter: { enabled: true }, page: true });
  await page.locator(`#${opened.id}-editor p`).nth(24).click();
  await frames(page);
  await call(page, 'parkViewport', opened.id);
  await frames(page);
  await page.keyboard.press('ArrowDown');
  await frames(page);
  const held = await call(page, 'viewport', opened.id);
  expect(held.visible, JSON.stringify(held)).toBe(true);
  expect(held.centerDelta, JSON.stringify(held)).toBeLessThanOrEqual(held.height + 1);
  const read = await call(page, 'read', opened.id);
  expect(read.canonical).toBe(opened.canonical);
});

test('OSR-336 the caret stays visible at the start and end without an empty jump', async ({ page }) => {
  const opened = await mount(page, long, { locale: 'ru', typewriter: { enabled: true } });
  await call(page, 'placeCaret', opened.id, 0);
  const startHeight = await call(page, 'scrollTo', opened.id, 0);
  await call(page, 'focusEditor', opened.id);
  for (let step = 0; step < 3; step += 1) {
    await page.keyboard.press('ArrowUp');
    await frames(page);
  }
  const start = await call(page, 'read', opened.id);
  expect(start.line.visible, JSON.stringify(start.line)).toBe(true);
  expect(start.line.scrollTop).toBeLessThan(1);
  expect(start.line.scrollHeight).toBe(startHeight.scrollHeight);
  expect(start.canonical).toBe(opened.canonical);
  expect(start.history.undo_entries).toBe(opened.history.undo_entries);

  const count = await call(page, 'placeCaret', opened.id, 47);
  expect(count).toBe(48);
  const endHeight = await call(page, 'scrollTo', opened.id, 'end');
  await call(page, 'focusEditor', opened.id);
  for (let step = 0; step < 3; step += 1) {
    await page.keyboard.press('ArrowDown');
    await frames(page);
  }
  const end = await call(page, 'read', opened.id);
  expect(end.line.visible, JSON.stringify(end.line)).toBe(true);
  expect(Math.abs(end.line.scrollTop - end.line.max), JSON.stringify(end.line)).toBeLessThanOrEqual(1);
  expect(end.line.scrollTop).toBeLessThanOrEqual(end.line.max + 0.5);
  expect(end.line.scrollHeight).toBe(endHeight.scrollHeight);
  expect(end.canonical).toBe(opened.canonical);
  expect(end.history.undo_entries).toBe(opened.history.undo_entries);
});

test('OSR-336 a wheel or scrollbar scroll holds until the next input returns the caret line', async ({ page }) => {
  const opened = await mount(page, long, { locale: 'ru', typewriter: { enabled: true } });
  await page.locator(`#${opened.id}-editor p`).nth(20).click();
  await frames(page);
  await call(page, 'park', opened.id);
  await page.keyboard.press('ArrowDown');
  await frames(page);
  const held = await call(page, 'read', opened.id);
  expect(held.line.centerDelta).toBeLessThanOrEqual(held.line.height + 1);

  const editor = page.locator(`#${opened.id}-editor`);
  const box = await editor.boundingBox();
  expect(box).toBeTruthy();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 360);
  await frames(page);
  const wheeled = await call(page, 'read', opened.id);
  expect(Math.abs(wheeled.line.scrollTop - held.line.scrollTop), JSON.stringify({ held: held.line, wheeled: wheeled.line })).toBeGreaterThan(held.line.height);
  expect(wheeled.canonical).toBe(opened.canonical);

  await page.keyboard.type('b');
  await frames(page);
  const typed = await call(page, 'read', opened.id);
  expect(typed.canonical).toContain('b');
  expect(typed.line.visible, JSON.stringify(typed.line)).toBe(true);
  expect(typed.line.centerDelta, JSON.stringify(typed.line)).toBeLessThanOrEqual(typed.line.height + 1);
  expect(withinLine(typed.line, held.line), JSON.stringify({ held: held.line, typed: typed.line })).toBe(true);

  await call(page, 'scrollTo', opened.id, 0);
  await frames(page);
  const parked = await call(page, 'read', opened.id);
  expect(parked.line.scrollTop).toBeLessThan(1);
  await page.keyboard.press('ArrowDown');
  await frames(page);
  const returned = await call(page, 'read', opened.id);
  expect(returned.line.visible, JSON.stringify(returned.line)).toBe(true);
  expect(returned.line.centerDelta, JSON.stringify(returned.line)).toBeLessThanOrEqual(returned.line.height + 1);
  expect(returned.history.undo_entries).toBe(typed.history.undo_entries);
});

test('OSR-336 typewriter off keeps the same scroll as a host without the option', async ({ page }) => {
  const absent = await mount(page, long, { locale: 'ru', typewriter: null });
  const off = await mount(page, long, { locale: 'ru', typewriter: true });
  expect(off.present).toBe(true);
  expect(off.pressed).toBe('false');
  const lines = {};
  for (const id of [absent.id, off.id]) {
    await page.locator(`#${id}-editor p`).nth(20).click();
    await frames(page);
    await call(page, 'park', id);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await frames(page);
    lines[id] = (await call(page, 'read', id)).line;
  }
  const plain = { ...(await call(page, 'read', absent.id)), line: lines[absent.id] };
  const disabled = { ...(await call(page, 'read', off.id)), line: lines[off.id] };
  expect(plain.line.visible, JSON.stringify(plain.line)).toBe(true);
  expect(disabled.line.visible, JSON.stringify(disabled.line)).toBe(true);
  expect(Math.abs(plain.line.scrollTop - disabled.line.scrollTop), JSON.stringify({ plain: plain.line, disabled: disabled.line })).toBeLessThanOrEqual(4);
  expect(plain.canonical).toBe(disabled.canonical);
  expect(plain.history.undo_entries).toBe(disabled.history.undo_entries);
  expect(disabled.pressed).toBe('false');

  await call(page, 'focusEditor', absent.id);
  await frames(page);
  const focused = await call(page, 'read', absent.id);
  await page.keyboard.press('Control+Shift+T');
  await frames(page);
  const untouched = await call(page, 'read', absent.id);
  expect(untouched.present).toBe(false);
  expect(Math.abs(untouched.line.scrollTop - focused.line.scrollTop), JSON.stringify({ focused: focused.line, untouched: untouched.line })).toBeLessThanOrEqual(4);
  expect(untouched.canonical).toBe(plain.canonical);
});

test('OSR-336 the control is named in Russian and English, works in both themes, and axe stays clean', async ({ page }) => {
  const opened = await mount(page, long, { locale: 'ru', typewriter: { enabled: true } });
  const button = page.locator(`#${opened.id} [data-editor-ui-typewriter-toggle]`);
  await button.focus();
  await expect(button).toBeFocused();
  expect((await call(page, 'read', opened.id)).shortcuts).toBe('Control+Shift+T Meta+Shift+T');
  for (const name of ['light', 'dark']) {
    const painted = await call(page, 'theme', opened.id, name);
    expect(painted.ratio, `${name} ${painted.color} on ${painted.background}`).toBeGreaterThanOrEqual(4.5);
    expect(painted.label).toBe('Печатная машинка');
  }
  await call(page, 'setLocale', opened.id, 'en');
  const english = await call(page, 'read', opened.id);
  expect(english.label).toBe('Typewriter');
  expect(english.live).toBe('Typewriter on');
  await call(page, 'theme', opened.id, 'light');
  await frames(page);
  const light = await new AxeBuilder({ page }).include(`#${opened.id}`).withTags(selectedAxe.tags).analyze();
  expect(light.violations).toEqual([]);
  await call(page, 'theme', opened.id, 'dark');
  await frames(page);
  const dark = await new AxeBuilder({ page }).include(`#${opened.id}`).withTags(selectedAxe.tags).analyze();
  expect(dark.violations).toEqual([]);
});

test('OSR-336 typing, a composing chord, mouse selection, and the block menu still work', async ({ page }) => {
  const opened = await mount(page, long, { locale: 'en', typewriter: { enabled: true } });
  await page.locator(`#${opened.id}-editor p`).first().click();
  await frames(page);
  const composing = await call(page, 'composingChord', opened.id);
  expect(composing.prevented).toBe(false);
  expect(composing.after).toBe(composing.before);
  const composed = await call(page, 'compose', opened.id);
  expect(composed.startPrevented).toBe(false);
  expect(composed.endPrevented).toBe(false);
  expect(composed.afterPressed).toBe('true');
  expect(composed.canonical).toBe(composed.before);

  await call(page, 'focusEditor', opened.id);
  await page.keyboard.type('z');
  await frames(page);
  const typed = await call(page, 'read', opened.id);
  expect(typed.canonical).toContain('z');
  expect(Number(typed.history.undo_entries)).toBe(Number(opened.history.undo_entries) + 1);
  expect(typed.pressed).toBe('true');

  const paragraph = page.locator(`#${opened.id}-editor p`).first();
  const box = await paragraph.boundingBox();
  expect(box).toBeTruthy();
  await page.mouse.move(box.x + 12, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + Math.min(box.width - 12, 160), box.y + box.height / 2);
  await page.mouse.up();
  await frames(page);
  const selected = await call(page, 'read', opened.id);
  expect(selected.line.collapsed).toBe(false);
  expect(selected.canonical).toBe(typed.canonical);
  expect(selected.history.undo_entries).toBe(typed.history.undo_entries);
  expect(selected.pressed).toBe('true');

  await page.locator(`#${opened.id} [data-editor-ui-control=move]`).click();
  await frames(page);
  await expect(page.locator(`#${opened.id} [role=menu]`)).toBeVisible();
  expect((await call(page, 'menu', opened.id)).open).toBe(true);
  expect((await call(page, 'read', opened.id)).canonical).toBe(typed.canonical);
});
