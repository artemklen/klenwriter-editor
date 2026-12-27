// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { selectedAxe } from '../scripts/accessibility/oracles.mjs';

const prose = (content) => ({ schema: 'klenwriter.document', schema_version: 1, profile: 'prose', content });
const text = (value, marks) => ({ type: 'text', text: value, ...(marks ? { marks } : {}) });
const paragraph = (content) => ({
  type: 'paragraph',
  content: typeof content === 'string' ? [text(content)] : content,
});
const documents = {
  plain: prose([paragraph('Клён стоит у дома. Второй клён дальше.')]),
  marked: prose([paragraph([text('Кл'), text('ён', [{ type: 'strong' }])])]),
  broken: prose([paragraph([text('кл'), { type: 'hard_break' }, text('ён')])]),
  cats: prose([paragraph('кот кот')]),
  long: prose([
    ...Array.from({ length: 24 }, (_, index) => paragraph(`Абзац ${index + 1}. Обычный текст главы без искомого слова.`)),
    paragraph('В самом конце главы стоит уникальноеслово.'),
  ]),
};

const records = new WeakMap();
const call = (page, method, ...args) => page.evaluate(({ method, args }) => window.findHost[method](...args), { method, args });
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
    const findOf = (wrapper) => {
      const root = wrapper.querySelector('[data-editor-ui-find]');
      if (!root) return null;
      const bar = root.querySelector('[data-editor-ui-find-bar]');
      const input = root.querySelector('[data-editor-ui-find-input]');
      const count = root.querySelector('[data-editor-ui-find-count]');
      const caseButton = root.querySelector('[data-editor-ui-find-case]');
      const style = getComputedStyle(root);
      return {
        open: root.dataset.open === 'true',
        state: root.dataset.state ?? null,
        count: root.dataset.count ?? null,
        index: root.dataset.index ?? null,
        caseState: root.dataset.case ?? null,
        countText: count?.textContent ?? '',
        live: count?.getAttribute('aria-live') ?? null,
        describedBy: input?.getAttribute('aria-describedby') ?? null,
        countId: count?.id ?? null,
        inputName: input?.labels?.[0]?.textContent ?? input?.getAttribute('aria-label'),
        input: input?.value ?? '',
        openLabel: root.querySelector('[data-editor-ui-find-open]')?.textContent ?? '',
        closeLabel: root.querySelector('[data-editor-ui-find-close]')?.textContent ?? '',
        previousLabel: root.querySelector('[data-editor-ui-find-previous]')?.textContent ?? '',
        nextLabel: root.querySelector('[data-editor-ui-find-next]')?.textContent ?? '',
        caseLabel: caseButton?.textContent ?? '',
        pressed: caseButton?.getAttribute('aria-pressed') ?? null,
        replaceLabel: root.querySelector('[data-editor-ui-find-replace]')?.labels?.[0]?.textContent ?? '',
        replacePlaceholder: root.querySelector('[data-editor-ui-find-replace]')?.placeholder ?? '',
        replaceOneLabel: root.querySelector('[data-editor-ui-find-replace-one]')?.textContent ?? '',
        replaceAllLabel: root.querySelector('[data-editor-ui-find-replace-all]')?.textContent ?? '',
        replaceDisabled: root.querySelector('[data-editor-ui-find-replace-one]')?.disabled ?? null,
        replaceAllDisabled: root.querySelector('[data-editor-ui-find-replace-all]')?.disabled ?? null,
        replaceInputDisabled: root.querySelector('[data-editor-ui-find-replace]')?.disabled ?? null,
        resultText: root.querySelector('[data-editor-ui-find-result]')?.textContent ?? '',
        resultLive: root.querySelector('[data-editor-ui-find-result]')?.getAttribute('aria-live') ?? null,
        barHidden: bar ? bar.hidden : null,
        position: style.position,
        color: style.color,
        background: style.backgroundColor,
      };
    };
    const profile = () => ({
      toolbar: [], insertions: [], blockActions: [],
      moves: () => [{
        id: 'up', direction: 'up', label: { ru: 'Выше', en: 'Up' },
        command: { id: 'org.example/not-a-move', payload_json: '{}' },
      }],
    });
    window.findHost = {
      async mount(config = {}) {
        const id = `find-${++serial}`;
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
        if (config.scroll) {
          element.style.height = config.height ?? '160px';
          element.style.overflow = 'auto';
        }
        wrapper.append(toolbar, element, gutter, entry);
        let find = true;
        if (config.chapterShell) {
          const header = document.createElement('header');
          const title = document.createElement('div');
          title.textContent = 'Название книги для проверки';
          title.style.cssText = 'font:20px/24px monospace;width:40ch';
          header.style.cssText = 'position:fixed;inset:0 0 auto;background:white;z-index:3';
          header.append(title, entry);
          wrapper.prepend(header);
          if (config.scroll) element.style.height = '640px';
          find = {
            viewport: () => {
              record.onViewport?.(record.ui);
              return { top: header.getBoundingClientRect().bottom, bottom: window.innerHeight - 36 };
            },
            preservePositionOnOpen: true,
            closeOnInput: true,
          };
        }
        if (config.width) {
          document.body.style.margin = '0';
          wrapper.style.boxSizing = 'border-box';
          wrapper.style.width = `${config.width}px`;
          wrapper.style.maxWidth = `${config.width}px`;
          wrapper.style.margin = '0';
          wrapper.style.padding = '8px';
        }
        document.querySelector('#ui-mounts').append(wrapper);
        const renderers = config.captionRegistry
          ? renderMod.createKwdjRenderers({ profileVersion: '1.1.0' })
          : renderMod.kwdjBasicRenderers;
        const options = {
          abi: 'editor-sdk/2', build_id: loaded.sdk.manifest.build_id, profile: config.captionRegistry ? renderers.definition.binding.profile : packet.kwdjProfile,
          admission: 'validate', access: config.access ?? 'editable', registry_json: config.captionRegistry ?? packet.kwdjRegistryJson,
          profile_options_json: JSON.stringify({ identities: { media: [], references: config.references ?? [] }, limits: null }),
        };
        const editor = dom.mountEditor({
          element,
          renderers,
          editor: { input: new TextEncoder().encode(JSON.stringify(config.source)), options, loader: async () => loaded.sdk },
        });
        const opened = await editor.ready;
        if (opened.status !== 'ready') throw Error(`mount ${JSON.stringify(opened)}`);
        const record = { id, wrapper, element, editor, ui: null, locale: config.locale ?? 'ru' };
        if (config.find !== false) {
          // A separate rendering lets the fixture vary the displayed text
          // without corrupting the DOM adapter's own mutation protocol.
          const editorElement = config.projection ? element.cloneNode(true) : element;
          if (config.projection) {
            editorElement.id = id + '-projection';
            wrapper.append(editorElement);
          }
          const created = ui.createEditorUi({
            editor, editorElement, slots: { toolbar, gutter, entry }, locale: record.locale,
            profile: config.drag ? () => ({ ...profile(), drag: {
              move: ({source}, target) => kwdj.kwdjCommand({
                kind:'move', node:source.id, parent:target.parent, before_index:target.before_index,
              }),
            } }) : profile,
            find,
          });
          if (!created || created.status) throw Error(`ui ${JSON.stringify(created)}`);
          const uiReady = await created.ready;
          if (uiReady.status !== 'ready') throw Error(`ui ready ${JSON.stringify(uiReady)}`);
          record.ui = created;
        }
        mounts.set(id, record);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return { id, selection: stateOf(editor).selection, canonical: await canonicalOf(editor), history: { ...stateOf(editor).history } };
      },
      async read(id) {
        const record = mounts.get(id);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const state = stateOf(record.editor);
        return {
          revision: state.stamp.revision,
          find: findOf(record.wrapper),
          canonical: await canonicalOf(record.editor),
          history: state.history,
          selection: state.selection,
          activeId: document.activeElement?.id ?? null,
          activeTag: document.activeElement?.tagName ?? null,
          insideFind: !!record.wrapper.querySelector('[data-editor-ui-find]')?.contains(document.activeElement),
        };
      },
      rewriteNextReplacement(id, text) {
        const { editor } = mounts.get(id);
        const submit = editor.submit.bind(editor);
        editor.submit = request => {
          if (request.kind !== 'command') return submit(request);
          editor.submit = submit;
          const payload = JSON.parse(request.command.payload_json);
          payload.edits[0].text = text;
          return submit({ ...request, command: { ...request.command, payload_json: JSON.stringify(payload) } });
        };
      },
      deferNextCommand(id) {
        const { editor } = mounts.get(id);
        const submit = editor.submit.bind(editor);
        editor.submit = request => {
          if (request.kind !== 'command') return submit(request);
          editor.submit = submit;
          // A queued submission can outlive the browser's disabled-control blur.
          const completion = new Promise(resolve => requestAnimationFrame(() =>
            requestAnimationFrame(() => resolve(settle(submit(request))))));
          return { status: 'queued', completion };
        };
      },
      async focusEditor(id) {
        const record = mounts.get(id);
        record.element.focus();
        return document.activeElement === record.element;
      },
      firstText(id) {
        const record = mounts.get(id);
        const current = stateOf(record.editor);
        const read = (node) => {
          const response = record.editor.read({ kind: 'node', stamp: current.stamp, node });
          if (response.status !== 'ok' || response.value.kind !== 'node') throw Error('node');
          return response.value.node;
        };
        const walk = (node) => {
          const view = read(node);
          if (typeof view.text === 'string' && view.text.length) return view;
          for (const child of view.children) {
            const found = walk(child);
            if (found) return found;
          }
          return null;
        };
        const leaf = walk(current.root);
        if (!leaf) throw Error('no text');
        return { id: leaf.id, length: leaf.text.length };
      },
      async placeCaret(id) {
        const record = mounts.get(id);
        const leaf = window.findHost.firstText(id);
        const point = { kind: 'text', node: leaf.id, offset: leaf.length, affinity: 'after' };
        const selected = await settle(record.editor.submit({
          kind: 'set_selection', stamp: record.editor.capture(),
          selection: { anchor: point, focus: point },
        }));
        if (selected.status !== 'ok') throw Error(`selection ${JSON.stringify(selected)}`);
        record.element.focus();
      },
      chord(id, key) {
        const record = mounts.get(id);
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ctrlKey: true });
        record.element.dispatchEvent(event);
        return event.defaultPrevented;
      },
      outsideChord() {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = 'Вне';
        document.body.append(button);
        button.focus();
        const event = new KeyboardEvent('keydown', { key: 'f', bubbles: true, cancelable: true, ctrlKey: true });
        button.dispatchEvent(event);
        button.remove();
        return event.defaultPrevented;
      },
      async command(id, intent, hint = { kind: 'isolated' }) {
        const record = mounts.get(id);
        const response = await settle(record.editor.submit({
          kind: 'command', stamp: record.editor.capture(), command: kwdj.kwdjCommand(intent), history_hint: hint,
        }));
        if (response.status !== 'ok') throw Error(`command ${JSON.stringify(response)}`);
      },
      setMode(id, mode) {
        const record = mounts.get(id);
        const result = record.editor.setInteractionMode(mode);
        if (result.status !== 'updated') throw Error(`mode ${JSON.stringify(result)}`);
        return result.mode;
      },
      async selectRange(id, from, to) {
        const record = mounts.get(id);
        const leaf = window.findHost.firstText(id);
        const point = (offset) => ({ kind: 'text', node: leaf.id, offset, affinity: 'after' });
        const selected = await settle(record.editor.submit({
          kind: 'set_selection', stamp: record.editor.capture(),
          selection: { anchor: point(from), focus: point(to) },
        }));
        if (selected.status !== 'ok') throw Error(`selection ${JSON.stringify(selected)}`);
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
      highlight(id) {
        const record = mounts.get(id);
        const root = record.wrapper.querySelector('[data-editor-ui-find]');
        const texts = (name) => {
          const set = CSS.highlights?.get(name);
          if (!set || typeof set[Symbol.iterator] !== 'function') return [];
          const out = [];
          for (const range of set) out.push(range.toString());
          return out;
        };
        return {
          current: texts(root?.dataset.highlightCurrent),
          others: texts(root?.dataset.highlightMatch),
          overlays: [...document.querySelectorAll('[data-editor-ui-find-mark]')].map((node) => node.dataset.editorUiFindMark),
          matchColor: root?.style.getPropertyValue('--kw-find-match') ?? '',
          currentColor: root?.style.getPropertyValue('--kw-find-current') ?? '',
          matchInk: root?.style.getPropertyValue('--kw-find-match-ink') ?? '',
          currentInk: root?.style.getPropertyValue('--kw-find-current-ink') ?? '',
        };
      },
      wordRect(id, word) {
        const editor = mounts.get(id).element;
        const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode();
        while (node) {
          const at = node.data.indexOf(word);
          if (at >= 0) {
            const range = document.createRange();
            range.setStart(node, at);
            range.setEnd(node, at + word.length);
            const rect = range.getBoundingClientRect();
            const box = editor.getBoundingClientRect();
            return {
              height: rect.height,
              inside: rect.height > 0 && rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1,
              below: rect.top > box.bottom + 1,
              scrollTop: editor.scrollTop,
            };
          }
          node = walker.nextNode();
        }
        return null;
      },
      overlap(id) {
        const record = mounts.get(id);
        const find = record.wrapper.querySelector('[data-editor-ui-find]').getBoundingClientRect();
        const hits = (rect) => {
          const dx = Math.min(find.right, rect.right) - Math.max(find.left, rect.left);
          const dy = Math.min(find.bottom, rect.bottom) - Math.max(find.top, rect.top);
          return dx > 0.5 && dy > 0.5;
        };
        const editor = record.element.getBoundingClientRect();
        const gutter = record.wrapper.querySelector('.kw-ui-gutter').getBoundingClientRect();
        const menu = record.wrapper.querySelector('.kw-ui-gutter .kw-ui-popup');
        const menuBox = menu && !menu.hidden ? menu.getBoundingClientRect() : null;
        const word = window.findHost.wordRect(id, 'Клён');
        return {
          position: getComputedStyle(record.wrapper.querySelector('[data-editor-ui-find]')).position,
          gutterHit: hits(gutter),
          editorHit: hits(editor),
          menuHit: menuBox ? hits(menuBox) : false,
          menuOpen: !!menuBox && menuBox.height > 0,
          wordInside: word?.inside ?? false,
          wrapperWidth: record.wrapper.getBoundingClientRect().width,
        };
      },
      theme(id, name) {
        const record = mounts.get(id);
        const dark = name === 'dark';
        const paper = dark ? 'rgb(40, 39, 42)' : 'rgb(255, 249, 236)';
        const ink = dark ? 'rgb(247, 241, 232)' : 'rgb(52, 44, 35)';
        record.wrapper.style.backgroundColor = paper;
        record.wrapper.style.color = ink;
        for (const node of record.wrapper.querySelectorAll('.kw-ui-entry, .kw-ui-find, .kw-ui-gutter, .kw-ui-toolbar')) {
          node.style.backgroundColor = paper;
          node.style.color = ink;
        }
        const root = record.wrapper.querySelector('[data-editor-ui-find]');
        const input = record.wrapper.querySelector('[data-editor-ui-find-input]');
        const style = getComputedStyle(input);
        const rootStyle = getComputedStyle(root);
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
        const inputBackground = style.backgroundColor === 'rgba(0, 0, 0, 0)' ? rootStyle.backgroundColor : style.backgroundColor;
        const replaceInput = root.querySelector('[data-editor-ui-find-replace]');
        const replaceStyle = replaceInput ? getComputedStyle(replaceInput) : style;
        const replaceBackground = replaceStyle.backgroundColor === 'rgba(0, 0, 0, 0)' ? rootStyle.backgroundColor : replaceStyle.backgroundColor;
        return {
          input: contrast(style.color, inputBackground),
          replace: contrast(replaceStyle.color, replaceBackground),
          match: contrast(root.style.getPropertyValue('--kw-find-match-ink'), root.style.getPropertyValue('--kw-find-match')),
          current: contrast(root.style.getPropertyValue('--kw-find-current-ink'), root.style.getPropertyValue('--kw-find-current')),
        };
      },
      async document(id) {
        const { editor } = mounts.get(id);
        return JSON.parse(await canonicalOf(editor));
      },
      refresh(id) { mounts.get(id).ui.refresh(); },
      selectionResources(id) { return mounts.get(id).editor.resources().selection; },
      reserveBookmarks(id) {
        const record = mounts.get(id);
        record.reserved = Array.from({length:64}, () => {
          const capture = record.editor.selection.captureBookmark();
          if (capture.status !== 'captured') throw Error('bookmark reservation failed');
          return capture.bookmark;
        });
      },
      releaseBookmarks(id) {
        const record = mounts.get(id);
        return record.reserved.splice(0).filter(bookmark =>
          record.editor.selection.releaseBookmark(bookmark)).length;
      },
      onViewport(id, callback) { mounts.get(id).onViewport = callback; },
      resources(id) { return mounts.get(id).ui.resources(); },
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
    const host = window.findHost;
    if (!host) return [];
    return Promise.all([...document.querySelectorAll('[id^=find-]')].map((node) => host.destroy(node.id)));
  });
  for (const resources of native) {
    if (resources) expect(resources.snapshot_handles).toBe(0);
  }
  expect(errors).toEqual([]);
});

async function mount(page, source, config = {}) {
  return call(page, 'mount', { source, ...config });
}

