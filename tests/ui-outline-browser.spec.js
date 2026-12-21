// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { selectedAxe } from '../scripts/accessibility/oracles.mjs';

const prose = (content) => ({ schema: 'klenwriter.document', schema_version: 1, profile: 'prose', content });
const text = (value) => ({ type: 'text', text: value });
const paragraph = (value) => ({ type: 'paragraph', content: value ? [text(value)] : [] });
const heading = (level, value) => ({
  type: 'heading', attrs: { level }, content: value ? [text(value)] : [],
});
const chapter = prose([
  heading(1, 'Глава'),
  heading(2, 'Раздел'),
  paragraph('Текст'),
]);
const filler = 'Абзац с несколькими словами, чтобы строка заняла место. ';
const long = prose([
  heading(1, 'Начало'),
  ...Array.from({ length: 36 }, (_, index) => paragraph(`${filler}${index}.`)),
  heading(2, 'Конец главы'),
]);

const records = new WeakMap();
const call = (page, method, ...args) => page.evaluate(({ method, args }) => window.outlineHost[method](...args), { method, args });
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
    const profile = (slash) => ({
      toolbar: [], insertions: [], blockActions: [],
      moves: () => [{
        id: 'up', direction: 'up', label: { ru: 'Выше', en: 'Up' },
        command: { id: 'org.example/not-a-move', payload_json: '{}' },
      }],
      ...(slash ? {
        slash: {
          textBlockTypes: ['org.klenwriter.kwdj/paragraph', 'org.klenwriter.kwdj/heading'],
          choices: [{
            id: 'paragraph',
            label: { ru: 'Абзац', en: 'Paragraph' },
            keywords: { ru: ['абзац'], en: ['paragraph'] },
            command: () => kwdj.kwdjCommand({ kind: 'dismiss_slash' }),
          }],
        },
      } : {}),
    });
    const outlineOf = (wrapper) => {
      const root = wrapper.querySelector('[data-editor-ui-outline]');
      const button = wrapper.querySelector('[data-editor-ui-outline-toggle]');
      const panel = wrapper.querySelector('[data-editor-ui-outline-panel]');
      const empty = wrapper.querySelector('[data-editor-ui-outline-empty]');
      const live = wrapper.querySelector('[data-editor-ui-outline-state]');
      const items = [...wrapper.querySelectorAll('[data-editor-ui-outline-item]')].map((item) => {
        const style = getComputedStyle(item);
        return {
          level: item.dataset.level ?? '',
          text: item.querySelector('.kw-ui-outline-text')?.textContent ?? '',
          levelText: item.querySelector('.kw-ui-outline-level')?.textContent ?? '',
          hiddenLevel: item.querySelector('.kw-ui-outline-level')?.getAttribute('aria-hidden') ?? '',
          current: item.getAttribute('aria-current'),
          indent: style.paddingInlineStart,
          node: item.dataset.node ?? '',
          empty: item.dataset.empty ?? '',
        };
      });
      return {
        present: !!root,
        expanded: button?.getAttribute('aria-expanded') ?? null,
        label: button?.textContent ?? '',
        state: root?.dataset.state ?? null,
        count: root?.dataset.count ?? null,
        current: root?.dataset.current ?? null,
        name: panel?.getAttribute('aria-label') ?? '',
        emptyHidden: empty?.hidden ?? null,
        emptyText: empty?.textContent ?? '',
        live: live?.textContent ?? '',
        liveRole: live?.getAttribute('role') ?? null,
        shortcuts: button?.getAttribute('aria-keyshortcuts') ?? null,
        controls: button?.getAttribute('aria-controls') ?? null,
        panelId: panel?.id ?? null,
        items,
      };
    };
    window.outlineHost = {
      async mount(config = {}) {
        const id = `outline-${++serial}`;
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
        element.style.width = config.width ? `${config.width}px` : '720px';
        element.style.height = config.grow ? 'auto' : config.height ? `${config.height}px` : '220px';
        element.style.overflowY = 'auto';
        element.setAttribute('aria-label', config.locale === 'en' ? 'Document' : 'Документ');
        wrapper.append(toolbar, element, gutter, entry);
        if (config.outerScroll) {
          const outer = document.createElement('div');
          outer.style.height = '260px';
          outer.style.overflowY = 'auto';
          element.before(outer);
          outer.append(element);
        }
        document.querySelector('#ui-mounts').append(wrapper);
        const options = {
          abi: 'editor-sdk/2', build_id: loaded.sdk.manifest.build_id, profile: packet.kwdjProfile,
          admission: 'validate', access: 'editable', registry_json: packet.kwdjRegistryJson,
          profile_options_json: JSON.stringify({ identities: { media: [], references: [] }, limits: null }),
        };
        const editor = dom.mountEditor({
          element,
          renderers: renderMod.kwdjBasicRenderers,
          ...(config.layoutPolicy ? { layoutPolicy: config.layoutPolicy } : {}),
          editor: { input: new TextEncoder().encode(JSON.stringify(config.source)), options, loader: async () => loaded.sdk },
        });
        const opened = await editor.ready;
        if (opened.status !== 'ready') throw Error(`mount ${JSON.stringify(opened)}`);
        const record = { id, wrapper, element, editor, ui: null, locale: config.locale ?? 'ru' };
        const created = ui.createEditorUi({
          editor, editorElement: element, slots: { toolbar, gutter, entry }, locale: record.locale, profile: () => profile(config.slash),
          ...(config.find ? { find: true } : {}),
          ...(config.focusMode ? { focusMode: true } : {}),
          ...(config.typewriter ? { typewriter: true } : {}),
          ...(config.outline ? { outline: true } : {}),
        });
        if (!created || created.status) throw Error(`ui ${JSON.stringify(created)}`);
        const uiReady = await created.ready;
        if (uiReady.status !== 'ready') throw Error(`ui ready ${JSON.stringify(uiReady)}`);
        record.ui = created;
        mounts.set(id, record);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        element.scrollTop = 0;
        const state = stateOf(editor);
        return {
          id,
          canonical: await canonicalOf(editor),
          history: state.history,
          revision: state.stamp.revision,
          historyEpoch: state.stamp.history_epoch,
          outline: outlineOf(wrapper),
        };
      },
      async read(id) {
        const record = mounts.get(id);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const state = stateOf(record.editor);
        return {
          outline: outlineOf(record.wrapper),
          canonical: await canonicalOf(record.editor),
          history: state.history,
          revision: state.stamp.revision,
          historyEpoch: state.stamp.history_epoch,
          selection: state.selection,
          active: document.activeElement === record.element || record.element.contains(document.activeElement),
        };
      },
      async place(id, word, at = 'end') {
        const record = mounts.get(id);
        const current = stateOf(record.editor);
        const read = (node) => {
          const response = record.editor.read({ kind: 'node', stamp: current.stamp, node });
          if (response.status !== 'ok' || response.value.kind !== 'node') throw Error('node');
          return response.value.node;
        };
        let found = null;
        const walk = (node) => {
          const view = read(node);
          if (typeof view.text === 'string' && view.text.includes(word)) found = view;
          for (const child of view.children) walk(child);
        };
        walk(current.root);
        if (!found) throw Error(`missing ${word}`);
        const offset = at === 'start' ? 0 : found.text.length;
        const point = { kind: 'text', node: found.id, offset, affinity: 'after' };
        const selected = await settle(record.editor.submit({
          kind: 'set_selection', stamp: record.editor.capture(),
          selection: { anchor: point, focus: point },
        }));
        if (selected.status !== 'ok') throw Error(`selection ${JSON.stringify(selected)}`);
        record.element.focus();
      },
      focusEditor(id) {
        const record = mounts.get(id);
        record.element.focus();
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
      async replace(id, source) {
        const record = mounts.get(id);
        const result = await record.editor.replace(new TextEncoder().encode(JSON.stringify(source)));
        const response = result.status === 'queued' ? await result.completion : result.status === 'completed' ? result.response : result;
        if (response.status !== 'ok') throw Error(`replace ${JSON.stringify(response)}`);
      },
      setLocale(id, locale) {
        const record = mounts.get(id);
        record.locale = locale;
        record.ui.setLocale(locale);
      },
      scrollTop(id) {
        const record = mounts.get(id);
        record.element.scrollTop = 0;
        return record.element.scrollTop;
      },
      headingView(id, word) {
        const editor = mounts.get(id).element;
        const heading = [...editor.querySelectorAll('h1,h2,h3,h4,h5,h6')].find((node) => node.textContent.includes(word));
        if (!heading) return null;
        const rect = heading.getBoundingClientRect();
        const box = editor.getBoundingClientRect();
        const selection = getSelection();
        const focusNode = selection?.focusNode ?? null;
        const host = focusNode && (focusNode.nodeType === Node.ELEMENT_NODE ? focusNode : focusNode.parentElement);
        const skipped = getComputedStyle(heading).contentVisibility;
        return {
          height: rect.height,
          outside: rect.height > 0 && rect.top >= box.bottom - 1,
          visible: rect.height > 0 && rect.bottom > box.top + 1 && rect.top < box.bottom - 1,
          inside: !!host && (heading === host || heading.contains(host)),
          collapsed: !!selection?.isCollapsed,
          offset: selection?.focusOffset ?? null,
          scrollTop: editor.scrollTop,
          contentVisibility: skipped,
        };
      },
      chord(id) {
        const record = mounts.get(id);
        const event = new KeyboardEvent('keydown', {
          key: 'щ', code: 'KeyO', bubbles: true, cancelable: true, ctrlKey: true, shiftKey: true,
        });
        record.element.dispatchEvent(event);
        return event.defaultPrevented;
      },
      overlap(id) {
        const record = mounts.get(id);
        const outline = record.wrapper.querySelector('[data-editor-ui-outline]').getBoundingClientRect();
        const hits = (rect) => {
          const dx = Math.min(outline.right, rect.right) - Math.max(outline.left, rect.left);
          const dy = Math.min(outline.bottom, rect.bottom) - Math.max(outline.top, rect.top);
          return dx > 0.5 && dy > 0.5;
        };
        const editor = record.element.getBoundingClientRect();
        const gutter = record.wrapper.querySelector('.kw-ui-gutter').getBoundingClientRect();
        const menu = record.wrapper.querySelector('.kw-ui-gutter .kw-ui-popup');
        const menuBox = menu && !menu.hidden ? menu.getBoundingClientRect() : null;
        const button = record.wrapper.querySelector('[data-editor-ui-outline-toggle]');
        const buttonBox = button.getBoundingClientRect();
        const probeX = buttonBox.left + buttonBox.width / 2;
        const probeY = buttonBox.top + buttonBox.height / 2;
        const hit = document.elementFromPoint(probeX, probeY);
        return {
          position: getComputedStyle(record.wrapper.querySelector('[data-editor-ui-outline]')).position,
          panelPosition: getComputedStyle(record.wrapper.querySelector('[data-editor-ui-outline-panel]')).position,
          editorHit: hits(editor),
          gutterHit: hits(gutter),
          menuHit: menuBox ? hits(menuBox) : false,
          menuOpen: !!menuBox && menuBox.height > 0,
          closeVisible: buttonBox.width > 0 && buttonBox.height > 0 && !button.hidden,
          closeHit: !!hit && (hit === button || button.contains(hit)),
          wrapperWidth: record.wrapper.getBoundingClientRect().width,
          findOpen: record.wrapper.querySelector('[data-editor-ui-find]')?.dataset.open ?? null,
        };
      },
      theme(id, name) {
        const record = mounts.get(id);
        const dark = name === 'dark';
        const paper = dark ? 'rgb(40, 39, 42)' : 'rgb(255, 249, 236)';
        const ink = dark ? 'rgb(247, 241, 232)' : 'rgb(52, 44, 35)';
        record.wrapper.style.backgroundColor = paper;
        record.wrapper.style.color = ink;
        for (const node of record.wrapper.querySelectorAll('.kw-ui-entry, .kw-ui-outline, .kw-ui-gutter, .kw-ui-toolbar')) {
          node.style.backgroundColor = paper;
          node.style.color = ink;
        }
        const parse = (color) => {
          const hex = String(color).trim().match(/^#([0-9a-f]{6})$/i);
          if (hex) return [0, 2, 4].map((index) => parseInt(hex[1].slice(index, index + 2), 16));
          return color.match(/\d+/g).slice(0, 3).map(Number);
        };
        const linear = (channel) => {
          const value = channel / 255;
          return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        };
        const lum = (rgb) => 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
        const contrast = (left, right) => {
          const a = lum(parse(left));
          const b = lum(parse(right));
          return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        };
        const button = record.wrapper.querySelector('[data-editor-ui-outline-toggle]');
        const item = record.wrapper.querySelector('[data-editor-ui-outline-item]');
        const empty = record.wrapper.querySelector('[data-editor-ui-outline-empty]');
        const sample = (node) => {
          if (!node) return null;
          const style = getComputedStyle(node);
          const background = style.backgroundColor === 'rgba(0, 0, 0, 0)' ? paper : style.backgroundColor;
          return contrast(style.color, background);
        };
        return { button: sample(button), item: sample(item), empty: empty && !empty.hidden ? sample(empty) : null };
      },
      findCount(id) {
        return mounts.get(id).wrapper.querySelector('[data-editor-ui-find-count]')?.textContent ?? '';
      },
      slashOpen(id) {
        const menu = mounts.get(id).wrapper.querySelector('.kw-ui-slash');
        return !!menu && !menu.hidden && menu.getBoundingClientRect().height > 0;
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
    const host = window.outlineHost;
    if (!host) return [];
    return Promise.all([...document.querySelectorAll('[id^=outline-]')].map((node) => host.destroy(node.id)));
  });
  for (const resources of native) {
    if (resources?.native) expect(resources.native.snapshot_handles).toBe(0);
  }
  expect(errors).toEqual([]);
});

