// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { expect, test } from '@playwright/test';

const twoFrames = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));

test.describe('OSR-419 shortcut selection', () => {
  test.beforeEach(async ({ page }) => {
    await page.evaluate(async () => {
      const { loadSdkV2, sdkBuildId } = await import('@klenwriter/editor-wasm');
      const { mountEditor } = await import('@klenwriter/editor-dom');
      const { kwdjBasicRenderers } = await import('@klenwriter/editor-kwdj/dom');
      const { kwdjCommand } = await import('@klenwriter/editor-kwdj');
      const module = await loadSdkV2();
      const packet = await fetch('/extensions-packet.json').then(r => r.json());
      const block = (type, text) => ({ type, content: [{ type: 'text', text }] });
      const chapter = {
        schema: 'klenwriter.document', schema_version: 1, profile: 'poetry',
        content: [block('paragraph', 'abc'), { type: 'verse', content: [block('verse_line', 'def')] }],
      };
      const input = new TextEncoder().encode(JSON.stringify(chapter));
      const host = document.createElement('div');
      host.className = 'selection-example';
      document.querySelector('#selection-mounts').append(host);
      const editor = mountEditor({
        element: host, renderers: kwdjBasicRenderers,
        editor: {
          loader: () => module, input,
          options: {
            abi: 'editor-sdk/2', build_id: sdkBuildId, profile: packet.kwdjProfile, admission: 'validate',
            access: 'editable', registry_json: packet.kwdjRegistryJson,
            profile_options_json: JSON.stringify({ identities: { media: [], references: [] }, limits: null }),
          },
        },
      });
      const ready = await editor.ready;
      if (ready.status !== 'ready') throw Error(JSON.stringify(ready));
      const state = () => editor.read({ kind: 'state' }).value.state;
      const snapshot = () => {
        const result = editor.submit({ kind: 'snapshot', stamp: editor.capture(), max_bytes: 65536 }).response.value;
        editor.submit({ kind: 'release_snapshot', handle: result.handle });
        return JSON.parse(result.canonical_json).content;
      };
      const leaf = index => {
        const node = id => editor.read({ kind: 'node', node: id, stamp: editor.capture() }).value.node;
        const path = index ? [1, 0, 0] : [0, 0];
        return path.reduce((id, i) => node(id).children[i], state().root);
      };
      const point = (index, offset) => ({ kind: 'text', node: leaf(index), offset, affinity: 'after' });
      const select = (index, offset) => {
        host.focus();
        const caret = point(index, offset);
        const result = editor.submit({ kind: 'set_selection', stamp: editor.capture(), selection: { anchor: caret, focus: caret } });
        if (result.response?.status !== 'ok') throw Error('selection');
      };
      const raw = (index, a, f) => {
        const node = document.createTreeWalker(host.children[index], NodeFilter.SHOW_TEXT).nextNode();
        document.getSelection().setBaseAndExtent(node, a, node, f);
      };
      const key = (repeat = false) => host.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'b', code: 'KeyB', ctrlKey: true, repeat, bubbles: true, cancelable: true,
      }));
      const log = [], changes = [], abort = new AbortController();
      editor.subscribe(event => changes.push(event.change.kind));
      // Hold only the browser notification. Leave the actual range and key default actions intact.
      const delay = event => event.stopImmediatePropagation();
      const hold = () => window.addEventListener('selectionchange', delay, true);
      const resume = () => {
        window.removeEventListener('selectionchange', delay, true);
        document.dispatchEvent(new Event('selectionchange'));
      };
      host.addEventListener('keydown', event => {
        if (event.code !== 'KeyB') return;
        event.preventDefault(); // The CMS claims its shortcut before attempting capture.
        const probe = editor.selection.captureBookmark();
        if (probe.status === 'captured') editor.selection.releaseBookmark(probe.bookmark);
        const result = editor.selection.captureForShortcut(event, { signal: abort.signal });
        const duplicate = editor.selection.captureForShortcut(event);
        const row = { trusted: event.isTrusted, probe: probe.diagnostic?.code, result, duplicate: duplicate.status };
        log.push(row);
        if (result.status !== 'captured') return;
        row.command = editor.submit({
          kind: 'command', stamp: result.stamp, history_hint: { kind: 'isolated' },
          command: kwdjCommand({ kind: 'toggle_mark', mark: { type_id: 'org.klenwriter.kwdj/strong', attributes: {} } }),
        }).response?.status;
      });
      window.shortcut = { input, editor, state, chapter, snapshot, host, leaf, select, raw, key, log, changes, abort, hold, resume };
    });
  });

  test.afterEach(async ({ page }) => {
    const resources = await page.evaluate(async () => {
      const { editor, host } = window.shortcut;
      const count = editor.resources().selection.bookmarks;
      await editor.destroy().settled;
      host.remove();
      return { count, listeners: editor.resources().dom.listeners, bookmarks: editor.resources().selection.bookmarks };
    });
    expect(resources).toEqual({ count: 0, listeners: 0, bookmarks: 0 });
  });

  test('synchronized capture is read-only, abort and inactive keys do no work', async ({ page }) => {
    const result = await page.evaluate(() => {
      const { editor, select, key, changes, host, abort, log } = window.shortcut;
      select(0, 1);
      changes.length = 0;
      const read = event => editor.selection.captureForShortcut(event);
      let live;
      const event = new KeyboardEvent('keydown', { key: 'F2', bubbles: true });
      host.addEventListener('keydown', e => { live = read(e); }, { once: true });
      const before = editor.capture();
      host.dispatchEvent(event);
      const late = read(event);
      const outside = new KeyboardEvent('keydown', { key: 'b', bubbles: true });
      let foreign;
      document.addEventListener('keydown', e => { foreign = read(e); }, { once: true });
      document.dispatchEvent(outside);
      abort.abort();
      key();
      return { before, after: editor.capture(), live, late, foreign, log, changes };
    });
    expect(result.live).toMatchObject({ status: 'captured', stamp: result.before, selection: { anchor: { offset: 1 } } });
    for (const inactive of [result.late, result.foreign]) expect(inactive).toEqual({ status: 'cancelled', reason: 'inactive' });
    expect(result.log[0].result).toEqual({ status: 'cancelled', reason: 'aborted' });
    expect(result.changes).toEqual([]);
    expect(result.after).toEqual(result.before);
  });

  test('IME, interaction modes and invalid options refuse before syncing', async ({ page }) => {
    const results = await page.evaluate(() => {
      const { select, raw, host, editor, hold, changes } = window.shortcut;
      select(0, 0);
      hold();
      raw(0, 0, 2);
      changes.length = 0;
      const codes = [];
      const attempt = (init, options) => {
        host.addEventListener('keydown', e => {
          const result = editor.selection.captureForShortcut(e, options);
          codes.push(result.diagnostic?.code);
        }, { once: true });
        host.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true, ...init }));
      };
      attempt({ isComposing: true });
      attempt({ key: 'Dead' });
      attempt({}, { signal: { aborted: false } });
      for (const mode of ['readOnly', 'disabled']) {
        editor.setInteractionMode(mode);
        attempt();
      }
      return { changes, codes };
    });
    expect(results).toEqual({ changes: [], codes: [
      'dom.composition_conflict', 'dom.composition_conflict', 'dom.invalid_options', 'dom.mode_blocked', 'dom.mode_blocked',
    ] });
  });

  for (const early of ['range', 'paste']) {
    test(`refuse an early ${early} change between window capture and the host keydown`, async ({ page }) => {
      const result = await page.evaluate(early => {
        const { editor, select, raw, key, hold, log, snapshot, changes } = window.shortcut;
        select(1, 0);
        hold();
        raw(0, 2, 1);
        const before = snapshot();
        changes.length = 0;
        document.addEventListener('keydown', () => {
          if (early === 'range') raw(1, 0, 2);
          else document.dispatchEvent(new Event('paste', { bubbles: true }));
        }, { capture: true, once: true });
        key();
        return { before, after: snapshot(), changes, log, undo: editor.read({ kind: 'state' }).value.state.history.undo_entries };
      }, early);
      expect(result.log[0].result).toEqual({ status: 'cancelled', reason: 'inactive' });
      expect(result.changes).toEqual([]);
      expect(result.undo).toBe('0');
      expect(result.after).toEqual(result.before);
    });
  }

  test('Tab pre-sync honours a nested drop even with unchanged endpoints', async ({ page }) => {
    await page.evaluate(() => {
      const { editor, select, raw, host, hold, log, changes } = window.shortcut;
      select(0, 0);
      hold();
      raw(1, 0, 2);
      changes.length = 0;
      editor.subscribe(event => {
        if (event.change.kind === 'state') document.dispatchEvent(new Event('drop', { bubbles: true }));
      });
      host.addEventListener('keydown', event => {
        event.preventDefault();
        log.push(editor.selection.captureForShortcut(event));
      }, { once: true });
    });
    await page.keyboard.press('Tab');
    const result = await page.evaluate(() => {
      const { log, changes, state } = window.shortcut;
      return { log, changes, undo: state().history.undo_entries };
    });
    expect(result).toEqual({ log: [{ status: 'cancelled', reason: 'inactive' }], changes: ['state'], undo: '0' });
  });

  test('Tab pre-sync cannot retarget a shortcut when a subscriber switches blocks', async ({ page }) => {
    await page.evaluate(() => {
      const { editor, select, raw, host, hold, log } = window.shortcut;
      select(0, 0);
      hold();
      raw(1, 0, 2);
      let moved = false;
      editor.subscribe(event => {
        if (moved || event.change.kind !== 'state') return;
        moved = true;
        raw(0, 0, 1);
      });
      host.addEventListener('keydown', event => {
        event.preventDefault();
        log.push({ moved, result: editor.selection.captureForShortcut(event) });
      }, { once: true });
    });
    await page.keyboard.press('Tab');
    const log = await page.evaluate(() => window.shortcut.log);
    expect(log).toEqual([{ moved: true, result: { status: 'cancelled', reason: 'inactive' } }]);
  });

  test('pending key cannot cross replacement or resume after the handler', async ({ page }) => {
    const result = await page.evaluate(async () => {
      const { editor, host, input, select, raw, snapshot, changes, hold, resume } = window.shortcut;
      select(0, 0);
      hold();
      raw(1, 1, 2);
      const before = snapshot();
      const event = new KeyboardEvent('keydown', { key: 'F2', bubbles: true });
      let replaced, immediate;
      host.addEventListener('keydown', e => {
        replaced = editor.replace(input);
        immediate = editor.selection.captureForShortcut(e);
      }, { once: true });
      host.dispatchEvent(event);
      const replacement = await replaced;
      resume();
      const late = editor.selection.captureForShortcut(event);
      return { before, after: snapshot(), immediate, late, status: replacement.response?.status, changes };
    });
    expect(result.status).toBe('ok');
    expect(result.after).toEqual(result.before);
    for (const attempt of [result.immediate, result.late]) expect(attempt).toEqual({ status: 'cancelled', reason: 'inactive' });
  });

  for (const race of ['keydown', 'pointerdown', 'beforeinput', 'compositionstart', 'paste', 'cut', 'drop',
    'focus', 'range', 'mode', 'abort', 'set_selection', 'destroy']) {
    test(`cancel on ${race} during publication without running or deferring the command`, async ({ page }) => {
      const result = await page.evaluate(race => {
        const { editor, host, select, raw, key, snapshot, hold, abort, changes } = window.shortcut;
        select(0, 0);
        hold();
        raw(1, 2, 1);
        const before = snapshot();
        changes.length = 0;
        let ran = false;
        editor.subscribe(event => {
          if (ran || event.change.kind !== 'state') return;
          ran = true;
          switch (race) {
            case 'keydown': host.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true })); break;
            case 'pointerdown': document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); break;
            case 'focus': {
              const input = document.createElement('input');
              document.body.append(input);
              input.focus();
              host.focus();
              input.remove();
              break;
            }
            case 'range': raw(0, 0, 1); break;
            case 'mode': editor.setInteractionMode('readOnly'); editor.setInteractionMode('editable'); break;
            case 'abort': abort.abort(); break;
            case 'set_selection': editor.submit({ kind: 'set_selection', stamp: editor.capture(), selection: null }); break;
            case 'destroy': editor.destroy(); break;
            default: document.dispatchEvent(new Event(race, { bubbles: true }));
          }
        });
        const listeners = editor.resources().dom.listeners;
        key();
        return { before, ran, listeners, after: editor.resources().dom.listeners };
      }, race);
      expect(result.ran).toBe(true);
      if (race !== 'destroy') expect(result.after).toBe(result.listeners);
      await page.evaluate(() => window.shortcut.resume());
      await twoFrames(page);
      const after = await page.evaluate(destroyed => {
        const { log, changes, snapshot, state } = window.shortcut;
        return { log, changes, ...destroyed ? {} : { content: snapshot(), undo: state().history.undo_entries } };
      }, race === 'destroy');
      expect(after.log).toHaveLength(1);
      expect(after.log[0].result).toMatchObject({
        status: 'dom_refused', diagnostic: { code: 'dom.stale_selection', publication: 'alreadyPublished' },
      });
      expect(after.log[0].command).toBeUndefined();
      expect(after.changes).not.toContain('document');
      if (race !== 'destroy') {
        expect(after.undo).toBe('0');
        expect(after.content).toEqual(result.before);
      }
    });
  }

  for (const index of [0, 1]) for (const reverse of [false, true]) {
    test(`actual Shift+Arrow ${reverse ? 'backward' : 'forward'} in ${index ? 'verse' : 'prose'} then one Ctrl+B`, async ({ page }) => {
      const anchor = reverse ? 2 : 1, focus = reverse ? 1 : 2;
      const before = await page.evaluate(([index, anchor]) => {
        const { select, state, leaf, hold, snapshot, changes } = window.shortcut;
        select(index, anchor);
        hold();
        changes.length = 0;
        return { state: state(), content: snapshot(), id: leaf(index) };
      }, [index, anchor]);
      await page.keyboard.press(reverse ? 'Shift+ArrowLeft' : 'Shift+ArrowRight');
      await page.keyboard.down('Control');
      await page.keyboard.down('b');
      await page.keyboard.down('b'); // physical auto-repeat
      await page.keyboard.up('b');
      await page.keyboard.up('Control');
      await page.evaluate(() => window.shortcut.resume());
      await twoFrames(page);
      const after = await page.evaluate(() => {
        const { log, changes, state, snapshot } = window.shortcut;
        return { log, changes, state: state(), content: snapshot() };
      });
      expect(after.log).toHaveLength(2);
      expect(after.log[0]).toMatchObject({
        trusted: true, probe: 'dom.selection_unsynchronized', command: 'ok', duplicate: 'cancelled',
        result: { status: 'captured', selection: { anchor: { node: before.id, offset: anchor }, focus: { node: before.id, offset: focus } } },
      });
      expect(after.log[1].result).toEqual({ status: 'cancelled', reason: 'repeat' });
      expect(after.state.history.undo_entries).toBe('1');
      expect(after.changes.filter(kind => kind === 'state')).toHaveLength(1);
      expect(after.changes.filter(kind => kind === 'document')).toHaveLength(1);
      expect(after.content[1 - index]).toEqual(before.content[1 - index]);
      const content = index ? after.content[1].content[0].content : after.content[0].content;
      expect(content[1]).toEqual({ type: 'text', text: index ? 'e' : 'b', marks: [{ type: 'strong' }] });
      const undone = await page.evaluate(() => {
        const { editor, snapshot } = window.shortcut;
        editor.submit({ kind: 'history', stamp: editor.capture(), direction: 'undo' });
        return snapshot();
      });
      expect(undone).toEqual(before.content);
    });
  }

  for (const index of [0, 1]) {
    test(`same-turn range switches to adjacent ${index ? 'verse' : 'prose'} before delivery`, async ({ page }) => {
      const result = await page.evaluate(index => {
        const { select, raw, key, log, leaf, snapshot } = window.shortcut;
        select(1 - index, 0);
        const target = leaf(index);
        raw(index, 2, 1);
        key();
        return { target, log, content: snapshot() };
      }, index);
      expect(result.log[0]).toMatchObject({
        command: 'ok', probe: 'dom.selection_unsynchronized',
        result: { selection: { anchor: { node: result.target, offset: 2 }, focus: { node: result.target, offset: 1 } } },
      });
      const other = index ? result.content[0] : result.content[1].content[0];
      expect(other.content).toEqual([{ type: 'text', text: index ? 'abc' : 'def' }]);
    });
  }
});