test('OSR-333 open and close from the keyboard and the button return focus to the same caret', async ({ page }) => {
  const opened = await mount(page, documents.plain, { locale: 'ru' });
  const open = page.locator(`#${opened.id} [data-editor-ui-find-open]`);
  const input = page.locator(`#${opened.id} [data-editor-ui-find-input]`);
  await expect(open).toBeVisible();
  await expect(page.locator(`#${opened.id} [data-editor-ui-find-bar]`)).toBeHidden();
  await call(page, 'placeCaret', opened.id);
  const before = await call(page, 'read', opened.id);
  await open.focus();
  await page.keyboard.press('Enter');
  await expect(input).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator(`#${opened.id}-editor`)).toBeFocused();
  const closed = await call(page, 'read', opened.id);
  expect(closed.find.open).toBe(false);
  expect(closed.selection).toEqual(before.selection);
  expect(closed.canonical).toBe(before.canonical);
  expect(closed.history.undo_entries).toBe(before.history.undo_entries);
  await page.keyboard.press('Control+f');
  await expect(input).toBeFocused();
  await page.locator(`#${opened.id} [data-editor-ui-find-close]`).click();
  await expect(page.locator(`#${opened.id}-editor`)).toBeFocused();
  const again = await call(page, 'read', opened.id);
  expect(again.selection).toEqual(before.selection);
  expect(again.canonical).toBe(before.canonical);
  expect(again.history.undo_entries).toBe(before.history.undo_entries);
});

async function physicalSelection(editor) {
  return editor.evaluate(element => {
    const selection = document.getSelection();
    const point = (node, offset) => ({
      paragraph: [...element.children].findIndex(block => block.contains(node)),
      offset, text: node?.nodeValue,
    });
    return {
      anchor: point(selection.anchorNode, selection.anchorOffset),
      focus: point(selection.focusNode, selection.focusOffset),
      text: selection.toString(),
    };
  });
}

for (const chapterShell of [false, true]) {
  for (const [shortcut, escape, query, anchor, focus] of [
    [true, true, '', 5, 5],
    [false, false, 'two', 5, 5],
    [true, false, 't', 1, 4],
    [false, true, '', 4, 1],
  ]) {
    test(`OSR-412 restores ${anchor}→${focus} after ${shortcut ? 'shortcut' : 'button'} and ${escape ? 'Escape' : 'close'} (chapter shell: ${chapterShell})`, async ({page}) => {
      const source = prose(['one','two','three'].map(paragraph));
      const {id} = await mount(page, source, {chapterShell});
      const editor = page.locator('#'+id+'-editor');
      const shell = page.locator('#'+id);
      if (chapterShell) await shell.evaluate(element => { element.style.paddingTop = '150px'; });
      const input = shell.locator('[data-editor-ui-find-input]');
      await editor.click();
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End');
      if (anchor !== focus) {
        await editor.evaluate((element, [anchor, focus]) => {
          const node = document.createTreeWalker(element.lastElementChild, NodeFilter.SHOW_TEXT).nextNode();
          document.getSelection().setBaseAndExtent(node, anchor, node, focus);
        }, [anchor, focus]);
      }
      const before = await call(page, 'read', id);
      const physical = await physicalSelection(editor);
      expect(physical).toMatchObject({
        anchor:{paragraph:2,text:'three',offset:anchor},
        focus:{paragraph:2,text:'three',offset:focus},
      });
      expect(before.selection).toMatchObject({
        anchor:{kind:'text',offset:anchor},focus:{kind:'text',offset:focus},
      });
      const idle = await call(page, 'selectionResources', id);
      if (shortcut) await page.keyboard.press('Control+f');
      else await shell.locator('[data-editor-ui-find-open]').click();
      await expect(input).toBeFocused();
      if (query) {
        await input.fill(query);
        await input.press('Enter');
        await frames(page);
        const find = (await call(page,'read',id)).find;
        expect(find.count).toBe(query === 't' ? '2' : '1');
        expect(find.index).toBe(query === 't' ? '2' : '1');
      }
      if (escape) await input.press('Escape');
      else await shell.locator('[data-editor-ui-find-close]').click();
      // Let delayed native selectionchange reach the model before checking it.
      const closed = await call(page,'read',id);
      await expect(editor).toBeFocused();
      expect(closed.find.open).toBe(false);
      expect(closed.selection).toEqual(before.selection);
      expect(await physicalSelection(editor)).toEqual(physical);
      expect(closed.canonical).toBe(before.canonical);
      expect(closed.history).toEqual(before.history);
      expect(await call(page,'selectionResources',id)).toEqual(idle);
      await page.keyboard.press('z');
      const edited = await call(page,'read',id);
      expect(leaves(edited.canonical).map(row => row.text)).toEqual(['one','two',anchor === focus ? 'threez' : 'tze']);
      expect(edited.history.undo_entries).toBe('1');
      await page.keyboard.press('ControlOrMeta+z');
      const restored = await call(page,'read',id);
      expect(restored.canonical).toBe(before.canonical);
      expect(restored.selection).toEqual(before.selection);
      expect(await physicalSelection(editor)).toEqual(physical);
    });
  }
}

test('OSR-412 immediate Control+End, find, Escape and typing keep the last paragraph', async ({page}) => {
  const original = prose(['one','two','three'].map(paragraph));
  const {id} = await mount(page, original);
  await page.locator('#'+id+'-editor').click();
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End');
  await page.keyboard.press('Control+f');
  await page.keyboard.press('Escape');
  await page.keyboard.press('z');
  expect(await call(page,'document',id)).toEqual(prose(['one','two','threez'].map(paragraph)));
  await page.keyboard.press('ControlOrMeta+z');
  expect(await call(page,'document',id)).toEqual(original);
});

test('OSR-412 a full host bookmark pool cannot reset the writing position', async ({page}) => {
  const {id} = await mount(page, prose(['one','two','three'].map(paragraph)));
  const editor = page.locator('#'+id+'-editor');
  const open = page.locator('#'+id+' [data-editor-ui-find-open]');
  const input = page.locator('#'+id+' [data-editor-ui-find-input]');
  await editor.locator('p').last().click();
  await page.keyboard.press('End');
  const before = await call(page,'read',id);
  expect(before.selection.focus.offset).toBe(5);
  await page.keyboard.press('Control+f');
  await call(page,'reserveBookmarks',id);
  await input.press('Escape');
  const closed = await call(page,'read',id);
  expect(closed.selection).toEqual(before.selection);
  expect(closed.find.open).toBe(false);
  await expect(open).toBeFocused();
  expect(closed.canonical).toBe(before.canonical);
  expect(closed.history).toEqual(before.history);
  expect(await call(page,'releaseBookmarks',id)).toBe(64);
  await page.keyboard.press('Enter');
  await expect(input).toBeFocused();
  await input.press('Escape');
  await frames(page);
  await expect(editor).toBeFocused();
  await page.keyboard.press('z');
  expect(await call(page,'document',id)).toEqual(prose(['one','two','threez'].map(paragraph)));
});

test('OSR-412 a replacement chapter owns the caret when the default search stays open', async ({page}) => {
  const {id} = await mount(page, prose([paragraph('old chapter')]));
  const editor = page.locator('#'+id+'-editor');
  const input = page.locator('#'+id+' [data-editor-ui-find-input]');
  await editor.click();
  await page.keyboard.press('End');
  await frames(page);
  await page.keyboard.press('Control+f');
  await input.fill('chapter');
  const replacement = prose([paragraph('new chapter')]);
  await call(page,'replace',id,replacement);
  await call(page,'selectRange',id,3,3);
  const current = await call(page,'read',id);
  expect(current.find.open).toBe(true);
  await input.press('Escape');
  await frames(page);
  expect((await call(page,'read',id)).selection).toEqual(current.selection);
  await page.keyboard.press('z');
  expect(await call(page,'document',id)).toEqual(prose([paragraph('newz chapter')]));
  await page.keyboard.press('ControlOrMeta+z');
  expect(await call(page,'document',id)).toEqual(replacement);
});

test('OSR-412 closeOnInput follows the new editing point and a chapter change clears the old search', async ({page}) => {
  const source = prose(['one','two','three'].map(paragraph));
  const {id} = await mount(page, source, {chapterShell:true});
  const shell = page.locator('#'+id);
  await shell.evaluate(node => { node.style.paddingTop = '160px'; });
  const editor = page.locator('#'+id+'-editor');
  const input = shell.locator('[data-editor-ui-find-input]');
  await editor.locator('p').last().click();
  await page.keyboard.press('End');
  await frames(page);
  await page.keyboard.press('Control+f');
  await input.fill('three');
  await editor.locator('p').nth(1).click();
  await page.keyboard.press('End');
  const next = await call(page,'read',id);
  expect(next.find.open).toBe(true);
  expect((await physicalSelection(editor)).focus).toMatchObject({paragraph:1,offset:3});
  await page.keyboard.press('z');
  await frames(page);
  await expect(input).toBeHidden();
  await expect(editor).toBeFocused();
  expect(await call(page,'document',id)).toEqual(prose(['one','twoz','three'].map(paragraph)));
  await page.keyboard.press('ControlOrMeta+z');
  const undone = await call(page,'read',id);
  expect(undone.canonical).toBe(next.canonical);
  expect(undone.selection).toEqual(next.selection);
  await page.keyboard.press('Control+f');
  await expect(input).toHaveValue('three');
  await call(page,'replace',id,prose([paragraph('new')]));
  await frames(page);
  await expect(input).toBeHidden();
  expect((await call(page,'read',id)).find.input).toBe('');
  expect((await call(page,'selectionResources',id)).bookmarks).toBe(0);
  await editor.click();
  await page.keyboard.press('End');
  await page.keyboard.press('z');
  expect(await call(page,'document',id)).toEqual(prose([paragraph('newz')]));
});

test('OSR-412 Escape reveals the writing position after navigation in a large chapter', async ({page}) => {
  const lines = Array.from({length:100}, (_, i) => paragraph((i === 90 ? 'needle' : 'start')+' word'.repeat(99)));
  const {id} = await mount(page, prose(lines), {chapterShell:true,scroll:true});
  const editor = page.locator('#'+id+'-editor');
  const input = page.locator('#'+id+' [data-editor-ui-find-input]');
  await editor.focus();
  await editor.evaluate(element => {
    const node = document.createTreeWalker(element.children[4], NodeFilter.SHOW_TEXT).nextNode();
    document.getSelection().collapse(node, 4);
  });
  const before = await call(page,'read',id);
  expect((await physicalSelection(editor)).focus).toMatchObject({paragraph:4,offset:4});
  await page.keyboard.press('Control+f');
  await input.fill('needle');
  await frames(page);
  expect(await editor.evaluate(el => el.scrollTop)).toBeGreaterThan(1000);
  await input.press('Escape');
  const closed = await call(page,'read',id);
  expect(closed.selection).toEqual(before.selection);
  expect((await physicalSelection(editor)).focus).toMatchObject({paragraph:4,offset:4});
  const visible = await editor.evaluate(el => {
    const rect = document.getSelection().getRangeAt(0).getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const top = el.closest('section').querySelector('header').getBoundingClientRect().bottom;
    return rect.height > 0 && rect.top >= Math.max(top,box.top)-1
      && rect.bottom <= Math.min(window.innerHeight-36,box.bottom)+1;
  });
  expect(visible).toBe(true);
  await page.keyboard.press('z');
  expect((await call(page,'document',id)).content[4]).toEqual(paragraph('starzt'+' word'.repeat(99)));
  await page.keyboard.press('ControlOrMeta+z');
  const restored = await call(page,'read',id);
  expect(restored.canonical).toBe(before.canonical);
  expect(restored.selection).toEqual(before.selection);
});

test('OSR-333 the author sees the match count and a clear nothing-found message', async ({ page }) => {
  const opened = await mount(page, documents.plain, { locale: 'ru' });
  const input = page.locator(`#${opened.id} [data-editor-ui-find-input]`);
  await page.locator(`#${opened.id} [data-editor-ui-find-open]`).click();
  await input.fill('клён');
  await frames(page);
  const found = await call(page, 'read', opened.id);
  expect(found.find.state).toBe('matches');
  expect(found.find.count).toBe('2');
  expect(found.find.index).toBe('1');
  expect(found.find.countText).toBe('1 из 2');
  await input.fill('нет такого слова');
  await frames(page);
  const missing = await call(page, 'read', opened.id);
  expect(missing.find.state).toBe('none');
  expect(missing.find.countText).toBe('Ничего не найдено');
  expect(missing.find.countText.trim().length).toBeGreaterThan(0);
  await call(page, 'setLocale', opened.id, 'en');
  const english = await call(page, 'read', opened.id);
  expect(english.find.countText).toBe('Nothing found');
  expect(english.find.inputName).toBe('Find in chapter');
});

test('OSR-333 next and previous wrap and the current match is distinct', async ({ page }) => {
  const opened = await mount(page, documents.plain, { locale: 'en' });
  const input = page.locator(`#${opened.id} [data-editor-ui-find-input]`);
  await page.locator(`#${opened.id} [data-editor-ui-find-open]`).click();
  await input.fill('клён');
  await frames(page);
  await expect(page.locator(`#${opened.id} [data-editor-ui-find-count]`)).toHaveText('1 of 2');
  await page.keyboard.press('Enter');
  await frames(page);
  await expect(page.locator(`#${opened.id} [data-editor-ui-find-count]`)).toHaveText('2 of 2');
  await page.keyboard.press('Enter');
  await frames(page);
  await expect(page.locator(`#${opened.id} [data-editor-ui-find-count]`)).toHaveText('1 of 2');
  const previous = page.locator(`#${opened.id} [data-editor-ui-find-previous]`);
  await previous.click();
  await frames(page);
  await expect(previous).toBeFocused();
  await expect(page.locator(`#${opened.id} [data-editor-ui-find-count]`)).toHaveText('2 of 2');
  await page.keyboard.press('Shift+F3');
  await frames(page);
  await expect(page.locator(`#${opened.id} [data-editor-ui-find-count]`)).toHaveText('1 of 2');
  const paint = await call(page, 'highlight', opened.id);
  const current = paint.current[0] ?? null;
  const overlayCurrent = paint.overlays.filter((kind) => kind === 'current').length;
  expect(current === 'Клён' || overlayCurrent === 1).toBe(true);
  expect(paint.matchColor).not.toBe(paint.currentColor);
  const word = await call(page, 'wordRect', opened.id, 'Клён');
  expect(word.inside).toBe(true);
  const after = await call(page, 'read', opened.id);
  expect(after.canonical).toBe(opened.canonical);
  expect(after.history.undo_entries).toBe(opened.history.undo_entries);
  expect(after.history.redo_entries).toBe(opened.history.redo_entries);
});

test('OSR-333 find buttons retain keyboard navigation and Escape in the active bar', async ({ page }) => {
  const opened = await mount(page, prose([paragraph('кот кот кот')]), { locale: 'ru' });
  const root = page.locator(`#${opened.id}`);
  const count = root.locator('[data-editor-ui-find-count]');
  await root.locator('[data-editor-ui-find-open]').click();
  await root.locator('[data-editor-ui-find-input]').fill('кот');
  const next = root.locator('[data-editor-ui-find-next]');
  await next.click();
  await expect(next).toBeFocused();
  await expect(count).toHaveText('2 из 3');
  await page.keyboard.press('F3');
  await expect(count).toHaveText('3 из 3');
  await page.keyboard.press('Shift+F3');
  await expect(count).toHaveText('2 из 3');
  const toggle = root.locator('[data-editor-ui-find-case]');
  await toggle.click();
  await expect(toggle).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(root.locator('[data-editor-ui-find-bar]')).toBeHidden();
  await expect(page.locator(`#${opened.id}-editor`)).toBeFocused();
});

test('OSR-333 long document scrolls an offscreen match into view', async ({ page }) => {
  const opened = await mount(page, documents.long, { locale: 'ru', scroll: true });
  const before = await call(page, 'wordRect', opened.id, 'уникальноеслово');
  expect(before.below).toBe(true);
  expect(before.inside).toBe(false);
  await page.locator(`#${opened.id} [data-editor-ui-find-open]`).click();
  await page.locator(`#${opened.id} [data-editor-ui-find-input]`).fill('уникальноеслово');
  await frames(page);
  const after = await call(page, 'wordRect', opened.id, 'уникальноеслово');
  expect(after.inside).toBe(true);
  expect(after.scrollTop).toBeGreaterThan(before.scrollTop);
  const status = await call(page, 'read', opened.id);
  expect(status.find.countText).toBe('1 из 1');
  expect(status.canonical).toBe(opened.canonical);
});

test('OSR-333 find crosses bold and a hard break, and shows the case switch', async ({ page }) => {
  const marked = await mount(page, documents.marked, { locale: 'ru' });
  await page.locator(`#${marked.id} [data-editor-ui-find-open]`).click();
  await page.locator(`#${marked.id} [data-editor-ui-find-input]`).fill('клён');
  await frames(page);
  const across = await call(page, 'read', marked.id);
  expect(across.find.count).toBe('1');
  expect(across.find.caseState).toBe('ignore');
  expect(across.find.caseLabel).toBe('Регистр: не учитывать');
  expect(across.find.pressed).toBe('false');
  const paint = await call(page, 'highlight', marked.id);
  const current = paint.current[0] ?? '';
  expect(current === 'Клён' || paint.overlays.includes('current')).toBe(true);

  const broken = await mount(page, documents.broken, { locale: 'ru' });
  await page.locator(`#${broken.id} [data-editor-ui-find-open]`).click();
  await page.locator(`#${broken.id} [data-editor-ui-find-input]`).fill('клён');
  await frames(page);
  const split = await call(page, 'read', broken.id);
  expect(split.find.count).toBe('1');
  expect(split.find.countText).toBe('1 из 1');
  await page.locator(`#${broken.id} [data-editor-ui-find-input]`).fill('кл ён');
  await frames(page);
  expect((await call(page, 'read', broken.id)).find.countText).toBe('Ничего не найдено');
  await page.locator(`#${broken.id} [data-editor-ui-find-input]`).fill('кл');
  await frames(page);
  expect((await call(page, 'read', broken.id)).find.count).toBe('1');

  await page.locator(`#${marked.id} [data-editor-ui-find-case]`).click();
  await frames(page);
  const sensitive = await call(page, 'read', marked.id);
  expect(sensitive.find.caseState).toBe('match');
  expect(sensitive.find.pressed).toBe('true');
  expect(sensitive.find.caseLabel).toBe('Регистр: учитывать');
  expect(sensitive.find.state).toBe('none');
  expect(sensitive.canonical).toBe(marked.canonical);
});