const mount = (page, source, config = {}) => call(page, 'mount', { source, ...config });
const texts = (outline) => outline.items.map((item) => item.text);
const levels = (outline) => outline.items.map((item) => item.level);

test('OSR-337 the author opens and closes the outline from the button and the keyboard without changing the document', async ({ page }) => {
  const absent = await mount(page, chapter, { locale: 'ru' });
  expect(absent.outline.present).toBe(false);
  expect(await call(page, 'chord', absent.id)).toBe(false);

  const opened = await mount(page, chapter, { locale: 'ru', outline: true });
  expect(opened.outline.present).toBe(true);
  expect(opened.outline.expanded).toBe('false');
  expect(opened.outline.label).toBe('Оглавление');
  expect(opened.outline.state).toBe('closed');
  expect(opened.outline.shortcuts).toContain('Control+Shift+O');
  expect(opened.canonical).toBe(absent.canonical);

  const button = page.locator(`#${opened.id} [data-editor-ui-outline-toggle]`);
  await button.click();
  await frames(page);
  const listed = await call(page, 'read', opened.id);
  expect(listed.outline.expanded).toBe('true');
  expect(listed.outline.label).toBe('Закрыть оглавление');
  expect(listed.outline.name).toBe('Оглавление главы');
  expect(listed.outline.controls).toBe(listed.outline.panelId);
  expect(listed.outline.live).toBe('Оглавление открыто');
  expect(listed.outline.liveRole).toBe('status');
  expect(texts(listed.outline)).toEqual(['Глава', 'Раздел']);
  expect(levels(listed.outline)).toEqual(['1', '2']);
  expect(listed.outline.items[0].levelText).toBe('Уровень 1');
  expect(listed.outline.items[1].levelText).toBe('Уровень 2');
  expect(listed.outline.items[0].hiddenLevel).toBe('');
  expect(parseFloat(listed.outline.items[1].indent)).toBeGreaterThan(parseFloat(listed.outline.items[0].indent));
  expect(listed.canonical).toBe(opened.canonical);
  expect(listed.history).toEqual(opened.history);
  expect(listed.revision).toBe(opened.revision);
  expect(listed.historyEpoch).toBe(opened.historyEpoch);

  await button.click();
  await frames(page);
  const closed = await call(page, 'read', opened.id);
  expect(closed.outline.expanded).toBe('false');
  expect(closed.outline.state).toBe('closed');
  expect(closed.outline.live).toBe('Оглавление закрыто');
  expect(closed.canonical).toBe(opened.canonical);

  await call(page, 'focusEditor', opened.id);
  await page.keyboard.press('Control+Shift+O');
  await frames(page);
  const keyed = await call(page, 'read', opened.id);
  expect(keyed.outline.expanded).toBe('true');
  expect(texts(keyed.outline)).toEqual(['Глава', 'Раздел']);
  await page.keyboard.press('Escape');
  await frames(page);
  const escaped = await call(page, 'read', opened.id);
  expect(escaped.outline.expanded).toBe('false');
  expect(escaped.active).toBe(true);
  expect(escaped.canonical).toBe(opened.canonical);
  expect(escaped.history).toEqual(opened.history);
  expect(await call(page, 'chord', opened.id)).toBe(true);
  await frames(page);
  expect((await call(page, 'read', opened.id)).outline.expanded).toBe('true');
});