test('OSR-333 counts follow an edit, undo, and document replace', async ({ page }) => {
  const opened = await mount(page, documents.cats, { locale: 'ru' });
  await page.locator(`#${opened.id} [data-editor-ui-find-open]`).click();
  await page.locator(`#${opened.id} [data-editor-ui-find-input]`).fill('кот');
  await frames(page);
  expect((await call(page, 'read', opened.id)).find.count).toBe('2');
  await call(page, 'placeCaret', opened.id);
  await call(page, 'command', opened.id, { kind: 'insert_text', text: ' кот' });
  await frames(page);
  const edited = await call(page, 'read', opened.id);
  expect(edited.find.count).toBe('3');
  expect(Number(edited.history.undo_entries)).toBeGreaterThan(Number(opened.history.undo_entries));
  await call(page, 'history', opened.id, 'undo');
  await frames(page);
  const undone = await call(page, 'read', opened.id);
  expect(undone.find.count).toBe('2');
  expect(undone.canonical).toBe(opened.canonical);
  await call(page, 'replace', opened.id, prose([paragraph('пёс')]));
  await frames(page);
  const replaced = await call(page, 'read', opened.id);
  expect(replaced.find.state).toBe('none');
  expect(replaced.find.countText).toBe('Ничего не найдено');
  expect(replaced.canonical).not.toBe(opened.canonical);
});

test('OSR-333 find is keyboard reachable in Russian and English, readable in both themes, and axe-clean', async ({ page }) => {
  const opened = await mount(page, documents.plain, { locale: 'ru' });
  const input = page.locator(`#${opened.id} [data-editor-ui-find-input]`);
  await page.locator(`#${opened.id} [data-editor-ui-find-open]`).focus();
  await page.keyboard.press('Enter');
  await input.fill('клён');
  await frames(page);
  const russian = await call(page, 'read', opened.id);
  expect(russian.find.inputName).toBe('Поиск по главе');
  expect(russian.find.describedBy).toBe(russian.find.countId);
  expect(russian.find.live).toBe('polite');
  expect(russian.find.openLabel).toBe('Найти');
  expect(russian.find.closeLabel).toBe('Закрыть поиск');
  expect(russian.find.previousLabel).toBe('Предыдущее');
  expect(russian.find.nextLabel).toBe('Следующее');
  await page.locator(`#${opened.id} [data-editor-ui-find-next]`).focus();
  await expect(page.locator(`#${opened.id} [data-editor-ui-find-next]`)).toBeFocused();
  await page.keyboard.press('Enter');
  await frames(page);
  expect((await call(page, 'read', opened.id)).find.index).toBe('2');
  for (const name of ['light', 'dark']) {
    const theme = await call(page, 'theme', opened.id, name);
    expect(theme.input, name).toBeGreaterThanOrEqual(4.5);
    expect(theme.match, name).toBeGreaterThanOrEqual(4.5);
    expect(theme.current, name).toBeGreaterThanOrEqual(4.5);
  }
  await call(page, 'setLocale', opened.id, 'en');
  const english = await call(page, 'read', opened.id);
  expect(english.find.inputName).toBe('Find in chapter');
  expect(english.find.countText).toBe('2 of 2');
  expect(english.find.caseLabel).toBe('Case: ignore');
  const axe = await new AxeBuilder({ page }).include(`#${opened.id}`).withTags(selectedAxe.tags).analyze();
  expect(axe.violations).toEqual([]);
});

test('OSR-333 find does not cover the match or the block panel at 390px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const opened = await mount(page, documents.plain, { locale: 'ru', width: 390 });
  await call(page, 'placeCaret', opened.id);
  await page.locator(`#${opened.id} [data-editor-ui-find-open]`).click();
  await page.locator(`#${opened.id} [data-editor-ui-find-input]`).fill('клён');
  await frames(page);
  await page.locator(`#${opened.id} .kw-ui-gutter [data-editor-ui-control=move]`).click();
  await frames(page);
  const boxes = await call(page, 'overlap', opened.id);
  expect(boxes.position).toBe('static');
  expect(boxes.wrapperWidth).toBeLessThanOrEqual(390.5);
  expect(boxes.gutterHit).toBe(false);
  expect(boxes.editorHit).toBe(false);
  expect(boxes.menuOpen).toBe(true);
  expect(boxes.menuHit).toBe(false);
  expect(boxes.wordInside).toBe(true);
});

function leaves(canonical) {
  const doc = JSON.parse(canonical);
  const out = [];
  const walk = (node) => {
    if (typeof node.text === 'string') {
      out.push({
        text: node.text,
        marks: (node.marks ?? []).map((mark) => ({
          type: mark.type,
          href: mark.attrs?.href ?? null,
          entity: mark.attrs?.reference_entity_id ?? null,
        })),
      });
    }
    for (const child of node.content ?? []) walk(child);
  };
  for (const child of doc.content ?? []) walk(child);
  return out;
}

test('OSR-334 replace the current match and leave the others', async ({ page }) => {
  const opened = await mount(page, prose([paragraph('кот кот кот')]), { locale: 'ru' });
  await page.locator(`#${opened.id} [data-editor-ui-find-open]`).click();
  await page.locator(`#${opened.id} [data-editor-ui-find-input]`).fill('кот');
  await page.locator(`#${opened.id} [data-editor-ui-find-replace]`).fill('пёс');
  await page.locator(`#${opened.id} [data-editor-ui-find-replace]`).press('Enter');
  await frames(page);
  const replaced = await call(page, 'read', opened.id);
  expect(leaves(replaced.canonical).map((leaf) => leaf.text).join('')).toBe('пёс кот кот');
  expect(replaced.find.count).toBe('2');
  expect(replaced.find.index).toBe('1');
  expect(replaced.find.resultText).toBe('Заменено 1');
  await expect(page.locator('#' + opened.id + ' [data-editor-ui-find-replace]')).toBeFocused();
  expect(Number(replaced.history.undo_entries)).toBe(Number(opened.history.undo_entries) + 1);
  await page.locator(`#${opened.id} [data-editor-ui-find-replace]`).press('Control+z');
  await frames(page);
  const undone = await call(page, 'read', opened.id);
  expect(undone.canonical).toBe(opened.canonical);
  await page.locator(`#${opened.id} [data-editor-ui-find-replace]`).press('Control+Shift+z');
  await frames(page);
  const redone = await call(page, 'read', opened.id);
  expect(leaves(redone.canonical).map((leaf) => leaf.text).join('')).toBe('пёс кот кот');
});

test('OSR-334 replace all matches in one undo and redo', async ({ page }) => {
  const source = prose([paragraph('кот один'), paragraph('кот два кот три')]);
  const opened = await mount(page, source, { locale: 'ru' });
  await page.locator(`#${opened.id} [data-editor-ui-find-open]`).click();
  await page.locator(`#${opened.id} [data-editor-ui-find-input]`).fill('кот');
  await page.locator(`#${opened.id} [data-editor-ui-find-replace]`).fill('пёс');
  await page.locator(`#${opened.id} [data-editor-ui-find-replace-all]`).click();
  await frames(page);
  const replaced = await call(page, 'read', opened.id);
  expect(leaves(replaced.canonical).map((leaf) => leaf.text)).toEqual(['пёс один', 'пёс два пёс три']);
  expect(replaced.find.state).toBe('none');
  expect(replaced.find.resultText).toBe('Заменено 3');
  expect(Number(replaced.history.undo_entries)).toBe(Number(opened.history.undo_entries) + 1);
  await call(page, 'history', opened.id, 'undo');
  await frames(page);
  const undone = await call(page, 'read', opened.id);
  expect(undone.canonical).toBe(opened.canonical);
  await call(page, 'history', opened.id, 'redo');
  await frames(page);
  const redone = await call(page, 'read', opened.id);
  expect(redone.canonical).toBe(replaced.canonical);
  const reopened = await mount(page, JSON.parse(replaced.canonical), { locale: 'ru' });
  const again = await call(page, 'read', reopened.id);
  expect(again.canonical).toBe(replaced.canonical);
});

test('OSR-334 replace keeps bold and link marks the way typing does', async ({ page }) => {
  const bold = prose([paragraph([text('жирный', [{ type: 'strong' }])])]);
  const opened = await mount(page, bold, { locale: 'ru' });
  await page.locator(`#${opened.id} [data-editor-ui-find-open]`).click();
  await page.locator(`#${opened.id} [data-editor-ui-find-input]`).fill('жир');
  await page.locator(`#${opened.id} [data-editor-ui-find-replace]`).fill('тол');
  await page.locator(`#${opened.id} [data-editor-ui-find-replace-one]`).click();
  await frames(page);
  const replaced = await call(page, 'read', opened.id);
  expect(leaves(replaced.canonical)).toEqual([{ text: 'толный', marks: [{ type: 'strong', href: null, entity: null }] }]);
  const typed = await mount(page, bold, { locale: 'ru' });
  await call(page, 'selectRange', typed.id, 0, 3);
  await call(page, 'command', typed.id, { kind: 'insert_text', text: 'тол' });
  const byTyping = await call(page, 'read', typed.id);
  expect(byTyping.canonical).toBe(replaced.canonical);

  const linked = prose([paragraph([text('сайт', [{ type: 'link', attrs: { href: '/chapter' } }])])]);
  const link = await mount(page, linked, { locale: 'en' });
  await page.locator(`#${link.id} [data-editor-ui-find-open]`).click();
  await page.locator(`#${link.id} [data-editor-ui-find-input]`).fill('сайт');
  await page.locator(`#${link.id} [data-editor-ui-find-replace]`).fill('дом');
  await page.locator(`#${link.id} [data-editor-ui-find-replace-one]`).click();
  await frames(page);
  const linkResult = await call(page, 'read', link.id);
  expect(leaves(linkResult.canonical)).toEqual([{ text: 'дом', marks: [{ type: 'link', href: '/chapter', entity: null }] }]);

  const mixed = prose([paragraph([text('Кл'), text('ён', [{ type: 'strong' }])])]);
  const across = await mount(page, mixed, { locale: 'ru' });
  await page.locator(`#${across.id} [data-editor-ui-find-open]`).click();
  await page.locator(`#${across.id} [data-editor-ui-find-input]`).fill('клён');
  await page.locator(`#${across.id} [data-editor-ui-find-replace]`).fill('дуб');
  await page.locator(`#${across.id} [data-editor-ui-find-replace-one]`).click();
  await frames(page);
  const mixedResult = await call(page, 'read', across.id);
  expect(leaves(mixedResult.canonical).map((leaf) => leaf.text).join('')).toBe('дуб');
  expect(leaves(mixedResult.canonical).some((leaf) => leaf.marks.some((mark) => mark.type === 'strong'))).toBe(false);
});

test('OSR-334 an empty replacement deletes the match', async ({ page }) => {
  const opened = await mount(page, prose([paragraph('кот кот')]), { locale: 'ru' });
  await page.locator(`#${opened.id} [data-editor-ui-find-open]`).click();
  await page.locator(`#${opened.id} [data-editor-ui-find-input]`).fill('кот');
  await page.locator(`#${opened.id} [data-editor-ui-find-replace]`).fill('');
  await page.locator(`#${opened.id} [data-editor-ui-find-replace-one]`).click();
  await frames(page);
  const replaced = await call(page, 'read', opened.id);
  expect(leaves(replaced.canonical).map((leaf) => leaf.text).join('')).toBe(' кот');
  expect(replaced.find.resultText).toBe('Заменено 1');
  expect(replaced.find.count).toBe('1');
});

test('OSR-334 a reference link match is skipped and the document stays valid', async ({ page }) => {
  const id = '550e8400-e29b-41d4-a716-446655440006';
  const source = prose([
    paragraph('кот рядом'),
    paragraph([text('кот', [{ type: 'reference_link', attrs: { reference_entity_id: id } }])]),
    paragraph('ещё кот'),
  ]);
  const opened = await mount(page, source, {
    locale: 'ru',
    references: [{ id, status: 'exists' }],
  });
  await page.locator(`#${opened.id} [data-editor-ui-find-open]`).click();
  await page.locator(`#${opened.id} [data-editor-ui-find-input]`).fill('кот');
  await page.locator(`#${opened.id} [data-editor-ui-find-replace]`).fill('пёс');
  await page.locator(`#${opened.id} [data-editor-ui-find-replace-all]`).click();
  await frames(page);
  const replaced = await call(page, 'read', opened.id);
  expect(leaves(replaced.canonical)).toEqual([
    { text: 'пёс рядом', marks: [] },
    { text: 'кот', marks: [{ type: 'reference_link', href: null, entity: id }] },
    { text: 'ещё пёс', marks: [] },
  ]);
  expect(replaced.find.resultText).toBe('Заменено 2. Пропущено 1');
  expect(Number(replaced.history.undo_entries)).toBe(Number(opened.history.undo_entries) + 1);
  const reopened = await mount(page, JSON.parse(replaced.canonical), {
    locale: 'ru',
    references: [{ id, status: 'exists' }],
  });
  expect((await call(page, 'read', reopened.id)).canonical).toBe(replaced.canonical);
});

test('OSR-334 read-only and disabled replace stay unavailable', async ({ page }) => {
  const source = prose([paragraph('кот')]);
  const readonly = await mount(page, source, { locale: 'ru', access: 'read_only' });
  await page.locator(`#${readonly.id} [data-editor-ui-find-open]`).click();
  await page.locator(`#${readonly.id} [data-editor-ui-find-input]`).fill('кот');
  await frames(page);
  const locked = await call(page, 'read', readonly.id);
  expect(locked.find.replaceDisabled).toBe(true);
  expect(locked.find.replaceAllDisabled).toBe(true);
  expect(locked.find.replaceInputDisabled).toBe(true);
  expect(locked.find.resultText).toBe('Замена недоступна: только чтение');
  expect(locked.canonical).toBe(readonly.canonical);

  const disabled = await mount(page, source, { locale: 'en' });
  await call(page, 'setMode', disabled.id, 'disabled');
  await page.locator(`#${disabled.id} [data-editor-ui-find-open]`).click();
  await page.locator(`#${disabled.id} [data-editor-ui-find-input]`).fill('кот');
  await frames(page);
  const off = await call(page, 'read', disabled.id);
  expect(off.find.replaceDisabled).toBe(true);
  expect(off.find.resultText).toBe('Replace is unavailable: editor is off');
  expect(off.canonical).toBe(disabled.canonical);
});

test('OSR-334 replace controls are named in Russian and English, readable in both themes, and axe-clean', async ({ page }) => {
  const opened = await mount(page, prose([paragraph('кот кот')]), { locale: 'ru' });
  await page.locator(`#${opened.id} [data-editor-ui-find-open]`).click();
  const replace = page.locator(`#${opened.id} [data-editor-ui-find-replace]`);
  await replace.focus();
  await expect(replace).toBeFocused();
  const russian = await call(page, 'read', opened.id);
  expect(russian.find.replaceLabel).toBe('Заменить на');
  expect(russian.find.replacePlaceholder).toBe('Новый текст');
  expect(russian.find.replaceOneLabel).toBe('Заменить');
  expect(russian.find.replaceAllLabel).toBe('Заменить все');
  expect(russian.find.resultLive).toBe('polite');
  for (const name of ['light', 'dark']) {
    const theme = await call(page, 'theme', opened.id, name);
    expect(theme.replace, name).toBeGreaterThanOrEqual(4.5);
  }
  await call(page, 'setLocale', opened.id, 'en');
  const english = await call(page, 'read', opened.id);
  expect(english.find.replaceLabel).toBe('Replace with');
  expect(english.find.replacePlaceholder).toBe('New text');
  expect(english.find.replaceOneLabel).toBe('Replace');
  expect(english.find.replaceAllLabel).toBe('Replace all');
  const axe = await new AxeBuilder({ page }).include(`#${opened.id}`).withTags(selectedAxe.tags).analyze();
  expect(axe.violations).toEqual([]);
});

test('OSR-333 a host without find keeps the previous interface and the browser find shortcut', async ({ page }) => {
  const absent = await mount(page, documents.plain, { locale: 'en', find: false });
  expect(await page.locator(`#${absent.id} [data-editor-ui-find]`).count()).toBe(0);
  expect(await call(page, 'chord', absent.id, 'f')).toBe(false);
  const opened = await mount(page, documents.plain, { locale: 'en' });
  expect(await call(page, 'outsideChord')).toBe(false);
  await call(page, 'focusEditor', opened.id);
  const before = await call(page, 'read', opened.id);
  await page.keyboard.press('Control+f');
  await expect(page.locator(`#${opened.id} [data-editor-ui-find-input]`)).toBeFocused();
  const after = await call(page, 'read', opened.id);
  expect(after.canonical).toBe(before.canonical);
  expect(after.selection).toEqual(before.selection);
  expect(after.history.undo_entries).toBe(before.history.undo_entries);
});

async function openReplacement(page, source, query, text, config = {}) {
  const opened = await mount(page, source, { locale: 'en', ...config });
  const root = page.locator('#' + opened.id);
  await root.locator('[data-editor-ui-find-open]').click();
  await root.locator('[data-editor-ui-find-input]').fill(query);
  await root.locator('[data-editor-ui-find-replace]').fill(text);
  return {
    ...opened, read: () => call(page, 'read', opened.id),
    one: root.locator('[data-editor-ui-find-replace-one]'),
    all: root.locator('[data-editor-ui-find-replace-all]'),
  };
}