test('OSR-337 the outline follows edits, level changes, deletion, undo, and document replace, and the current section follows the caret', async ({ page }) => {
  const opened = await mount(page, chapter, { locale: 'ru', outline: true });
  await page.locator(`#${opened.id} [data-editor-ui-outline-toggle]`).click();
  await call(page, 'place', opened.id, 'Глава', 'start');
  await frames(page);
  const atChapter = await call(page, 'read', opened.id);
  expect(atChapter.outline.items.find((item) => item.current === 'location')?.text).toBe('Глава');

  await call(page, 'place', opened.id, 'Текст', 'start');
  await frames(page);
  const inText = await call(page, 'read', opened.id);
  expect(inText.outline.items.find((item) => item.current === 'location')?.text).toBe('Раздел');
  expect(inText.outline.items.filter((item) => item.current === 'location')).toHaveLength(1);

  await call(page, 'place', opened.id, 'Раздел', 'end');
  await call(page, 'command', opened.id, { kind: 'insert_text', text: '!' });
  await frames(page);
  const edited = await call(page, 'read', opened.id);
  expect(texts(edited.outline)).toEqual(['Глава', 'Раздел!']);
  expect(edited.canonical).not.toBe(opened.canonical);

  await call(page, 'history', opened.id, 'undo');
  await frames(page);
  const undone = await call(page, 'read', opened.id);
  expect(texts(undone.outline)).toEqual(['Глава', 'Раздел']);
  expect(undone.canonical).toBe(opened.canonical);

  await call(page, 'place', opened.id, 'Раздел', 'start');
  await call(page, 'command', opened.id, { kind: 'transform_block', target: { kind: 'heading', level: 3 } });
  await frames(page);
  const leveled = await call(page, 'read', opened.id);
  expect(leveled.outline.items.map((item) => item.level)).toEqual(['1', '3']);
  expect(leveled.outline.items[1].levelText).toBe('Уровень 3');

  await call(page, 'place', opened.id, 'Текст', 'start');
  await call(page, 'command', opened.id, { kind: 'transform_block', target: { kind: 'heading', level: 2 } });
  await frames(page);
  const added = await call(page, 'read', opened.id);
  expect(texts(added.outline)).toEqual(['Глава', 'Раздел', 'Текст']);

  const removedId = added.outline.items[2].node;
  await call(page, 'place', opened.id, 'Текст', 'start');
  await call(page, 'command', opened.id, { kind: 'remove', node: removedId });
  await frames(page);
  const removed = await call(page, 'read', opened.id);
  expect(texts(removed.outline)).toEqual(['Глава', 'Раздел']);

  await call(page, 'history', opened.id, 'undo');
  await frames(page);
  expect(texts((await call(page, 'read', opened.id)).outline)).toEqual(['Глава', 'Раздел', 'Текст']);

  await call(page, 'replace', opened.id, prose([paragraph('один')]));
  await frames(page);
  const replaced = await call(page, 'read', opened.id);
  expect(replaced.outline.items).toEqual([]);
  expect(replaced.outline.state).toBe('empty');
  expect(replaced.outline.emptyHidden).toBe(false);
  expect(replaced.outline.emptyText).toBe('В документе нет заголовков');
  expect(replaced.canonical).not.toBe(opened.canonical);
});

test('OSR-337 an empty heading stays in the outline and can be opened', async ({ page }) => {
  const opened = await mount(page, prose([heading(1, ''), paragraph('Дальше')]), { locale: 'ru', outline: true });
  await page.locator(`#${opened.id} [data-editor-ui-outline-toggle]`).click();
  await frames(page);
  const listed = await call(page, 'read', opened.id);
  expect(listed.outline.items).toHaveLength(1);
  expect(listed.outline.items[0].empty).toBe('true');
  expect(listed.outline.items[0].text).toBe('Пустой заголовок');
  expect(listed.outline.items[0].levelText).toBe('Уровень 1');
  await page.locator(`#${opened.id} [data-editor-ui-outline-item]`).click();
  await frames(page);
  const jumped = await call(page, 'read', opened.id);
  expect(jumped.outline.items[0].current).toBe('location');
  expect(jumped.canonical).toBe(opened.canonical);
  expect(jumped.history).toEqual(opened.history);
  expect(jumped.revision).toBe(opened.revision);
  expect(jumped.historyEpoch).toBe(opened.historyEpoch);
  const view = await call(page, 'headingView', opened.id, '');
  expect(view?.inside).toBe(true);
});

test('OSR-337 click jumps to a heading outside the rendered part of a long document and places the caret', async ({ page }) => {
  const opened = await mount(page, long, { locale: 'ru', outline: true, layoutPolicy: 'auto-blocks', height: 180 });
  await call(page, 'scrollTop', opened.id);
  await page.locator(`#${opened.id} [data-editor-ui-outline-toggle]`).click();
  await frames(page);
  const before = await call(page, 'headingView', opened.id, 'Конец главы');
  expect(before.outside).toBe(true);
  expect(before.visible).toBe(false);
  await page.locator(`#${opened.id} [data-editor-ui-outline-item]`).filter({ hasText: 'Конец главы' }).click();
  await expect.poll(() => call(page, 'headingView', opened.id, 'Конец главы')).toMatchObject({
    visible: true, inside: true, collapsed: true, offset: 0,
  });
  const after = await call(page, 'read', opened.id);
  expect(after.outline.items.find((item) => item.text === 'Конец главы')?.current).toBe('location');
  expect(after.canonical).toBe(opened.canonical);
  expect(after.history).toEqual(opened.history);
  expect(after.revision).toBe(opened.revision);
  expect(after.historyEpoch).toBe(opened.historyEpoch);
});