for (const action of ['one', 'all']) {
  for (const via of ['click', 'Enter']) {
    test(`OSR-344 replace ${action} via ${via} keeps Undo, Redo and Escape on the last match`, async ({ page }) => {
      const source = action === 'one' ? prose([paragraph('кот')]) : documents.cats;
      const host = await openReplacement(page, source, 'кот', 'пёс');
      if (via === 'click') await host[action].click();
      else await host[action].press('Enter');

      // Locator.press would refocus the field and hide a lost keyboard target.
      const replaced = await host.read();
      expect(replaced.find.count).toBe('0');
      expect(replaced.find.replaceDisabled && replaced.find.replaceAllDisabled).toBe(true);
      expect(leaves(replaced.canonical)[0].text).toBe(action === 'one' ? 'пёс' : 'пёс пёс');
      expect(replaced.insideFind).toBe(true);
      const modifier = via === 'click' ? 'Control' : 'Meta';
      await page.keyboard.press(`${modifier}+z`);
      expect((await host.read()).canonical).toBe(host.canonical);
      await page.keyboard.press(`${modifier}+Shift+z`);
      expect((await host.read()).canonical).toBe(replaced.canonical);
      await page.keyboard.press('Escape');
      const closed = await host.read();
      expect(closed.find.open).toBe(false);
      expect(closed.activeId).toBe(`${host.id}-editor`);
    });
  }
}

test('OSR-344 a queued replacement keeps the keyboard target across frames', async ({ page }) => {
  const host = await openReplacement(page, documents.cats, 'кот', 'пёс');
  await call(page, 'deferNextCommand', host.id);
  await host.all.press('Enter');
  await expect(page.locator(`#${host.id} [data-editor-ui-find]`)).toHaveAttribute('data-count', '0');
  const state = await host.read();
  expect(state.find.count).toBe('0');
  expect(state.insideFind).toBe(true);
  await page.keyboard.press('Control+z');
  expect((await host.read()).canonical).toBe(host.canonical);
});

test('OSR-344 replacing the last match respects focus moved to another control', async ({ page }) => {
  const host = await openReplacement(page, documents.cats, 'кот', 'пёс');
  await host.all.evaluate(button => {
    const outside = document.body.appendChild(document.createElement('button'));
    outside.id = 'host-action';
    button.addEventListener('click', () => outside.focus(), { capture: true, once: true });
  });
  await host.all.click();
  const state = await host.read();
  expect(state.find.count).toBe('0');
  expect(state.activeId).toBe('host-action');
});

test('OSR-333 a new chapter with the same revision invalidates search and clears read-only feedback', async ({ page }) => {
  const host = await openReplacement(page, documents.cats, 'кот', 'пёс');
  await call(page, 'replace', host.id, prose([paragraph('кот и дом')]));
  expect((await host.read()).find.count).toBe('1');
  await call(page, 'setMode', host.id, 'readOnly');
  expect((await host.read()).find.resultText).toContain('read-only');
  await call(page, 'setMode', host.id, 'editable');
  expect((await host.read()).find.resultText).toBe('');
  await host.one.click();
  expect(leaves((await host.read()).canonical)[0].text).toBe('пёс и дом');
});

test('OSR-334 replace all uses original matches even when a new match forms at the join', async ({ page }) => {
  const host = await openReplacement(page, prose([paragraph('ab aab')]), 'ab', 'b');
  await host.all.click();
  const state = await host.read();
  expect(leaves(state.canonical)[0].text).toBe('b ab');
  expect(state.find.resultText).toBe('Replaced 2');
  expect(state.revision).toBe('1');
  await call(page, 'history', host.id, 'undo');
  expect((await host.read()).canonical).toBe(host.canonical);
});

test('OSR-334 replace once advances past occurrences inside the inserted text', async ({ page }) => {
  const host = await openReplacement(page, prose([paragraph('a a')]), 'a', 'aa');
  await host.one.click();
  expect((await host.read()).find.index).toBe('3');
  await host.one.click();
  const state = await host.read();
  expect(leaves(state.canonical)[0].text).toBe('aa aa');
  expect(state.find.index).toBe('1');
});

test('OSR-334 ordinary high-bit typing tokens still respect a selection barrier', async ({ page }) => {
  const host = await mount(page, prose([paragraph('ab')]), { find: false });
  const hint = { kind: 'typing', token: '18446744073709551615', class: 'insert' };
  await call(page, 'selectRange', host.id, 0, 0);
  await call(page, 'command', host.id, { kind: 'insert_text', text: 'X' }, hint);
  await call(page, 'selectRange', host.id, 3, 3);
  await call(page, 'command', host.id, { kind: 'insert_text', text: 'Y' }, hint);
  await call(page, 'history', host.id, 'undo');
  expect(leaves((await call(page, 'read', host.id)).canonical)[0].text).toBe('Xab');
});

test('OSR-334 1500 matches in one chapter publish once and undo and redo together', async ({ page }) => {
  const original = Array(1500).fill('кот').join(' ');
  const host = await openReplacement(page, prose([paragraph(original)]), 'кот', 'пёс');
  await host.all.click();
  const state = await host.read();
  expect(leaves(state.canonical)[0].text).toBe(original.replaceAll('кот', 'пёс'));
  expect(state.find.resultText).toBe('Replaced 1500');
  await call(page, 'history', host.id, 'undo');
  expect((await host.read()).canonical === host.canonical).toBe(true);
  await call(page, 'history', host.id, 'redo');
  expect((await host.read()).canonical).toBe(state.canonical);
  expect(state.revision).toBe('1');
  expect(state.history.undo_entries).toBe('1');
});

test('OSR-353 a visible table caption names the table without shifting Find in editable cells', async ({ page }) => {
  const source = prose([{ type: 'table', attrs: { caption: 'cat census' }, content: [
    { type: 'table_row', content: [{ type: 'table_cell', content: [paragraph('cat')] }] },
  ] }]);
  const opened = await mount(page, source, {
    locale: 'en', captionRegistry: readFileSync('packages/kwdj/dist/registry-1.1.json', 'utf8'),
  });
  const root = page.locator('#' + opened.id);
  const table = root.getByRole('table', { name: 'cat census' });
  await expect(table.locator('caption')).toBeVisible();
  await expect(table.locator('caption')).toHaveText('cat census');
  await root.locator('[data-editor-ui-find-open]').click();
  await root.locator('[data-editor-ui-find-input]').fill('cat');
  await frames(page);
  await expect(root.locator('[data-editor-ui-find-count]')).toHaveText('1 of 1');
  const paint = await call(page, 'highlight', opened.id);
  expect(paint.current[0] === 'cat' || paint.overlays.includes('current')).toBe(true);
  await root.locator('[data-editor-ui-find-replace]').fill('dog');
  await root.locator('[data-editor-ui-find-replace-all]').click();
  await expect(table.locator('td')).toHaveText('dog');
  await expect(table.locator('caption')).toHaveText('cat census');
  await call(page, 'history', opened.id, 'undo');
  expect((await call(page, 'read', opened.id)).canonical).toBe(opened.canonical);
});

for (const action of ['one', 'all']) {
  test(`OSR-367 identical replace ${action} announces no changes and adds no history`, async ({ page }) => {
    const host = await openReplacement(page, prose([paragraph('cat cat')]), 'cat', 'cat');
    await host[action].click();
    const state = await host.read();
    expect(state.find.resultText).toBe('No changes');
    expect(state.find.count).toBe('2');
    expect(state.find.index).toBe(action === 'one' ? '2' : '1');
    expect(state.canonical).toBe(host.canonical);
    expect(state.history).toEqual(host.history);
    await call(page, 'setLocale', host.id, 'ru');
    expect((await host.read()).find.resultText).toBe('Без изменений');
  });
}

test('OSR-367 a native unchanged reply overrides the planned replacement count', async ({ page }) => {
  const host = await openReplacement(page, prose([paragraph('cat')]), 'cat', 'dog');
  // Simulate a host rewriting the command before the real KWDJ dispatch.
  await call(page, 'rewriteNextReplacement', host.id, 'cat');
  await host.one.click();
  const state = await host.read();
  expect(state.find.resultText).toBe('No changes');
  expect(state.canonical).toBe(host.canonical);
  expect(state.history).toEqual(host.history);
});

test('OSR-383 final sigma matches both words only in case-insensitive mode, with one undo', async ({ page }) => {
  const host = await openReplacement(page, prose([paragraph('κόσμος ΚΌΣΜΟΣ')]), 'κόσμος', 'γη');
  const toggle = page.locator(`#${host.id} [data-editor-ui-find-case]`);
  expect((await host.read()).find.count).toBe('2');
  await toggle.click();
  expect((await host.read()).find.count).toBe('1');
  await toggle.click();
  await host.all.click();
  const state = await host.read();
  expect(state.find.resultText).toBe('Replaced 2');
  expect(leaves(state.canonical)).toEqual([{ text: 'γη γη', marks: [] }]);
  expect(state.history.undo_entries).toBe('1');
  await call(page, 'history', host.id, 'undo');
  expect((await host.read()).canonical).toBe(host.canonical);
});

test('OSR-367 mixed case counts changes only and preserves identical formatted hits', async ({ page }) => {
  const split = paragraph([text('ca'), text('t', [{ type: 'strong' }])]);
  const host = await openReplacement(page, prose([paragraph('Cat cat CAT'), split]), 'cat', 'cat');
  await host.all.click();
  const state = await host.read();
  expect(state.find.resultText).toBe('Replaced 2');
  expect(leaves(state.canonical)).toEqual([
    { text: 'cat cat cat', marks: [] }, ...leaves(host.canonical).slice(1),
  ]);
  expect(state.history.undo_entries).toBe('1');
  await call(page, 'history', host.id, 'undo');
  expect((await host.read()).canonical).toBe(host.canonical);
  await call(page, 'history', host.id, 'redo');
  const redone = await host.read();
  expect(redone.canonical).toBe(state.canonical);
  await host.all.click();
  const again = await host.read();
  expect(again.find.resultText).toBe('No changes');
  expect(again.history).toEqual(redone.history);
  expect(again.revision).toBe(redone.revision);
  expect(again.canonical).toBe(state.canonical);
});

test('OSR-367 protected hits stay visible alongside unchanged hits', async ({ page }) => {
  const id = '550e8400-e29b-41d4-a716-446655440006';
  const source = prose([
    paragraph('кот'),
    paragraph([text('кот', [{ type: 'reference_link', attrs: { reference_entity_id: id } }])]),
  ]);
  const opened = await mount(page, source, { locale: 'ru', references: [{ id, status: 'exists' }] });
  const root = page.locator('#' + opened.id);
  await root.locator('[data-editor-ui-find-open]').click();
  await root.locator('[data-editor-ui-find-input]').fill('кот');
  await root.locator('[data-editor-ui-find-replace]').fill('кот');
  await root.locator('[data-editor-ui-find-replace-all]').click();
  const state = await call(page, 'read', opened.id);
  expect(state.find.resultText).toBe('Без изменений. Пропущено 1');
  expect(state.history).toEqual(opened.history);
  expect(state.canonical).toBe(opened.canonical);
});

// Activate before the UI's next animation frame, while the displayed hits are stale.
async function replaceBeforeRefresh(host, action, edit) {
  await host[action].evaluate(async (button, { id, edit }) => {
    const api = window.findHost;
    if (edit.history) await api.history(id, edit.history);
    else {
      await api.selectRange(id, edit.from, edit.to);
      await api.command(id, edit.intent);
    }
    button.focus();
    button.click();
  }, { id: host.id, edit });
  return host.read();
}

for (const action of ['one', 'all']) {
  test(`OSR-368 first replace ${action} after typing, Undo and Redo uses fresh matches`, async ({ page }) => {
    const host = await openReplacement(page, prose([paragraph('cat')]), 'cat', 'dog');
    const state = await replaceBeforeRefresh(host, action, {
      from: 0, to: 0, intent: { kind: 'insert_text', text: 'new cat ' },
    });
    const expected = action === 'one' ? 'new dog cat' : 'new dog dog';
    expect(leaves(state.canonical)[0].text).toBe(expected);
    expect(state.find.resultText).toBe(action === 'one' ? 'Replaced 1' : 'Replaced 2');
    expect(state.find.count).toBe(action === 'one' ? '1' : '0');
    expect(state.insideFind).toBe(true);
    expect(state.history.undo_entries).toBe('2');
    await call(page, 'history', host.id, 'undo');
    expect(leaves((await host.read()).canonical)[0].text).toBe('new cat cat');
    const afterUndo = await replaceBeforeRefresh(host, action, { history: 'undo' });
    expect(leaves(afterUndo.canonical)[0].text).toBe('dog');
    expect(afterUndo.find.resultText).toBe('Replaced 1');
    expect(afterUndo.find.count).toBe('0');
    expect(afterUndo.insideFind).toBe(true);
    await call(page, 'history', host.id, 'undo');
    expect((await host.read()).canonical).toBe(host.canonical);
    await call(page, 'selectRange', host.id, 0, 0);
    await call(page, 'command', host.id, { kind: 'insert_text', text: 'new cat ' });
    await call(page, 'history', host.id, 'undo');
    expect((await host.read()).canonical).toBe(host.canonical);
    const afterRedo = await replaceBeforeRefresh(host, action, { history: 'redo' });
    expect(leaves(afterRedo.canonical)[0].text).toBe(expected);
    expect(afterRedo.find.resultText).toBe(state.find.resultText);
    expect(afterRedo.find.count).toBe(state.find.count);
    expect(afterRedo.insideFind).toBe(true);
  });

  test(`OSR-368 first replace ${action} after deletion ignores obsolete positions`, async ({ page }) => {
    const host = await openReplacement(page, prose([paragraph('cat and cat')]), 'cat', 'dog');
    const state = await replaceBeforeRefresh(host, action, {
      from: 0, to: 3, intent: { kind: 'delete_selection', scope: 'profile_body' },
    });
    expect(leaves(state.canonical)[0].text).toBe(' and dog');
    expect(state.find.resultText).toBe('Replaced 1');
    expect(state.insideFind).toBe(true);
    await call(page, 'history', host.id, 'undo');
    expect(leaves((await host.read()).canonical)[0].text).toBe(' and cat');
    const gone = await replaceBeforeRefresh(host, action, {
      from: 5, to: 8, intent: { kind: 'delete_selection', scope: 'profile_body' },
    });
    expect(leaves(gone.canonical)[0].text).toBe(' and ');
    expect(gone.find.count).toBe('0');
    expect(gone.find.state).toBe('none');
    expect(gone.find.resultText).toBe('');
    expect(gone.insideFind).toBe(true);
    expect(gone.history.undo_entries).toBe('2');
    await page.keyboard.press('Control+z');
    expect(leaves((await host.read()).canonical)[0].text).toBe(' and cat');
  });
}

test('OSR-368 a pending click cannot replace matches in a different chapter', async ({ page }) => {
  const host = await openReplacement(page, prose([paragraph('cat')]), 'cat', 'dog');
  await host.all.evaluate(async (button, { id, source }) => {
    await window.findHost.replace(id, source);
    button.click();
  }, { id: host.id, source: prose([paragraph('another cat')]) });
  const next = await host.read();
  expect(leaves(next.canonical)[0].text).toBe('another cat');
  expect(next.find.count).toBe('1');
  expect(next.history.undo_entries).toBe('0');
  await host.one.click();
  expect(leaves((await host.read()).canonical)[0].text).toBe('another dog');
});

for (const action of ['one', 'all']) {
  test(`OSR-377 held ${action} button cannot edit another chapter after repaint`, async ({ page }) => {
    const host = await openReplacement(page, prose([paragraph('cat')]), 'cat', 'dog');
    await host[action].hover();
    await page.mouse.down();
    await call(page, 'replace', host.id, prose([paragraph('another cat')]));
    await frames(page);
    await page.mouse.up();
    const next = await host.read();
    expect(leaves(next.canonical)[0].text).toBe('another cat');
    expect(next.find.count).toBe('1');
    expect(next.history.undo_entries).toBe('0');
    await host[action].click();
    expect(leaves((await host.read()).canonical)[0].text).toBe('another dog');
  });
}

test('OSR-348 256 edited nodes can contain more than 256 matches and undo in one step', async ({ page }) => {
  const host = await openReplacement(page, prose(Array.from({ length: 256 }, () => paragraph('cat cat'))), 'cat', 'dog');
  await host.all.click();
  const state = await host.read();
  expect(state.find.resultText).toBe('Replaced 512');
  expect(leaves(state.canonical).map(leaf => leaf.text)).toEqual(Array(256).fill('dog dog'));
  expect(state.history.undo_entries).toBe('1');
  await call(page, 'history', host.id, 'undo');
  expect((await host.read()).canonical).toBe(host.canonical);
});

test('OSR-348 256 matches across 257 text nodes explain the limit in both locales', async ({ page }) => {
  const split = paragraph([text('ca'), text('t', [{ type: 'strong' }])]);
  const source = prose([split, ...Array.from({ length: 255 }, () => paragraph('cat'))]);
  const host = await openReplacement(page, source, 'cat', 'dog');
  await host.all.click();
  const result = page.locator('#' + host.id + ' [data-editor-ui-find-result]');
  await expect(result).toBeVisible();
  await expect(result).toHaveText('Could not apply the replacement. One operation can change up to 256 text nodes. Replace individual matches or narrow the search.');
  const state = await host.read();
  expect(state.find.resultLive).toBe('polite');
  expect(state.find.count).toBe('256');
  expect(state.canonical).toBe(host.canonical);
  expect(state.history).toEqual(host.history);
  expect(state.selection).toEqual(host.selection);
  await call(page, 'setLocale', host.id, 'ru');
  await expect(result).toHaveText('Замена не выполнена. За одну операцию можно изменить не более 256 текстовых узлов. Заменяйте по одному или уточните запрос.');
  await host.one.click();
  expect((await host.read()).find.resultText).toBe('Заменено 1');
});

test('OSR-334 an over-budget batch leaves every block and history intact', async ({ page }) => {
  const host = await openReplacement(page, prose(Array.from({ length: 257 }, () => paragraph('cat'))), 'cat', 'dog');
  await host.all.click();
  const state = await host.read();
  expect(state.find.resultText).toContain('Could not apply');
  expect(state.find.resultText).toContain('256 text nodes');
  expect(state.canonical).toBe(host.canonical);
  expect(state.history).toEqual(host.history);
  expect(state.selection).toEqual(host.selection);
});

test('OSR-334 coalescing cannot split a grapheme between two valid matches', async ({ page }) => {
  const host = await openReplacement(page, prose([paragraph('x x\u0301 x')]), 'x', 'y');
  await host.all.click();
  const state = await host.read();
  expect(state.find.resultText).toContain('Could not apply');
  expect(state.canonical).toBe(host.canonical);
  expect(state.find.resultText).not.toContain('256');
  expect(state.history).toEqual(host.history);
});

test('OSR-334 replace whole graphemes across changes in emphasis and undo in one step', async ({ page }) => {
  const input = prose([paragraph([text('1e'), text('\u0301 e', [{ type: 'strong' }]), text('\u03012')])]);
  const host = await openReplacement(page, input, 'e\u0301', 'a');
  await host.all.click();
  const state = await host.read();
  expect(state.find.resultText).toBe('Replaced 2');
  expect(leaves(state.canonical)).toEqual([
    { text: '1a', marks: [] },
    { text: ' a', marks: [{ type: 'strong', href: null, entity: null }] },
    { text: '2', marks: [] },
  ]);
  await call(page, 'history', host.id, 'undo');
  expect((await host.read()).canonical).toBe(host.canonical);
});

for (const version of ['1.0.0', '1.1.0']) {
  test(`OSR-365 KWDJ ${version} highlights both lines, replaces the break and undoes once`, async ({ page }) => {
    const config = version === '1.0.0' ? {} : {
      captionRegistry: readFileSync('packages/kwdj/dist/registry-1.1.json', 'utf8'),
    };
    const host = await openReplacement(page, documents.broken, 'клён', 'дуб', config);
    const before = await host.read();
    expect(before.find.countText).toBe('1 of 1');
    const paint = await page.evaluate(id => {
      const find = document.querySelector('#' + id + ' [data-editor-ui-find]');
      const [range] = CSS.highlights?.get(find.dataset.highlightCurrent) ?? [];
      if (range) return {
        first: [range.startContainer.data, range.startOffset],
        last: [range.endContainer.data, range.endOffset],
        breaks: range.cloneContents().querySelectorAll('br').length,
      };
      const tops = [...document.querySelectorAll('[data-editor-ui-find-mark=current]')]
        .map(el => Math.round(el.getBoundingClientRect().top));
      return { lines: new Set(tops).size };
    }, host.id);
    if ('lines' in paint) expect(paint.lines).toBeGreaterThanOrEqual(2);
    else expect(paint).toEqual({ first: ['кл', 0], last: ['ён', 2], breaks: 1 });
    await host.one.click();
    const after = await host.read();
    expect(after.find.resultText).toBe('Replaced 1');
    expect(JSON.parse(after.canonical)).toEqual(prose([paragraph('дуб')]));
    expect(BigInt(after.revision) - BigInt(before.revision)).toBe(1n);
    expect(after.history.undo_entries).toBe('1');
    await call(page, 'history', host.id, 'undo');
    const restored = await host.read();
    expect(restored.canonical).toBe(host.canonical);
    expect(restored.selection).toEqual(before.selection);
    await call(page, 'history', host.id, 'redo');
    expect((await host.read()).canonical).toBe(after.canonical);
    const split = await openReplacement(page, prose([paragraph('кл'), paragraph('ён')]), 'клён', '', config);
    expect((await split.read()).find.count).toBe('0');
    expect((await split.read()).canonical).toBe(split.canonical);
  });
}

test('OSR-365 replace all removes only internal breaks and preserves adjacent formatting', async ({ page }) => {
  const br = { type: 'hard_break' }, bold = [{ type: 'strong' }];
  const source = prose([
    paragraph([text('🌿кл', bold), br, br, text('ён!')]),
    paragraph([text('клён'), br, text('клён')]),
  ]);
  const host = await openReplacement(page, source, 'клён', 'дуб');
  expect((await host.read()).find.count).toBe('3');
  await host.all.click();
  const state = await host.read();
  expect(state.find.resultText).toBe('Replaced 3');
  expect(JSON.parse(state.canonical)).toEqual(prose([
    paragraph([text('🌿дуб', bold), text('!')]),
    paragraph([text('дуб'), br, text('дуб')]),
  ]));
  expect(state.history.undo_entries).toBe('1');
  await call(page, 'history', host.id, 'undo');
  expect((await host.read()).canonical).toBe(host.canonical);
});

test('OSR-365 replacing a split word by itself removes the break and keeps its marks', async ({ page }) => {
  const left = text('кл'), right = text('ён', [{ type: 'strong' }]);
  const host = await openReplacement(page, prose([paragraph([left, { type: 'hard_break' }, right])]), 'клён', 'клён');
  await host.all.click();
  const state = await host.read();
  expect(state.find.resultText).toBe('Replaced 1');
  expect(JSON.parse(state.canonical)).toEqual(prose([paragraph([left, right])]));
  await call(page, 'history', host.id, 'undo');
  expect((await host.read()).canonical).toBe(host.canonical);
});

test('OSR-365 a verse line may span a break but a second line and protected text stay intact', async ({ page }) => {
  const id = '550e8400-e29b-41d4-a716-446655440006';
  const br = { type: 'hard_break' };
  const protectedBlock = paragraph([text('кл'), br,
    text('ён', [{ type: 'reference_link', attrs: { reference_entity_id: id } }])]);
  const line = (...content) => ({ type: 'verse_line', content });
  const verse = first => ({ type: 'verse', content: [first, line(text('кл')), line(text('ён'))] });
  const poetry = content => ({ ...prose(content), profile: 'poetry' });
  const host = await openReplacement(page, poetry([verse(line(text('кл'), br, text('ён'))), protectedBlock]),
    'клён', 'дуб', { references: [{ id, status: 'exists' }] });
  expect((await host.read()).find.count).toBe('2');
  await host.all.click();
  const after = await host.read();
  expect(after.find.resultText).toBe('Replaced 1. Skipped 1');
  expect(JSON.parse(after.canonical)).toEqual(poetry([verse(line(text('дуб'))), protectedBlock]));
  await call(page, 'history', host.id, 'undo');
  expect((await host.read()).canonical).toBe(host.canonical);
});

test('OSR-365 an actual hard break separates graphemes at a replacement edge', async ({ page }) => {
  const br = { type: 'hard_break' };
  const host = await openReplacement(page, prose([paragraph([text('e'), br, text('\u0301a')])]), 'e', 'z');
  await host.one.click();
  expect(JSON.parse((await host.read()).canonical)).toEqual(prose([paragraph([text('z'), br, text('\u0301a')])]));
});

for (const version of ['1.0.0', '1.1.0']) {
  for (const scroll of [false, true]) {
    test(`OSR-382 KWDJ ${version} reveals the current line in a tall paragraph (scroll: ${scroll})`, async ({ page }) => {
      await page.setViewportSize({ width: 900, height: 600 });
      const query = 'Ищи меня';
      const value = 'Ищи меня. ' + 'Летом трава зелёная. '.repeat(440) + 'Ищи меня.';
      const { id } = await mount(page, prose([paragraph(value)]), {
        locale: 'en', scroll,
        captionRegistry: version === '1.1.0' ? readFileSync('packages/kwdj/dist/registry-1.1.json', 'utf8') : undefined,
      });
      const root = page.locator('#' + id);
      const input = root.locator('[data-editor-ui-find-input]');
      const next = root.locator('[data-editor-ui-find-next]');
      const previous = root.locator('[data-editor-ui-find-previous]');
      await root.locator('[data-editor-ui-find-open]').click();
      const { canonical, revision, selection, history } = await call(page, 'read', id);
      const visible = async (index, control) => {
        await frames(page);
        await expect(control).toBeFocused();
        await expect(root.locator('[data-editor-ui-find-count]')).toHaveText(index + ' of 2');
        const line = await root.evaluate(wrapper => {
          const find = wrapper.querySelector('[data-editor-ui-find]');
          const [range] = CSS.highlights?.get(find.dataset.highlightCurrent) ?? [];
          const editor = document.getElementById(wrapper.id + '-editor');
          const top = editor.getBoundingClientRect().top + editor.clientTop;
          const rect = range.getBoundingClientRect();
          const prefix = document.createRange();
          prefix.selectNodeContents(editor);
          prefix.setEnd(range.startContainer, range.startOffset);
          return {
            text: range.toString(), offset: prefix.toString().length, height: rect.height,
            above: Math.max(0, top) - rect.top,
            below: rect.bottom - Math.min(innerHeight, top + editor.clientHeight),
          };
        });
        expect(line.text).toBe(query);
        expect(line.offset).toBe(index === 1 ? 0 : value.lastIndexOf(query));
        expect(line.height).toBeGreaterThan(0);
        expect(line.above).toBeLessThanOrEqual(1);
        expect(line.below).toBeLessThanOrEqual(1);
      };
      await input.fill(query);
      await visible(1, input);
      for (const key of ['Enter', 'Shift+Enter']) {
        await page.keyboard.press(key);
        await visible(2, input);
        await page.keyboard.press(key);
        await visible(1, input);
      }
      for (const button of [next, previous]) {
        await button.click();
        await visible(2, button);
        await button.click();
        await visible(1, button);
      }
      expect(await call(page, 'read', id)).toMatchObject({ canonical, revision, selection, history });
    });
  }
}

test('OSR-382 counts a pending reveal once and cancels it on close', async ({ page }) => {
  const { id } = await mount(page, prose([paragraph('hit ' + 'word '.repeat(1600) + 'hit')]), { scroll: true });
  const root = page.locator('#' + id);
  await root.locator('[data-editor-ui-find-open]').click();
  const input = root.locator('[data-editor-ui-find-input]');
  await input.fill('hit');
  await expect.poll(async () => (await call(page, 'resources', id)).animationFrames).toBe(0);
  const { counts, top } = await input.evaluate((field, id) => {
    const press = key => {
      field.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      return window.findHost.resources(id).animationFrames;
    };
    const counts = [press('Enter'), press('Enter'), press('Enter'), press('Escape')];
    return { counts, top: document.getElementById(id + '-editor').scrollTop };
  }, id);
  expect(counts).toEqual([1, 1, 1, 0]);
  await frames(page);
  expect(await root.locator('#' + id + '-editor').evaluate(editor => editor.scrollTop)).toBe(top);
});

test('OSR-369 hides stale results during DOM drift and restores the same match without another query', async ({ page }) => {
  const host = await openReplacement(page, prose([paragraph('кот КОТ')]), 'кот', 'пёс', { projection: true });
  const root = page.locator('#' + host.id);
  const projection = page.locator('#' + host.id + '-projection');
  const find = root.locator('[data-editor-ui-find-input]');
  const replacement = root.locator('[data-editor-ui-find-replace]');
  const paint = () => call(page, 'highlight', host.id);
  const initial = await host.read();
  await find.press('Enter');
  const second = async () => {
    const state = await host.read();
    expect(state.find).toMatchObject({
      state: 'matches', countText: '2 of 2', count: '2', index: '2', replaceDisabled: false, replaceAllDisabled: false,
    });
    expect(await paint()).toMatchObject({ current: ['КОТ'], others: ['кот'] });
  };
  await second();
  const unavailable = async () => {
    expect((await host.read()).find).toMatchObject({
      state: 'unavailable', countText: 'Search unavailable', count: '0', index: '0',
      replaceDisabled: true, replaceAllDisabled: true,
    });
    expect(await paint()).toMatchObject({ current: [], others: [], overlays: [] });
  };

  // Change only one text node, with no new model revision or input event.
  await projection.evaluate(element => {
    const leaf = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode();
    leaf.data = 'кот пёс';
  });
  await unavailable();
  await find.press('Shift+Enter');
  await replacement.press('Enter');
  await unavailable();
  await projection.evaluate(element => element.replaceChildren('кот КОТ'));
  await second();

  // Reproduce a failed range lookup when a fresh query arrives during drift.
  await find.clear();
  await projection.evaluate(element => element.replaceChildren('пёс'));
  await find.fill('кот');
  await unavailable();
  await projection.evaluate(element => { element.firstChild.data = 'кот КОТ'; });
  expect((await host.read()).find.countText).toBe('1 of 2');
  expect(await paint()).toMatchObject({ current: ['кот'], others: ['КОТ'] });

  // Replace can be triggered in the same task, before the mutation callback.
  await root.evaluate(wrapper => {
    document.getElementById(wrapper.id + '-projection').replaceChildren('кот');
    wrapper.querySelector('[data-editor-ui-find-replace-all]').click();
  });
  await unavailable();
  await call(page, 'setLocale', host.id, 'ru');
  expect((await host.read()).find.countText).toBe('Поиск недоступен');
  await projection.evaluate(element => element.replaceChildren('кот КОТ'));
  expect((await host.read()).find.countText).toBe('1 из 2');
  expect(await paint()).toMatchObject({ current: ['кот'], others: ['КОТ'] });
  const { canonical, revision, history, selection } = initial;
  expect(await host.read()).toMatchObject({ canonical, revision, history, selection });
});

for (const scroll of [false, true]) {
  test(`OSR-370 fallback marks follow page, container and resize (scroll: ${scroll})`, async ({ page }) => {
    await page.setViewportSize({ width: 1160, height: 640 });
    await page.evaluate(() => {
      Object.defineProperty(window, 'Highlight', { configurable: true, value: undefined });
      // Track actual listeners independently of the counters reported by the UI.
      const active = { scroll: new Set(), resize: new Set() };
      for (const name of ['addEventListener', 'removeEventListener']) {
        const original = window[name];
        window[name] = function (type, listener, ...rest) {
          if (this === window && (type === 'scroll' || type === 'resize')) {
            active[type][name === 'addEventListener' ? 'add' : 'delete'](listener);
          }
          return original.call(this, type, listener, ...rest);
        };
      }
      window.overlayListeners = () => [active.scroll.size, active.resize.size];
    });
    const listeners = () => page.evaluate(() => window.overlayListeners());
    const initial = await listeners();
    const source = prose([
      paragraph('Начало'), paragraph('Ещё строка'), paragraph('На крыше кот, рядом КОТ.'),
      ...Array.from({ length: 30 }, () => paragraph('Длинная глава.')),
    ]);
    const host = await mount(page, source, { locale: 'en', scroll });
    const before = await call(page, 'read', host.id);
    const idle = await listeners();
    const root = page.locator('#' + host.id);
    const input = root.locator('[data-editor-ui-find-input]');
    await root.locator('[data-editor-ui-find-open]').click();
    await input.fill('кот');
    await frames(page);
    const editor = page.locator('#' + host.id + '-editor');
    const measure = async () => {
      await frames(page);
      const pairs = await editor.evaluate(element => {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode()) && !node.data.includes('кот')) {}
        return ['кот', 'КОТ'].map((word, index) => {
          const offset = node.data.indexOf(word);
          const range = document.createRange();
          range.setStart(node, offset);
          range.setEnd(node, offset + word.length);
          const rect = range.getBoundingClientRect();
          const kind = index ? 'match' : 'current';
          const mark = document.querySelector('[data-editor-ui-find-mark=' + kind + ']').getBoundingClientRect();
          return {
            x: rect.x, y: rect.y,
            error: Math.max(...['left', 'top', 'right', 'bottom'].map(key => Math.abs(mark[key] - rect[key]))),
          };
        });
      });
      for (const pair of pairs) expect(pair.error).toBeLessThanOrEqual(1);
      return pairs[0];
    };
    // A focused field below the chapter makes WebKit scroll to the bar on resize.
    await input.blur();
    await editor.evaluate(element => { element.scrollTop = 0; window.scrollTo(0, 0); });
    const first = await measure();
    if (scroll) await editor.evaluate(element => { element.scrollTop = 46; });
    else await page.evaluate(() => window.scrollBy(0, 46));
    const moved = await measure();
    expect(first.y - moved.y).toBeGreaterThan(40);
    await page.setViewportSize({ width: 790, height: 640 });
    const resized = await measure();
    expect(Math.abs(resized.x - moved.x)).toBeGreaterThan(30);
    const { canonical, revision, history, selection } = before;
    expect(await call(page, 'read', host.id)).toMatchObject({ canonical, revision, history, selection, find: { countText: '1 of 2' } });
    const active = await listeners();
    expect(active).toEqual(idle.map(count => count + 1));
    await editor.evaluate((element, scroll) => {
      if (scroll) element.scrollTop = element.scrollHeight;
      else window.scrollTo(0, document.documentElement.scrollHeight);
    }, scroll);
    await frames(page);
    await expect(page.locator('[data-editor-ui-find-mark]')).toHaveCount(0);
    await input.press('Escape');
    await frames(page);
    expect(await listeners()).toEqual(idle);
    await expect(page.locator('[data-editor-ui-find-layer]')).toHaveCount(0);
    await root.locator('[data-editor-ui-find-open]').click();
    await frames(page);
    expect(await listeners()).toEqual(active);
    await page.evaluate(id => {
      window.dispatchEvent(new Event('resize'));
      return window.findHost.destroy(id);
    }, host.id);
    await frames(page);
    expect(await listeners()).toEqual(initial);
    await expect(page.locator('[data-editor-ui-find-layer]')).toHaveCount(0);
  });
}