test('OSR-337 keyboard End and Enter jumps to a heading outside the rendered part of a long document', async ({ page }) => {
  const opened = await mount(page, long, { locale: 'ru', outline: true, layoutPolicy: 'auto-blocks', height: 180 });
  await call(page, 'scrollTop', opened.id);
  await call(page, 'focusEditor', opened.id);
  await page.keyboard.press('Control+Shift+O');
  await frames(page);
  const before = await call(page, 'headingView', opened.id, 'Конец главы');
  expect(before.outside).toBe(true);
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect.poll(() => call(page, 'headingView', opened.id, 'Конец главы')).toMatchObject({
    visible: true, inside: true, collapsed: true, offset: 0,
  });
  const after = await call(page, 'read', opened.id);
  expect(after.canonical).toBe(opened.canonical);
  expect(after.history).toEqual(opened.history);
  expect(after.historyEpoch).toBe(opened.historyEpoch);
});

test('OSR-337 an auto-height editor reveals the heading through the page and nested scrollers', async ({ page }) => {
  for (const outerScroll of [false, true]) {
    const opened = await mount(page, long, { outline: true, grow: true, outerScroll });
    const editor = page.locator(`#${opened.id}-editor`);
    const target = editor.locator(outerScroll ? 'h2' : 'h1');
    const label = outerScroll ? 'Конец главы' : 'Начало';
    const items = page.locator(`#${opened.id} [data-editor-ui-outline-item]`);
    await page.locator(`#${opened.id} [data-editor-ui-outline-toggle]`).click();
    await expect(target).not.toBeInViewport();
    await items.filter({ hasText: label }).click();
    await frames(page);
    await expect(target).toBeInViewport({ ratio: 0.95 });
    expect(await call(page, 'headingView', opened.id, label)).toMatchObject({ inside: true, collapsed: true, offset: 0 });
    const after = await call(page, 'read', opened.id);
    expect(after.canonical).toBe(opened.canonical);
    expect(after.history).toEqual(opened.history);
    await call(page, 'destroy', opened.id);
  }
});