test('OSR-370 native highlights need no fallback listeners or layer', async ({ page }) => {
  const { id } = await mount(page, documents.cats, { locale: 'en' });
  const { listeners } = await call(page, 'resources', id);
  const root = page.locator('#' + id);
  await root.locator('[data-editor-ui-find-open]').click();
  await root.locator('[data-editor-ui-find-input]').fill('кот');
  await frames(page);
  await page.setViewportSize({ width: 760, height: 550 });
  await frames(page);
  expect((await call(page, 'resources', id)).listeners).toBe(listeners);
  expect(await call(page, 'highlight', id)).toMatchObject({ current: ['кот'], others: ['кот'], overlays: [] });
  await expect(page.locator('[data-editor-ui-find-layer]')).toHaveCount(0);
});

test('OSR-403 fallback highlights leave both words readable and clickable', async ({ page }) => {
  await page.evaluate(() => Object.defineProperty(window, 'Highlight', { configurable: true, value: undefined }));
  const { id } = await mount(page, prose([paragraph('На крыше кот, рядом КОТ.')]), { locale: 'en', scroll: true });
  const { canonical, history, revision, selection } = await call(page, 'read', id);
  const root = page.locator('#' + id);
  await root.locator('[data-editor-ui-find-open]').click();
  await root.locator('[data-editor-ui-find-input]').fill('кот');
  for (const forcedColors of ['none', 'active']) {
    await page.emulateMedia({ forcedColors });
    await frames(page);
    // Leave the native caret alone. Hiding it would mutate the mounted DOM.
    const pixels = await page.screenshot({ caret: 'initial', scale: 'css' });
    const sample = await page.evaluate(async ({ id, png }) => {
      const bytes = Uint8Array.from(atob(png), char => char.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      image.close();
      const marks = ['match', 'current'].map(kind => {
        const mark = document.querySelector('[data-editor-ui-find-mark=' + kind + ']');
        const { x, y, width, height } = mark.getBoundingClientRect();
        const target = document.elementFromPoint(x + width / 2, y + height / 2);
        // Exclude the outline. A solid fill erases all internal glyph contrast.
        const { data } = context.getImageData(Math.ceil(x) + 3, Math.ceil(y) + 3, Math.floor(width) - 7, Math.floor(height) - 7);
        let low = 255, high = 0;
        for (let i = 0; i < data.length; i += 4) {
          const brightness = (data[i] + data[i + 1] + data[i + 2]) / 3;
          low = Math.min(low, brightness);
          high = Math.max(high, brightness);
        }
        return { spread: high - low, hitsText: document.getElementById(id + '-editor').contains(target),
          outline: getComputedStyle(mark).outlineStyle };
      });
      return { forced: matchMedia('(forced-colors: active)').matches, marks };
    }, { id, png: pixels.toString('base64') });
    expect(sample.forced).toBe(forcedColors === 'active');
    for (const mark of sample.marks) {
      expect(mark.hitsText).toBe(true);
      expect(mark.spread).toBeGreaterThan(90);
    }
    expect(sample.marks[1].outline).toBe('solid');
    expect(sample.marks[0].outline).not.toBe(sample.marks[1].outline);
  }
  expect(await call(page, 'read', id)).toMatchObject({ canonical, history, revision, selection });
});

test('OSR-385 mapping DOM offsets is linear and navigates every formatted match', async ({ page }) => {
  const size = 1000;
  const parts = Array.from({ length: size }, (_, i) => text(i % 2 ? 'КОТ ' : 'кот ', i % 2 ? [{ type: 'strong' }] : undefined));
  const { id } = await mount(page, prose([paragraph(parts)]), { locale: 'en' });
  const root = page.locator('#' + id);
  await root.locator('[data-editor-ui-find-open]').click();
  const input = root.locator('[data-editor-ui-find-input]');
  const visits = await input.evaluate(field => {
    // Only count JS reads of text-node lengths during synchronous lookup.
    const prototype = CharacterData.prototype;
    const length = Object.getOwnPropertyDescriptor(prototype, 'length');
    let reads = 0;
    try {
      Object.defineProperty(prototype, 'length', {
        ...length, get() { reads++; return length.get.call(this); },
      });
      field.value = 'кот';
      field.dispatchEvent(new Event('input', { bubbles: true }));
      return reads;
    } finally { Object.defineProperty(prototype, 'length', length); }
  });
  expect(visits).toBeLessThanOrEqual(3 * size);
  await expect(root.locator('[data-editor-ui-find-count]')).toHaveText('1 of ' + size);
  const matches = await call(page, 'highlight', id);
  expect(matches.current).toEqual(['кот']);
  expect(matches.others).toEqual(parts.slice(1).map(part => part.text.trim()));
  await input.press('Shift+Enter');
  await expect(root.locator('[data-editor-ui-find-count]')).toHaveText(size + ' of ' + size);
  expect((await call(page, 'highlight', id)).current).toEqual(['КОТ']);
  await input.press('Enter');
  expect((await call(page, 'highlight', id)).current).toEqual(['кот']);
});

test('OSR-424 insert and Undo keep the highlighted suffix attached across 4096 formatted leaves', async ({ page }) => {
  const size = 4096;
  const parts = Array.from({ length: size }, (_, i) => text('кот ', i % 2 ? [{ type: 'strong' }] : undefined));
  const { id } = await mount(page, prose([paragraph(parts)]), { locale: 'en', scroll: true });
  const root = page.locator('#' + id);
  await call(page, 'selectRange', id, 0, 0);
  await root.locator('[data-editor-ui-find-open]').click();
  await root.locator('[data-editor-ui-find-input]').fill('кот');
  const before = await call(page, 'read', id);
  const inspect = await root.evaluateHandle(wrapper => {
    const find = wrapper.querySelector('[data-editor-ui-find]');
    const paragraph = wrapper.querySelector('.ui-fixture-editor p');
    const suffix = new Set([...paragraph.childNodes].slice(1));
    let detached = 0;
    const observer = new MutationObserver(records => {
      for (const record of records) for (const node of record.removedNodes) if (suffix.has(node)) detached++;
    });
    observer.observe(paragraph, { childList: true });
    return (done) => {
      if (done) observer.disconnect();
      // Account for every offset exactly once, including the two hits in the new first leaf.
      const expected = new Map();
      const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        expected.set(node, new Set([...node.data.matchAll(/кот/g)].map(match => match.index)));
      }
      const current = [...CSS.highlights.get(find.dataset.highlightCurrent)];
      const others = [...CSS.highlights.get(find.dataset.highlightMatch)];
      for (const range of current.concat(others)) {
        if (range.startContainer !== range.endContainer || range.toString() !== 'кот'
          || !expected.get(range.startContainer)?.delete(range.startOffset)) throw Error('stale or duplicate hit');
      }
      return {
        current: current.length, others: others.length,
        missing: [...expected.values()].some(offsets => offsets.size),
        retained: [...paragraph.childNodes].filter(node => suffix.has(node)).length, detached,
      };
    };
  });
  const check = async (record, count, done = false) => {
    expect(record.find).toMatchObject({ open: true, input: 'кот', count: String(count) });
    expect(await inspect.evaluate((read, last) => read(last), done)).toEqual({
      current: 1, others: count - 1, missing: false, retained: size - 1, detached: 0,
    });
  };
  await check(before, size);
  await call(page, 'command', id, { kind: 'insert_text', text: 'кот ' });
  const edited = await call(page, 'read', id);
  await check(edited, size + 1);
  expect(edited.history.undo_entries).toBe('1');
  expect(edited.selection.anchor).toEqual(edited.selection.focus);
  const first = await call(page, 'firstText', id);
  expect(edited.selection.focus).toMatchObject({ kind: 'text', node: first.id, offset: 4 });
  const expected = JSON.parse(before.canonical);
  expected.content[0].content[0].text = 'кот кот ';
  expect(JSON.parse(edited.canonical)).toEqual(expected);
  await call(page, 'history', id, 'undo');
  const restored = await call(page, 'read', id);
  await check(restored, size, true);
  expect(restored.history).toMatchObject({ undo_entries: '0', redo_entries: '1' });
  expect(restored.selection).toEqual(before.selection);
  expect(restored.canonical).toBe(before.canonical);
  await inspect.dispose();
});

const manyHits = word => prose(Array.from({length:256}, () => paragraph((word+' ').repeat(16))));

test('OSR-425 windows secondary highlights while navigating and replacing the whole chapter', async ({page}) => {
  const {id} = await mount(page, manyHits('cat'), {locale:'en', scroll:true, height:'32vh'});
  const root = page.locator('#'+id);
  const editor = root.locator('.ui-fixture-editor');
  const input = root.getByRole('searchbox');
  await call(page, 'selectRange', id, 3, 1);
  const {canonical, history, revision, selection} = await call(page, 'read', id);
  await root.locator('[data-editor-ui-find-open]').click();
  await input.fill('cat');
  await root.locator('[data-editor-ui-find-replace]').fill('dog');
  const preview = root.locator('[data-editor-ui-find-preview]');
  const check = async (index, revealed) => {
    await frames(page);
    const result = await root.evaluate((wrapper, index) => {
      const find = wrapper.querySelector('[data-editor-ui-find]');
      const host = wrapper.querySelector('.ui-fixture-editor');
      const rows = [...host.querySelectorAll('p')];
      const nodes = rows.map(row => document.createTreeWalker(row, NodeFilter.SHOW_TEXT).nextNode());
      const top = host.getBoundingClientRect().top + host.clientTop;
      const bottom = top + host.clientHeight;
      const current = [...CSS.highlights.get(find.dataset.highlightCurrent)];
      const others = [...CSS.highlights.get(find.dataset.highlightMatch)];
      const hits = new Set();
      for (const range of [...current, ...others]) {
        const row = nodes.indexOf(range.startContainer);
        const at = row * 16 + range.startOffset / 4;
        if (row < 0 || !Number.isInteger(at) || range.startContainer !== range.endContainer
          || range.toString() !== 'cat' || hits.has(at)) throw Error('stale or duplicate hit');
        hits.add(at);
      }
      const missing = [];
      rows.forEach((row, i) => {
        const box = row.getBoundingClientRect();
        // Check the next fast scroll before the browser delivers its event.
        // The 60k-word trace advances up to 2.71 viewports in one frame.
        const margin = 2.71 * host.clientHeight;
        if (box.bottom <= top - margin || box.top >= bottom + margin) return;
        for (let j = 0; j < 16; j++) if (!hits.has(i * 16 + j)) missing.push(i * 16 + j);
      });
      const [active] = current;
      const rect = active.getBoundingClientRect();
      return {missing, painted:hits.size, active:current.length === 1 && active.startContainer === nodes[Math.floor(index/16)]
        && active.startOffset === index%16*4, visible:rect.top >= top && rect.bottom <= bottom};
    }, index);
    expect(result).toMatchObject({missing:[], active:true, visible:revealed});
    expect(result.painted).toBeGreaterThan(16);
    expect(result.painted).toBeLessThan(2048);
    expect(await call(page, 'read', id)).toMatchObject({canonical, history, revision, selection,
      find:{count:'4096', index:String(index+1), replaceAllDisabled:false}});
    await expect(preview).toHaveText('4096 to change · 0 protected · 0 unchanged · 256 text nodes');
    return result.painted;
  };
  await check(0, true);
  await input.press('Shift+Enter');
  await check(4095, true);
  let painted;
  for (const part of [0.5, 0.2]) {
    await editor.evaluate((host, part) => { host.scrollTop = host.scrollHeight * part; }, part);
    painted = await check(4095, false);
  }
  await page.setViewportSize({width:1280, height:1190});
  expect(await check(4095, false)).toBeGreaterThan(painted);
  await input.press('Enter');
  await check(0, true);
  await root.locator('[data-editor-ui-find-replace-all]').click();
  const after = await call(page, 'read', id);
  expect(after.find.resultText).toBe('Replaced 4096');
  expect(JSON.parse(after.canonical)).toEqual(manyHits('dog'));
  expect(after.history.undo_entries).toBe('1');
  await call(page, 'history', id, 'undo');
  expect((await call(page, 'read', id)).canonical).toBe(canonical);
  await editor.evaluate(host => { host.scrollTop = host.scrollHeight; });
  await input.press('Escape');
  await frames(page);
  expect(await page.evaluate(() => CSS.highlights.size)).toBe(0);
  await root.locator('[data-editor-ui-find-open]').click();
  await frames(page);
  await call(page, 'replace', id, documents.cats);
  await frames(page);
  expect(await page.evaluate(() => CSS.highlights.size)).toBe(0);
  expect((await call(page, 'read', id)).find.count).toBe('0');
});

test('OSR-425 native highlights follow autoscroll before a block drag ends', async ({page}) => {
  const {id} = await mount(page, manyHits('cat'), {locale:'en', scroll:true, drag:true});
  const root = page.locator('#'+id);
  const editor = root.locator('.ui-fixture-editor');
  await call(page, 'selectRange', id, 0, 0);
  await root.locator('[data-editor-ui-find-open]').click();
  await root.getByRole('searchbox').fill('cat');
  await editor.focus();
  await frames(page);
  const before = await call(page, 'read', id);
  const handle = root.locator('[data-editor-ui-control=drag]');
  await handle.hover();
  const box = await editor.boundingBox();
  await page.mouse.down();
  try {
    await page.mouse.move(box.x+100, box.y+box.height-10, {steps:4});
    await expect.poll(() => editor.evaluate(host => host.scrollTop / host.clientHeight),
      {timeout:8000}).toBeGreaterThan(5);
    expect(await call(page, 'resources', id)).toMatchObject({dragGestures:1, pointerCaptures:1});
    const painted = await root.evaluate(wrapper => {
      const find = wrapper.querySelector('[data-editor-ui-find]');
      const host = wrapper.querySelector('.ui-fixture-editor');
      const middle = host.getBoundingClientRect().top + host.clientHeight/2;
      const row = [...host.querySelectorAll('p')].find(p => p.getBoundingClientRect().top >= middle);
      return [...CSS.highlights.get(find.dataset.highlightMatch)].filter(r => row.contains(r.startContainer)).length;
    });
    expect(painted).toBe(16);
  } finally {
    await page.keyboard.press('Escape');
    await page.mouse.up();
  }
  expect(await call(page, 'read', id)).toMatchObject({
    canonical:before.canonical, selection:before.selection, history:before.history, find:{count:'4096'},
  });
});

test('OSR-425 fallback measures nearby blocks after scrolling and clears on a chapter switch', async ({page}) => {
  await page.evaluate(() => Object.defineProperty(window, 'Highlight', {configurable:true, value:undefined}));
  const {id} = await mount(page, manyHits('cat'), {locale:'en', chapterShell:true, scroll:true});
  const root = page.locator('#'+id);
  await root.locator('[data-editor-ui-find-open]').click();
  await root.getByRole('searchbox').fill('cat');
  await frames(page);
  const {reads, marks, aligned} = await root.locator('.ui-fixture-editor').evaluate(async host => {
    const original = Range.prototype.getClientRects;
    let reads = 0;
    Range.prototype.getClientRects = function () { reads++; return original.call(this); };
    try {
      const row = host.querySelectorAll('p')[120];
      host.scrollTop += row.getBoundingClientRect().top - host.getBoundingClientRect().top - 160;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const range = document.createRange();
      const node = document.createTreeWalker(row, NodeFilter.SHOW_TEXT).nextNode();
      range.setStart(node, 0);
      range.setEnd(node, 3);
      const hit = range.getBoundingClientRect();
      const marks = [...document.querySelectorAll('[data-editor-ui-find-mark]')];
      return {reads, marks:marks.length, aligned:marks.some(mark => {
        const box = mark.getBoundingClientRect();
        return Math.abs(box.top-hit.top) <= 1 && Math.abs(box.left-hit.left) <= 1;
      })};
    } finally { Range.prototype.getClientRects = original; }
  });
  expect(aligned).toBe(true);
  expect(reads).toBeGreaterThanOrEqual(marks);
  expect(reads).toBeLessThan(2048);
  await expect(page.locator('[data-editor-ui-find-mark=current]')).toHaveCount(0);
  await call(page, 'replace', id, documents.cats);
  await frames(page);
  await expect(page.locator('[data-editor-ui-find-layer]')).toHaveCount(0);
  expect((await call(page, 'read', id)).find.open).toBe(false);
});

const prefixChapter = (rows, word = 'кот') => prose(Array.from({length:rows}, () =>
  paragraph(word+' '+'лето лес река '.repeat(33))));

test('OSR-426 a dense prefix keeps an exact count without touching every DOM range or static label', async ({page}) => {
  const {id} = await mount(page, prefixChapter(600), {locale:'en', scroll:true});
  const root = page.locator('#'+id);
  await root.locator('[data-editor-ui-find-open]').click();
  const input = root.getByRole('searchbox');
  await input.focus();
  await frames(page);
  const monitor = await root.evaluateHandle(wrapper => {
    const host = wrapper.querySelector('.ui-fixture-editor');
    const bar = wrapper.querySelector('[data-editor-ui-find-bar]');
    const changes = [];
    const observer = new MutationObserver(records => changes.push(...records));
    for (const button of bar.querySelectorAll('button')) observer.observe(button, {childList:true, subtree:true});
    const counts = {start:0, end:0};
    const {setStart, setEnd} = Range.prototype;
    Range.prototype.setStart = function (node, offset) {
      if (host.contains(node)) counts.start++;
      return setStart.call(this, node, offset);
    };
    Range.prototype.setEnd = function (node, offset) {
      if (host.contains(node)) counts.end++;
      return setEnd.call(this, node, offset);
    };
    return () => {
      Object.assign(Range.prototype, {setStart, setEnd});
      observer.disconnect();
      return {...counts, labels:changes.length};
    };
  });
  await page.keyboard.insertText('к');
  await frames(page);
  const writes = await monitor.evaluate(stop => stop());
  await monitor.dispose();
  await expect(root.locator('[data-editor-ui-find-count]')).toHaveText('1 of 20400');
  expect(writes.labels).toBe(0);
  expect(writes.start).toBeGreaterThan(0);
  expect(writes.start).toBeLessThan(2040);
  expect(writes.end).toBe(writes.start);
  await input.press('Shift+Enter');
  await frames(page);
  await expect(root.locator('[data-editor-ui-find-count]')).toHaveText('20400 of 20400');
  const tail = await root.evaluate(wrapper => {
    const find = wrapper.querySelector('[data-editor-ui-find]');
    const last = wrapper.querySelector('.ui-fixture-editor p:last-child');
    const [range] = CSS.highlights.get(find.dataset.highlightCurrent);
    return last.contains(range.startContainer) && range.startOffset === last.textContent.lastIndexOf('к');
  });
  expect(tail).toBe(true);
  await page.keyboard.insertText('о');
  await page.keyboard.insertText('т');
  await expect(root.locator('[data-editor-ui-find-count]')).toHaveText('1 of 600');
  await input.press('Backspace');
  await input.press('Backspace');
  await expect(root.locator('[data-editor-ui-find-count]')).toHaveText('1 of 20400');
  await input.press('Escape');
  await frames(page);
  expect(await page.evaluate(() => CSS.highlights.size)).toBe(0);
});

test('OSR-426 same-task navigation and replace use only the newest query and chapter', async ({page}) => {
  const host = await openReplacement(page, prefixChapter(100), 'к', 'пёс', chapterShell);
  const root = page.locator('#'+host.id);
  const snapshots = await root.evaluate(wrapper => {
    const find = wrapper.querySelector('[data-editor-ui-find]');
    const field = find.querySelector('[data-editor-ui-find-input]');
    const status = () => ({
      count:find.dataset.count, index:find.dataset.index,
      text:[...CSS.highlights.get(find.dataset.highlightCurrent)].map(r => r.toString()),
      preview:find.querySelector('[data-editor-ui-find-preview]').textContent,
    });
    const type = value => {
      field.value = value;
      field.dispatchEvent(new Event('input', {bubbles:true}));
    };
    const enter = shiftKey => field.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', shiftKey, bubbles:true}));
    const steps = [status()];
    type('ко');
    enter(true);
    steps.push(status());
    type('к');
    type('кот');
    enter(false);
    steps.push(status());
    find.querySelector('[data-editor-ui-find-replace-all]').click();
    return steps;
  });
  const state = (count, index, word) => ({
    count:String(count), index:String(index), text:[word],
    preview:count+' to change · 0 protected · 0 unchanged · 100 text nodes',
  });
  expect(snapshots).toEqual([state(3400,1,'к'), state(100,100,'ко'), state(100,2,'кот')]);
  const replaced = await host.read();
  expect(JSON.parse(replaced.canonical)).toEqual(prefixChapter(100,'пёс'));
  expect(replaced.history.undo_entries).toBe('1');
  await call(page, 'history', host.id, 'undo');
  expect((await host.read()).canonical).toBe(host.canonical);
  await root.evaluate((wrapper, {id, next}) => {
    const input = wrapper.querySelector('[data-editor-ui-find-input]');
    input.value = 'к';
    input.dispatchEvent(new Event('input', {bubbles:true}));
    return window.findHost.replace(id, next);
  }, {id:host.id, next:documents.cats});
  expect((await host.read()).find).toMatchObject({open:false, input:'', count:'0'});
  expect(await page.evaluate(() => CSS.highlights.size)).toBe(0);
});

test('OSR-426 a newer query during host viewport measurement retires the old fallback layer', async ({page}) => {
  await page.evaluate(() => Object.defineProperty(window, 'Highlight', {configurable:true, value:undefined}));
  const {id} = await mount(page, prefixChapter(30), {...chapterShell, scroll:true});
  const root = page.locator('#'+id);
  await root.locator('[data-editor-ui-find-open]').click();
  await root.evaluate((wrapper, id) => {
    const input = wrapper.querySelector('[data-editor-ui-find-input]');
    window.findHost.onViewport(id, () => {
      if (input.value !== 'к') return;
      input.value = 'кот';
      input.dispatchEvent(new Event('input', {bubbles:true}));
    });
  }, id);
  const input = root.getByRole('searchbox');
  await input.fill('к');
  await frames(page);
  await expect(input).toHaveValue('кот');
  await expect(root.locator('[data-editor-ui-find-count]')).toHaveText('1 of 30');
  expect(await page.locator('[data-editor-ui-find-layer]').count()).toBe(1);
  await input.press('Escape');
  await frames(page);
  await expect(page.locator('[data-editor-ui-find-layer]')).toHaveCount(0);
});

for (const navigate of [false, true]) {
  test(`OSR-426 settling a queued replacement respects a newer ${navigate ? 'navigation' : 'query'}`, async ({page}) => {
    const original = navigate ? 'cat cat cat' : 'fox cat fox';
    const host = await openReplacement(page, prose([paragraph(original)]), 'cat', 'dog');
    await host.one.evaluate((button, {id, navigate}) => {
      const field = document.querySelector('#'+id+' [data-editor-ui-find-input]');
      window.findHost.deferNextCommand(id);
      button.click();
      if (navigate) field.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', shiftKey:true, bubbles:true}));
      else {
        field.value = 'fox';
        field.dispatchEvent(new Event('input', {bubbles:true}));
      }
    }, {id:host.id, navigate});
    await expect.poll(async () => (await host.read()).history.undo_entries).toBe('1');
    const after = await host.read();
    expect(JSON.parse(after.canonical)).toEqual(prose([paragraph(original.replace('cat','dog'))]));
    expect(after.find).toMatchObject({
      input:navigate ? 'cat' : 'fox', count:'2', index:navigate ? '2' : '1', resultText:'',
    });
    await expect(page.locator('#'+host.id+' [data-editor-ui-find-preview]'))
      .toHaveText('2 to change · 0 protected · 0 unchanged · 1 text node');
  });
}

test('OSR-385 reuses live ranges while open and releases them on close and chapter change', async ({ page }) => {
  const { id } = await mount(page, documents.cats, { locale: 'en' });
  const root = page.locator('#' + id);
  const open = root.locator('[data-editor-ui-find-open]');
  const input = root.locator('[data-editor-ui-find-input]');
  const save = () => root.evaluate(wrapper => {
    const find = wrapper.querySelector('[data-editor-ui-find]');
    const next = ['highlightCurrent', 'highlightMatch'].flatMap(key => [...CSS.highlights.get(find.dataset[key])]);
    const shared = next.filter(range => window.lastFindRanges?.includes(range)).length;
    window.lastFindRanges = next;
    return { shared, text: next.map(range => range.toString()) };
  });
  await open.click();
  await input.fill('кот');
  expect(await save()).toEqual({ shared: 0, text: ['кот', 'кот'] });
  await input.press('Enter');
  expect(await save()).toEqual({ shared: 2, text: ['кот', 'кот'] });
  await input.fill('от');
  expect(await save()).toEqual({ shared: 2, text: ['от', 'от'] });
  await input.press('Escape');
  await open.click();
  expect(await save()).toEqual({ shared: 0, text: ['от', 'от'] });
  await call(page, 'replace', id, prose([paragraph('Вот ОТ')]));
  await frames(page);
  expect(await save()).toEqual({ shared: 0, text: ['от', 'ОТ'] });
});

const chapterShell = { locale: 'en', chapterShell: true };
test('OSR-407 aligns fallback marks after an in-flow panel or title grows without scrolling', async ({ page }) => {
  await page.evaluate(() => Object.defineProperty(window, 'Highlight', { configurable: true, value: undefined }));
  const { id } = await mount(page, prose([paragraph('start'), paragraph('needle'), paragraph('end')]), chapterShell);
  const shell = page.locator('#' + id);
  await shell.evaluate(wrapper => {
    wrapper.style.cssText = 'height:560px;overflow:auto;overflow-anchor:none';
    wrapper.querySelector('header').style.position = 'sticky';
  });
  await shell.locator('[data-editor-ui-find-open]').click();
  await shell.getByRole('searchbox').fill('needle');
  const aligned = async () => {
    await frames(page);
    await frames(page);
    const offset = await shell.evaluate(wrapper => {
      const range = document.createRange();
      range.selectNodeContents(wrapper.querySelector('.ui-fixture-editor p:nth-of-type(2)'));
      const mark = document.querySelector('[data-editor-ui-find-mark=current]');
      return mark.getBoundingClientRect().top - range.getBoundingClientRect().top;
    });
    expect(Math.abs(offset)).toBeLessThanOrEqual(1);
  };
  await aligned();
  await shell.locator('[data-editor-ui-find-bar]').evaluate(bar => { bar.style.paddingBottom = '32px'; });
  await aligned();
  await shell.locator('header > div').first().evaluate((title, id) => {
    title.style.height = '72px';
    window.findHost.refresh(id);
  }, id);
  await aligned();
});

test('OSR-407 keeps the host viewport callback out of a replacement in the same task', async ({ page }) => {
  const host = await openReplacement(page, prose([paragraph('cat')]), 'cat', 'dog', chapterShell);
  await frames(page);
  const calls = await host.one.evaluate((button, id) => {
    let count = 0;
    window.findHost.onViewport(id, () => count++);
    window.findHost.refresh(id);
    button.click();
    return count;
  }, host.id);
  expect(calls).toBe(0);
  await expect.poll(async () => (await host.read()).history.undo_entries).toBe('1');
});

test('OSR-407 allows the host to dispose the UI during a pending refresh', async ({ page }) => {
  const host = await openReplacement(page, prose([paragraph('cat'), paragraph('text '.repeat(500))]), 'cat', 'dog', chapterShell);
  const { canonical, revision, history } = await host.read();
  await page.evaluate(id => {
    window.findHost.onViewport(id, ui => ui.destroy());
    window.findHost.refresh(id);
  }, host.id);
  await expect(host.one).toHaveCount(0);
  expect(await host.read()).toMatchObject({ canonical, revision, history, find: null });
  expect((await call(page, 'resources', host.id)).animationFrames).toBe(0);
});

test('OSR-407 lets the reader scroll away while the host collapses its header', async ({ page }) => {
  const { id } = await mount(page, prose([paragraph('hit'), paragraph('text '.repeat(5000))]), chapterShell);
  const shell = page.locator('#' + id);
  await shell.locator('[data-editor-ui-find-open]').click();
  await shell.getByRole('searchbox').fill('hit');
  await frames(page);
  const position = await shell.locator('header > div').first().evaluate((title, id) => {
    window.scrollBy(0, 1200);
    title.hidden = true;
    window.findHost.refresh(id);
    return window.scrollY;
  }, id);
  expect(position).toBeGreaterThan(800);
  await frames(page);
  expect(await page.evaluate(() => window.scrollY)).toBe(position);
});

test('OSR-407 remeasures a wrapped Find bar without moving focus or switching matches', async ({ page }) => {
  await page.setViewportSize({ width: 550, height: 680 });
  const { id } = await mount(page, prose([
    paragraph('chapter '.repeat(240)), paragraph('hit'), paragraph('word '.repeat(500)), paragraph('HIT'),
  ]), chapterShell);
  const shell = page.locator('#' + id);
  const input = shell.getByRole('searchbox');
  await shell.locator('#' + id + '-editor').focus();
  await page.keyboard.press('Control+f');
  await input.fill('hit');
  await frames(page);
  await input.press('Enter');
  await frames(page);
  await input.press('Shift+Enter');
  await frames(page);
  const gap = () => shell.evaluate(root => {
    const word = root.querySelector('.ui-fixture-editor p:nth-of-type(2)');
    const range = document.createRange();
    range.selectNodeContents(word);
    return range.getBoundingClientRect().top - root.querySelector('header').getBoundingClientRect().bottom;
  });
  expect(await gap()).toBeGreaterThanOrEqual(-1);
  expect(await gap()).toBeLessThan(48);
  const replace = shell.locator('[data-editor-ui-find-replace]');
  await replace.focus();
  await shell.locator('[data-editor-ui-find-bar]').evaluate(bar => { bar.style.paddingBottom = '56px'; });
  await expect.poll(gap).toBeGreaterThanOrEqual(-1);
  await expect(replace).toBeFocused();
  await expect(shell.locator('[data-editor-ui-find-count]')).toHaveText('1 of 2');
  // A title outside the observed slots can change height independently.
  await shell.locator('header > div').first().evaluate((title, id) => {
    title.style.height = '104px';
    window.findHost.refresh(id);
    // A browser may deliver a scroll anchoring event before the refresh frame.
    window.dispatchEvent(new Event('scroll'));
  }, id);
  await frames(page);
  expect(await gap()).toBeGreaterThanOrEqual(-1);
  await expect(replace).toBeFocused();
  await expect(shell.locator('[data-editor-ui-find-count]')).toHaveText('1 of 2');
});

for (const scroll of [false, true]) {
  test(`OSR-407 keeps the same line visible after window resize (scroll: ${scroll})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    if (scroll) await page.evaluate(() => Object.defineProperty(window, 'Highlight', { configurable: true, value: undefined }));
    const source = prose([paragraph('hit ' + 'word '.repeat(660) + 'HIT ' + 'text '.repeat(640))]);
    const { id } = await mount(page, source, { ...chapterShell, scroll });
    const shell = page.locator('#' + id);
    const editor = page.locator('#' + id + '-editor');
    const input = shell.getByRole('searchbox');
    await shell.locator('header > div').first().evaluate(title => { title.style.width = '40vw'; });
    await editor.focus();
    await page.keyboard.press('Control+f');
    await input.fill('hit');
    await frames(page);
    await input.press('Enter');
    const before = await call(page, 'read', id);
    expect(before.find.countText).toBe('2 of 2');
    const geometry = () => editor.evaluate(element => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode()) && !node.data.includes('HIT')) {}
      const offset = node.data.indexOf('HIT');
      const range = document.createRange();
      range.setStart(node, offset);
      range.setEnd(node, offset + 3);
      const line = range.getBoundingClientRect();
      const header = element.parentElement.querySelector('header').getBoundingClientRect();
      const box = element.getBoundingClientRect();
      const top = Math.max(header.bottom, box.top);
      const bottom = Math.min(window.innerHeight - 36, box.bottom);
      const mark = document.querySelector('[data-editor-ui-find-mark=current]')?.getBoundingClientRect();
      return { top, bottom, y: line.top, end: line.bottom, mark: mark?.top };
    });
    const visible = async () => {
      await frames(page);
      const { top, bottom, y, end, mark } = await geometry();
      expect(y).toBeGreaterThanOrEqual(top - 1);
      expect(end).toBeLessThanOrEqual(bottom + 1);
      if (scroll) expect(Math.abs(mark - y)).toBeLessThanOrEqual(1);
      await expect(input).toBeFocused();
      await expect(shell.locator('[data-editor-ui-find-count]')).toHaveText('2 of 2');
    };
    await visible();
    const height = scroll ? 490 : 665;
    expect((await geometry()).end).toBeGreaterThan(height - 36);
    await page.setViewportSize({ width: 1440, height });
    await visible();
    await page.setViewportSize({ width: 390, height: 844 });
    await visible();
    await page.setViewportSize({ width: 390, height: 609 });
    await visible();
    const narrow = await geometry();
    await page.setViewportSize({ width: 550, height: 609 });
    await visible();
    expect((await geometry()).top).toBeLessThan(narrow.top);
    const { canonical, history, revision, selection } = before;
    expect(await call(page, 'read', id)).toMatchObject({ canonical, history, revision, selection });

    // Scrolling away is deliberate. A later resize must not undo it.
    const position = () => editor.evaluate(node => [scrollY, node.scrollTop]);
    await editor.evaluate((node, id) => {
      node.scrollTop = 0;
      window.scrollTo(0, 0);
      window.findHost.refresh(id);
    }, id);
    await frames(page);
    expect(await position()).toEqual([0, 0]);
    await page.setViewportSize({ width: 550, height: 649 });
    await frames(page);
    expect(await position()).toEqual([0, 0]);
    await input.press('Enter');
    await frames(page);
    await input.press('Enter');
    await visible();
    await input.press('Escape');
    await frames(page);
    await editor.evaluate(node => { node.scrollTop = 0; window.scrollTo(0, 0); });
    await page.keyboard.press('Control+f');
    await expect(input).toBeFocused();
    await page.setViewportSize({ width: 550, height: 600 });
    await frames(page);
    expect(await position()).toEqual([0, 0]);
  });
}

for (const scroll of [false, true]) {
  test(`OSR-384 chapter shell keeps the author's place until navigation (scroll: ${scroll})`, async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 840 });
    const source = prose(Array.from({ length: 300 }, (_, index) => paragraph(
      (index === 30 ? 'needle' : index === 270 ? 'NEEDLE' : 'chapter') + ' word'.repeat(99),
    )));
    const { id } = await mount(page, source, { ...chapterShell, scroll });
    const shell = page.locator('#' + id);
    const editor = page.locator('#' + id + '-editor');
    const input = shell.getByRole('searchbox', { name: 'Find in chapter' });
    const header = shell.locator('header');
    const title = header.getByText('Название книги для проверки');
    const line = async word => {
      await frames(page);
      const [top, bottom] = await editor.evaluate((element, word) => {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode()) && !node.data.startsWith(word)) {}
        const range = document.createRange();
        range.setStart(node, 0);
        range.setEnd(node, word.length);
        const rect = range.getBoundingClientRect();
        return [rect.top, rect.bottom];
      }, word);
      const box = await header.boundingBox();
      const surface = await editor.boundingBox();
      expect(top).toBeGreaterThanOrEqual(Math.max(box.y + box.height, surface.y) - 1);
      expect(bottom).toBeLessThanOrEqual(Math.min(804, surface.y + surface.height) + 1);
    };
    const place = () => editor.evaluate(element => [scrollY, element.scrollTop, element.getBoundingClientRect().top]);
    await editor.focus();
    await page.keyboard.press('Control+f');
    await expect(input).toBeFocused();
    await input.fill('needle');
    await line('needle');
    await page.keyboard.press('Escape');
    await expect(editor).toBeFocused();
    await editor.evaluate((element, scroll) => {
      if (scroll) element.scrollTop = element.scrollHeight / 2;
      else window.scrollTo(0, document.documentElement.scrollHeight / 2);
    }, scroll);
    await frames(page);
    const middle = await place();
    expect(middle[scroll ? 1 : 0]).toBeGreaterThan(5000);
    await page.keyboard.press('Control+f');
    await frames(page);
    await expect(input).toHaveValue('needle');
    await expect(input).toBeFocused();
    expect(await place()).toEqual(middle);
    await page.keyboard.press('Enter');
    await line('NEEDLE');
    expect((await title.boundingBox()).height).toBe(24);
    await title.evaluate(node => { node.style.width = '16ch'; });
    expect((await title.boundingBox()).height).toBe(48);
    await page.keyboard.press('Shift+Enter');
    await line('needle');
    await expect(input).toBeFocused();
    expect(await call(page, 'document', id)).toEqual(source);
  });
}