test('OSR-337 opening after replacing an unedited chapter lists only the new headings', async ({ page }) => {
  const opened = await mount(page, chapter, { outline: true });
  const toggle = page.locator(`#${opened.id} [data-editor-ui-outline-toggle]`);
  await toggle.click();
  expect(texts((await call(page, 'read', opened.id)).outline)).toEqual(['Глава', 'Раздел']);
  await toggle.click();
  await call(page, 'replace', opened.id, prose([heading(1, 'Другая глава'), heading(3, 'Часть'), paragraph('Новый текст')]));
  await toggle.click();
  const next = await call(page, 'read', opened.id);
  expect(texts(next.outline)).toEqual(['Другая глава', 'Часть']);
  expect(levels(next.outline)).toEqual(['1', '3']);
});

test('OSR-337 the outline is named in Russian and English, readable in both themes, and axe-clean', async ({ page }) => {
  const opened = await mount(page, prose([heading(1, 'Глава'), heading(2, '')]), { locale: 'ru', outline: true });
  await page.locator(`#${opened.id} [data-editor-ui-outline-toggle]`).focus();
  await page.keyboard.press('Enter');
  await frames(page);
  const russian = await call(page, 'read', opened.id);
  expect(russian.outline.name).toBe('Оглавление главы');
  expect(russian.outline.items[1].text).toBe('Пустой заголовок');
  await page.locator(`#${opened.id} [data-editor-ui-outline-item]`).first().focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator(`#${opened.id} [data-editor-ui-outline-item]`).nth(1)).toBeFocused();
  for (const name of ['light', 'dark']) {
    const theme = await call(page, 'theme', opened.id, name);
    expect(theme.button, name).toBeGreaterThanOrEqual(4.5);
    expect(theme.item, name).toBeGreaterThanOrEqual(4.5);
  }
  await call(page, 'setLocale', opened.id, 'en');
  await frames(page);
  const english = await call(page, 'read', opened.id);
  expect(english.outline.label).toBe('Close outline');
  expect(english.outline.name).toBe('Chapter outline');
  expect(english.outline.items[0].levelText).toBe('Level 1');
  expect(english.outline.items[1].text).toBe('Empty heading');
  const plain = await mount(page, prose([paragraph('Только текст')]), { locale: 'en', outline: true });
  await page.locator(`#${plain.id} [data-editor-ui-outline-toggle]`).click();
  await frames(page);
  expect((await call(page, 'read', plain.id)).outline.emptyText).toBe('This document has no headings');
  const axe = await new AxeBuilder({ page }).include(`#${opened.id}`).withTags(selectedAxe.tags).analyze();
  expect(axe.violations).toEqual([]);
});