test('OSR-384 writing resumes without losing focus, history, composition or the query', async ({ page, browserName }) => {
  const { id } = await mount(page, prose([paragraph('cat')]), chapterShell);
  const shell = page.locator('#' + id);
  const editor = page.locator('#' + id + '-editor');
  const input = shell.getByRole('searchbox', { name: 'Find in chapter' });
  const doc = async () => (await call(page, 'document', id)).content[0].content[0].text;
  const listeners = async () => (await call(page, 'resources', id)).listeners;
  const idle = await listeners();
  const resume = async () => {
    await editor.focus();
    await page.keyboard.press('Control+f');
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('cat');
    await editor.focus();
    await page.keyboard.press('End');
    await frames(page);
  };
  await editor.focus();
  await page.keyboard.press('Control+f');
  await input.fill('cat');
  await page.keyboard.press('Escape');
  await resume();
  await page.keyboard.type('s');
  await expect(input).toBeHidden();
  await expect(editor).toBeFocused();
  expect(await listeners()).toBe(idle);
  await expect.poll(doc).toBe('cats');
  await page.keyboard.press('Control+z');
  await expect.poll(doc).toBe('cat');
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(doc).toBe('cats');
  await expect(editor).toBeFocused();
  await resume();
  if (browserName === 'chromium') {
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send('Input.imeSetComposition', { text: '猫', selectionStart: 1, selectionEnd: 1 });
      await cdp.send('Input.insertText', { text: '猫' });
    } finally { await cdp.detach(); }
  } else {
    // Controlled composition in engines without the Chromium input protocol.
    await editor.evaluate(element => {
      const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode();
      const data = '猫';
      const init = { bubbles: true, inputType: 'insertCompositionText', data, isComposing: true };
      element.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
      element.dispatchEvent(new InputEvent('beforeinput', init));
      text.appendData(data);
      document.getSelection().setBaseAndExtent(text, text.length, text, text.length);
      element.dispatchEvent(new InputEvent('input', init));
      element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data }));
    });
  }
  await expect(input).toBeHidden();
  await expect(editor).toBeFocused();
  await expect.poll(doc).toBe('cats猫');
  expect(await listeners()).toBe(idle);
  await resume();
  await page.keyboard.press('Backspace');
  await expect(input).toBeHidden();
  await expect(editor).toBeFocused();
  await expect.poll(doc).toBe('cats');
  expect(await listeners()).toBe(idle);
  await resume();
  await call(page, 'replace', id, prose([paragraph('new cat')]));
  await frames(page);
  await expect(input).toBeHidden();
  expect(await listeners()).toBe(idle);
  expect(await doc()).toBe('new cat');
  await editor.focus();
  await page.keyboard.press('Control+f');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('');
});

test('OSR-384 an in-flow sticky header inside a scrollport preserves text on reopen', async ({ page }) => {
  const source = prose(Array.from({ length: 100 }, (_, i) => paragraph(i ? 'page text' : 'needle')));
  const { id } = await mount(page, source, chapterShell);
  const shell = page.locator('#' + id);
  const editor = page.locator('#' + id + '-editor');
  const input = shell.getByRole('searchbox', { name: 'Find in chapter' });
  await shell.evaluate(wrapper => {
    wrapper.style.cssText = 'height:560px;overflow:auto;overflow-anchor:none';
    wrapper.querySelector('header').style.position = 'sticky';
  });
  await editor.focus();
  await page.keyboard.press('Control+f');
  await input.fill('needle');
  await page.keyboard.press('Escape');
  await expect(editor).toBeFocused();
  await shell.evaluate(wrapper => { wrapper.scrollTop = 1800; });
  await frames(page);
  const top = () => editor.evaluate(element => element.getBoundingClientRect().top);
  const before = await top();
  expect(before).toBeLessThan(-1000);
  await page.keyboard.press('Control+f');
  await frames(page);
  expect(Math.abs(await top() - before)).toBeLessThanOrEqual(1);
  await expect(input).toBeFocused();
  await page.keyboard.press('Escape');
  await call(page, 'replace', id, prose([paragraph('elsewhere')]));
  await editor.focus();
  await page.keyboard.press('Control+f');
  await expect(input).toHaveValue('');
});

const summary391 = (page, host) => page.locator('#'+host.id+' [data-editor-ui-find-preview]');

for (const nodes of [255, 256, 257, 1]) {
  test(`OSR-391 forecast and actual replacement count for ${nodes} text nodes`, async ({page}) => {
    const perNode = nodes === 1 ? 1500 : 2;
    const matches = nodes * perNode;
    const chapter = word => prose(Array.from({length:nodes}, () => paragraph(Array(perNode).fill(word).join(' '))));
    const host = await openReplacement(page, chapter('cat'), 'cat', 'dog');
    const summary = summary391(page, host);
    await expect(summary).toBeVisible();
    const forecast = `${matches} to change · 0 protected · 0 unchanged · ${nodes} text node${nodes === 1 ? '' : 's'}`;
    await expect(summary).toHaveText(nodes > 256 ? forecast+'. Limit 256. Replace all unavailable.' : forecast);
    await expect(host.all).toHaveAccessibleDescription(await summary.innerText());
    const before = await host.read();
    expect(before.canonical).toBe(host.canonical);
    expect(before.history).toEqual(host.history);
    expect(before.selection).toEqual(host.selection);
    await host.all.click();
    const after = await host.read();
    if (nodes > 256) {
      expect(after.find.resultText).toContain('256 text nodes');
      expect(after.canonical).toBe(host.canonical);
      expect(after.history).toEqual(host.history);
      expect(after.revision).toBe(before.revision);
    } else {
      expect(after.find.resultText).toBe('Replaced '+matches);
      expect(JSON.parse(after.canonical)).toEqual(chapter('dog'));
      expect(after.history.undo_entries).toBe('1');
      await page.keyboard.press('Control+z');
      expect((await host.read()).canonical).toBe(host.canonical);
      await expect(summary).toHaveText(forecast);
    }
  });
}

test('OSR-391 forecasts protected and unchanged hits, formatting and native refusals in both languages', async ({page}) => {
  const id = '550e8400-e29b-41d4-a716-446655440006';
  const source = prose([
    paragraph([text('Ca'),text('t',[{type:'strong'}])]), paragraph('cat'),
    paragraph([text('cat',[{type:'reference_link',attrs:{reference_entity_id:id}}])]),
    paragraph('x x\u0301 x'),
  ]);
  const host = await openReplacement(page, source, 'cat', 'cat', {references:[{id,status:'exists'}]});
  const summary = summary391(page, host);
  const root = page.locator('#'+host.id);
  await expect(summary).toHaveText('1 to change · 1 protected · 1 unchanged · 2 text nodes');
  await root.getByRole('button',{name:'Case: ignore'}).click();
  await expect(summary).toHaveText('No changes · 1 protected · 1 unchanged');
  await call(page,'setLocale',host.id,'ru');
  await expect(summary).toHaveText('Без изменений · Защищено 1 · Уже совпадает 1');
  await root.locator('[data-editor-ui-find-replace]').fill('dog');
  await expect(summary).toHaveText('Будет заменено 1 · Защищено 1 · Уже совпадает 0 · Текстовых узлов 1');
  await host.all.click();
  expect((await host.read()).find.resultText).toBe('Заменено 1. Пропущено 1');
  await page.keyboard.press('Control+z');
  expect((await host.read()).canonical).toBe(host.canonical);
  await root.locator('[data-editor-ui-find-input]').fill('x');
  await expect(summary).toContainText('Массовая замена недоступна');
  await host.all.click();
  expect((await host.read()).canonical).toBe(host.canonical);
});

for (const change of ['revision','query','replacement','chapter']) {
  test(`OSR-391 a held Replace all cannot confirm a new ${change}`, async ({page}) => {
    const host = await openReplacement(page, prose([paragraph('cat fox fox')]),'cat','dog');
    const summary = summary391(page,host);
    await expect(summary).toContainText('1 to change');
    await host.all.hover();
    await page.mouse.down();
    if (change === 'revision') {
      await call(page,'selectRange',host.id,0,0);
      await call(page,'command',host.id,{kind:'insert_text',text:'cat '});
    } else if (change === 'chapter') {
      await call(page,'replace',host.id,prose([paragraph('cat cat')]));
    } else {
      const field = change === 'query' ? 'input' : 'replace';
      await page.locator('#'+host.id+' [data-editor-ui-find-'+field+']').fill(change === 'query' ? 'fox' : 'wolf');
    }
    const before = await host.read();
    await expect(summary).toContainText(change === 'replacement' ? '1 to change' : '2 to change');
    await page.mouse.up();
    const untouched = await host.read();
    expect(untouched.canonical).toBe(before.canonical);
    expect(untouched.history).toEqual(before.history);
    expect(untouched.revision).toBe(before.revision);
    await host.all.click();
    expect((await host.read()).find.resultText).toBe(change === 'replacement' ? 'Replaced 1' : 'Replaced 2');
  });
}

test('OSR-391 release of Space cannot apply a preview superseded by a revision', async ({page}) => {
  const host = await openReplacement(page,prose([paragraph('cat')]),'cat','dog');
  await host.all.focus();
  await page.keyboard.down('Space');
  await call(page,'selectRange',host.id,0,0);
  await call(page,'command',host.id,{kind:'insert_text',text:'cat '});
  await expect(summary391(page,host)).toContainText('2 to change');
  await expect(host.all).toBeFocused();
  await page.keyboard.up('Space');
  expect(leaves((await host.read()).canonical)[0].text).toBe('cat cat');
  await host.all.press('Space');
  expect(leaves((await host.read()).canonical)[0].text).toBe('dog dog');
});

test('OSR-391 ordinary Find waits to preview deletion until Replace all is targeted', async ({ page }) => {
  const host = await mount(page, prose([paragraph('cat and cat')]), { locale: 'en' });
  const root = page.locator('#' + host.id);
  await root.locator('[data-editor-ui-find-open]').click();
  await root.locator('[data-editor-ui-find-input]').fill('cat');
  const summary = summary391(page, host);
  await expect(summary).toBeEmpty();
  const all = root.locator('[data-editor-ui-find-replace-all]');
  await all.hover();
  await expect(summary).toHaveText('2 to change · 0 protected · 0 unchanged · 1 text node');
  expect((await call(page, 'read', host.id)).history).toEqual(host.history);
  await all.click();
  const result = await call(page, 'read', host.id);
  expect(result.find.resultText).toBe('Replaced 2');
  expect(leaves(result.canonical)[0].text).toBe(' and ');
});

test('OSR-391 Enter auto-repeat cannot confirm a new preview', async ({ page }) => {
  const host = await openReplacement(page, prose([paragraph('a')]), 'a', 'aa');
  await host.all.focus();
  await page.keyboard.down('Enter');
  await expect(summary391(page, host)).toContainText('2 to change');
  await expect(host.all).toBeFocused();
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await frames(page);
  const once = await host.read();
  expect(leaves(once.canonical)[0].text).toBe('aa');
  expect(once.history.undo_entries).toBe('1');
  await host.all.press('Enter');
  const twice = await host.read();
  expect(leaves(twice.canonical)[0].text).toBe('aaaa');
  expect(twice.history.undo_entries).toBe('2');
});

for (const profile of ['1.0.0', '1.1.0']) {
  const entity = '550e8400-e29b-41d4-a716-446655440006';
  const linked = value => text(value, [{ type: 'reference_link', attrs: { reference_entity_id: entity } }]);
  const options = () => ({
    locale: 'ru', references: [{ id: entity, status: 'exists' }],
    captionRegistry: profile === '1.1.0' ? readFileSync('packages/kwdj/dist/registry-1.1.json', 'utf8') : undefined,
  });
  const field = (page, host) => page.locator('#' + host.id + ' [data-editor-ui-find-replace]');

  test(`OSR-392 KWDJ ${profile} skips a link once and only the next Enter edits`, async ({ page }) => {
    const source = prose([paragraph([linked('кот'), text(' кот')])]);
    const host = await openReplacement(page, source, 'кот', 'пёс', options());
    const before = await host.read();
    const replacement = field(page, host);
    await expect(replacement).toBeFocused();
    await page.keyboard.down('Enter');
    await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    const skipped = await host.read();
    expect(skipped.find.countText).toBe('2 из 2');
    expect(skipped.find.resultText).toBe('Пропущено 1');
    expect(skipped.canonical).toBe(before.canonical);
    expect(skipped.history).toEqual(before.history);
    expect(skipped.selection).toEqual(before.selection);
    expect(skipped.revision).toBe(before.revision);
    await expect(replacement).toBeFocused();
    for (const [key, position] of [['Shift+Enter', '1'], ['F3', '2'], ['Shift+F3', '1'], ['Enter', '2']]) {
      await page.keyboard.press(key);
      const next = await host.read();
      expect(next.find.index).toBe(position);
      expect(next.revision).toBe(before.revision);
      await expect(replacement).toBeFocused();
    }
    await page.keyboard.press('Enter');
    const after = await host.read();
    expect(JSON.parse(after.canonical)).toEqual(prose([paragraph([linked('кот'), text(' пёс')])]));
    expect(after.find.resultText).toBe('Заменено 1');
    expect(after.find.countText).toBe('1 из 1');
    expect(after.history.undo_entries).toBe('1');
    await page.keyboard.press('Enter');
    const only = await host.read();
    expect(only.find.resultText).toBe('Пропущено 1');
    expect(only.history).toEqual(after.history);
    expect(only.revision).toBe(after.revision);
    await page.keyboard.press('Control+z');
    expect((await host.read()).canonical).toBe(host.canonical);
  });

  test(`OSR-392 KWDJ ${profile} stops after a full protected circuit and keeps manual navigation`, async ({ page }) => {
    const host = await openReplacement(page, prose([paragraph([linked('кот кот кот')])]), 'кот', 'пёс', options());
    const before = await host.read();
    await page.keyboard.press('F3');
    for (const index of ['3', '1', '2', '2', '2']) {
      await page.keyboard.press('Enter');
      const after = await host.read();
      expect(after.find.index).toBe(index);
      expect(after.find.count).toBe('3');
      expect(after.find.resultText).toBe('Пропущено 1');
      expect(after.revision).toBe(before.revision);
      expect(after.history).toEqual(before.history);
      await expect(field(page, host)).toBeFocused();
    }
    await page.keyboard.press('Shift+Enter');
    expect((await host.read()).find.index).toBe('1');
    await host.one.click();
    expect((await host.read()).find.index).toBe('2');
    await host.all.click();
    const all = await host.read();
    expect(all.find.index).toBe('2');
    expect(all.find.resultText).toBe('Пропущено 3');
    expect(all.revision).toBe(before.revision);
    expect(all.history).toEqual(before.history);
    expect(all.canonical).toBe(before.canonical);
  });

  test(`OSR-392 KWDJ ${profile} a partially protected match advances just once via Replace`, async ({ page }) => {
    const source = prose([paragraph([text('к'), linked('от'), text(' '), linked('кот'), text(' кот')])]);
    const host = await openReplacement(page, source, 'кот', 'пёс', { ...options(), locale: 'en' });
    await host.one.focus();
    await page.keyboard.down('Enter');
    await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    const first = await host.read();
    expect(first.find.countText).toBe('2 of 3');
    expect(first.find.resultText).toBe('Skipped 1');
    await host.one.click();
    const second = await host.read();
    await expect(field(page, host)).toBeFocused();
    expect(second.find.countText).toBe('3 of 3');
    expect(second.find.resultText).toBe('Skipped 1');
    expect(second.canonical).toBe(host.canonical);
    expect(second.history).toEqual(host.history);
    await host.all.click();
    const all = await host.read();
    expect(all.find.resultText).toBe('Replaced 1. Skipped 2');
    expect(all.history.undo_entries).toBe('1');
    await page.keyboard.press('Control+z');
    expect((await host.read()).canonical).toBe(host.canonical);
  });
}