test('OSR-337 the outline does not cover the text at 390px and leaves find, slash, and the block panel working', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const opened = await mount(page, chapter, { locale: 'ru', outline: true, find: true, slash: true, width: 350 });
  await page.locator(`#${opened.id} [data-editor-ui-outline-toggle]`).click();
  await frames(page);
  await page.bringToFront();
  await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true);
  const paragraph = page.locator(`#${opened.id}-editor`).getByText('Текст', { exact: true });
  await paragraph.click();
  // On macOS End scrolls the viewport. Command+Right moves the caret to the line end.
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End');
  await page.keyboard.type(' /');
  await expect(page.locator(`#${opened.id}-editor p`)).toHaveText('Текст /');
  await frames(page);
  expect(await call(page, 'slashOpen', opened.id)).toBe(true);
  await page.keyboard.press('Escape');
  await frames(page);
  await page.locator(`#${opened.id} [data-editor-ui-find-open]`).click();
  await page.locator(`#${opened.id} [data-editor-ui-find-input]`).fill('Текст');
  await frames(page);
  expect(await call(page, 'findCount', opened.id)).toBe('1 из 1');
  await page.locator(`#${opened.id} .kw-ui-gutter [data-editor-ui-control=move]`).click();
  await page.locator(`#${opened.id} [data-editor-ui-outline-toggle]`).scrollIntoViewIfNeeded();
  await frames(page);
  const boxes = await call(page, 'overlap', opened.id);
  expect(boxes.position).not.toBe('fixed');
  expect(boxes.position).not.toBe('absolute');
  expect(boxes.panelPosition).not.toBe('fixed');
  expect(boxes.panelPosition).not.toBe('absolute');
  expect(boxes.wrapperWidth).toBeLessThanOrEqual(390.5);
  expect(boxes.editorHit).toBe(false);
  expect(boxes.gutterHit).toBe(false);
  expect(boxes.menuOpen).toBe(true);
  expect(boxes.menuHit).toBe(false);
  expect(boxes.closeVisible).toBe(true);
  expect(boxes.closeHit).toBe(true);
  expect(boxes.findOpen).toBe('true');
});

test('OSR-337 Tab and Shift+Tab traverse find, focus, typewriter and outline controls', async ({ page }) => {
  const opened = await mount(page, chapter, { find: true, focusMode: true, typewriter: true, outline: true });
  const root = page.locator(`#${opened.id}`);
  const buttons = ['find-open', 'focus-toggle', 'typewriter-toggle', 'outline-toggle']
    .map(name => root.locator(`[data-editor-ui-${name}]`));
  const add = root.locator('[data-editor-ui-control=add]');
  await add.focus();
  for (const button of buttons) {
    await page.keyboard.press('Tab');
    await expect(button).toBeFocused();
  }
  await page.keyboard.press('Enter');
  const items = root.locator('[data-editor-ui-outline-item]');
  await expect(items).toHaveCount(2);
  for (const button of [items.first(), items.last()]) {
    await page.keyboard.press('Tab');
    await expect(button).toBeFocused();
  }
  for (const button of [items.first(), ...buttons.reverse(), add]) {
    await page.keyboard.press('Shift+Tab');
    await expect(button).toBeFocused();
  }
});
