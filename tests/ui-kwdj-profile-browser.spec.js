// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const p = (text, marks) => ({ type: 'paragraph', content: [{ type: 'text', text, ...(marks ? { marks } : {}) }] });
const action = (page, id) => page.locator('[data-editor-ui-action="' + id + '"]');
const snapshot = page => page.evaluate(() => window.host.snapshot());
const history = (page, direction) => page.evaluate(direction => window.host.history(direction), direction);
const errors = new WeakMap();

async function mount(
  page,
  content,
  path,
  options,
  select = false,
  { mode = 'prose', hostPolicy = false, modern = false, icons, addFallback, placement, tracePlacement, hostMenu } = {},
) {
  errors.set(page, []);
  page.on('pageerror', e => errors.get(page).push(e.message));
  await page.goto('/ui');
  await page.waitForFunction(() => !!window.ui42);
  await page.evaluate(
    async ({ content, path, options, select, mode, hostPolicy, registry, icons, addFallback, placement, tracePlacement, hostMenu }) => {
      const [wasm, dom, kwdj, ui, render, packet] = await Promise.all([
        import('@klenwriter/editor-wasm'),
        import('@klenwriter/editor-dom'),
        import('@klenwriter/editor-kwdj'),
        import('@klenwriter/editor-ui'),
        import('@klenwriter/editor-kwdj/dom'),
        fetch('/extensions-packet.json').then(r => r.json()),
      ]);
      const { sdk } = await wasm.loadSdkV2WithKwdjTools();
      const section = document.createElement('section');
      section.className = 'ui-fixture';
      const [toolbar, element, gutter, entry] = Array.from({ length: 4 }, () => document.createElement('div'));
      element.className = 'ui-fixture-editor';
      element.setAttribute('aria-label', 'Document');
      section.append(toolbar, element, gutter, entry);
      document.querySelector('#ui-mounts').append(section);
      const source = { schema: 'klenwriter.document', schema_version: 1, profile: mode, content };
      const renderers = registry ? render.createKwdjRenderers({ profileVersion: '1.1.0' }) : render.kwdjBasicRenderers;
      const editor = dom.mountEditor({
        element,
        renderers,
        editor: {
          loader: async () => sdk,
          input: new TextEncoder().encode(JSON.stringify(source)),
          options: {
            abi: 'editor-sdk/2',
            build_id: sdk.manifest.build_id,
            profile: registry ? renderers.definition.binding.profile : packet.kwdjProfile,
            admission: 'validate',
            access: 'editable',
            registry_json: registry ?? packet.kwdjRegistryJson,
            profile_options_json: JSON.stringify({ identities: { media: [], references: [] }, limits: null }),
          },
        },
      });
      const ready = await editor.ready;
      if (ready.status !== 'ready') throw Error(JSON.stringify(ready));
      async function submit(request) {
        const s = editor.submit(request);
        const r = s.status === 'queued' ? await s.completion : s.status === 'completed' ? s.response : s;
        if (r.status !== 'ok') throw Error(JSON.stringify(r));
        return r.value;
      }
      const state = () => editor.read({ kind: 'state' }).value.state;
      const node = id => editor.read({ kind: 'node', node: id, stamp: editor.capture() }).value.node;
      if (path !== null) {
        const target = path.reduce((n, index) => node(n.children[index]), node(state().root));
        const focus = { kind: 'text', node: target.id, offset: target.text.length, affinity: 'after' };
        await submit({
          kind: 'set_selection',
          stamp: editor.capture(),
          selection: { anchor: select ? { ...focus, offset: 0 } : focus, focus },
        });
      }
      const events = [];
      const policy = { refused: false };
      if (icons) {
        const svg = tag => document.createElementNS('http://www.w3.org/2000/svg', tag);
        const sheet = svg('svg'),
          symbol = svg('symbol'),
          path = svg('path');
        sheet.setAttribute('height', '0');
        symbol.id = 'ink';
        path.setAttribute('d', 'M2 2H20V20H2Z');
        path.setAttribute('fill', 'currentColor');
        symbol.append(path);
        sheet.append(symbol);
        section.append(sheet);
        Object.defineProperty(icons, 'strike', {
          enumerable: true,
          get() {
            throw Error('icon getter');
          },
        });
      }
      const trace = { reads: [], writes: [] };
      let observer;
      if (tracePlacement) {
        const geometry = editor.geometry;
        editor.geometry = {
          read: request => {
            trace.reads.push(request.kind);
            return geometry.read(request);
          },
        };
        observer = new MutationObserver(records => {
          for (const { target } of records) {
            if (target.classList.contains('kw-ui-toolbar')) trace.writes.push('toolbar');
            if (target.classList.contains('kw-ui-gutter')) trace.writes.push('gutter');
          }
        });
        observer.observe(section, { subtree: true, attributes: true, attributeFilter: ['style'] });
      }
      const menu = { connections: [], closed: [], focus: [] };
      if (hostMenu) {
        const scope = document.createElement('div');
        scope.hidden = true;
        scope.setAttribute('role', 'menu');
        const item = document.createElement('button');
        item.type = 'button';
        item.setAttribute('role', 'menuitem');
        item.textContent = 'Remove';
        scope.append(item);
        const outside = document.createElement('input');
        outside.setAttribute('aria-label', 'Outside');
        section.append(scope, outside);
        menu.outside = outside;
        section.addEventListener('focusin', event => {
          menu.focus.push(event.target === outside ? 'outside' : event.target.dataset.editorUiAction ?? event.target.tagName);
        });
        menu.action = ui.defineUiHostAction({
          id: 'host-block',
          label: { ru: 'Действия с блоком', en: 'Block actions' },
          scope,
          open(connection) {
            menu.connections.push(connection);
            if (hostMenu !== 'legacy') menu.bounds = connection.trigger?.bounds();
            const escape = event => {
              if (event.key !== 'Escape') return;
              event.preventDefault();
              if (hostMenu === 'legacy') connection.cancel();
              else connection.trigger.cancelAndFocus();
            };
            scope.addEventListener('keydown', escape);
            scope.hidden = false;
            item.focus({ preventScroll: true });
            if (hostMenu === 'immediate') connection.trigger.cancelAndFocus();
            return reason => {
              menu.closed.push(reason);
              scope.removeEventListener('keydown', escape);
              scope.hidden = true;
              menu.onClose?.();
            };
          },
          command: context => kwdj.kwdjCommand({ kind: 'remove', node: context.block.node.id }),
        });
      }
      const controls = ui.createEditorUi({
        editor,
        editorElement: element,
        slots: { toolbar, gutter, entry },
        locale: 'en',
        ...(addFallback !== undefined && { addFallback }),
        ...(placement !== undefined && { placement }),
        ...(icons && { icons, find: true, outline: true }),
        profile: () => {
          const profile = kwdj.createKwdjUiProfile(editor, options);
          if (hostMenu === 'toolbar') return { ...profile, toolbar: [...profile.toolbar, menu.action] };
          if (hostMenu) return { ...profile, blockActions: [menu.action] };
          if (!hostPolicy) return profile;
          const choices = profile.slash.choices.map(choice => ({
            ...choice,
            command: (...args) =>
              policy.refused
                ? { status: 'unavailable', code: 'host.refused', message: { ru: 'Запрещено', en: 'Denied by host' } }
                : choice.command(...args),
          }));
          return { ...profile, slash: { ...profile.slash, choices } };
        },
        onResult: r => events.push([r.status, r.action]),
      });
      const status = await controls.ready;
      if (status?.status !== 'ready') throw Error('profile ' + JSON.stringify(status ?? controls));
      if (tracePlacement && placement) Object.assign(placement, { toolbar: 'auto', gutter: 'auto' });
      if (icons) icons.up = null; // A later popup must still use the mounted map.
      window.host = {
        menu,
        trace,
        policy,
        events,
        controls,
        editor,
        element,
        async selectBlocks(anchor, focus) {
          const ids = node(state().root).children;
          const point = (index, end) => {
            const leaf = node(node(ids[index]).children[0]);
            return { kind: 'text', node: leaf.id, offset: end ? leaf.text.length : 0, affinity: 'after' };
          };
          await submit({
            kind: 'set_selection', stamp: editor.capture(),
            selection: { anchor: point(anchor, anchor > focus), focus: point(focus, anchor < focus) },
          });
          controls.refresh();
          await this.focus();
        },
        async canonical() {
          const value = await submit({ kind: 'snapshot', stamp: editor.capture(), max_bytes: 2097152 });
          await submit({ kind: 'release_snapshot', handle: value.handle });
          return value.canonical_json;
        },
        async replace(content) {
          const next = new TextEncoder().encode(JSON.stringify({ ...source, content }));
          const replaced = await editor.replace(next);
          const reply = replaced.status === 'queued' ? await replaced.completion : replaced.response;
          if (reply?.status !== 'ok') throw Error(JSON.stringify(reply ?? replaced));
          const id = node(node(state().root).children[0]).children[0];
          const point = { kind: 'text', node: id, offset: 0, affinity: 'after' };
          await submit({ kind: 'set_selection', stamp: editor.capture(), selection: { anchor: point, focus: point } });
          controls.refresh();
        },
        async focus() {
          const saved = editor.selection.captureBookmark();
          if (saved.status !== 'captured') throw Error(JSON.stringify(saved));
          const restored = editor.selection.restoreBookmark(saved.bookmark, { policy: 'exact', focus: true });
          const r = restored.status === 'queued' ? await restored.completion : restored.response;
          if (r?.status !== 'ok') throw Error(JSON.stringify(r ?? restored));
        },
        async history(direction) {
          await submit({ kind: 'history', stamp: editor.capture(), direction });
          controls.refresh();
        },
        async snapshot() {
          const s = state();
          return {
            content: JSON.parse(await this.canonical()).content,
            selection: s.selection,
            history: s.history,
            revision: s.stamp.revision,
          };
        },
        async destroy() {
          observer?.disconnect();
          await controls.destroy().settled;
          await editor.destroy().settled;
          section.remove();
        },
      };
      if (path !== null) await window.host.focus();
    },
    {
      content,
      path,
      options,
      select,
      mode,
      hostPolicy,
      icons,
      addFallback,
      placement,
      tracePlacement,
      hostMenu,
      registry: modern ? readFileSync('packages/kwdj/dist/registry-1.1.json', 'utf8') : null,
    },
  );
  return snapshot(page);
}

test.afterEach(async ({ page }) => {
  await page.evaluate(() => window.host?.destroy());
  expect(errors.get(page)).toEqual([]);
});

test('OSR-357 Move announces the moved block even when another block takes its place under the pointer', async ({
  page,
}) => {
  const before = await mount(page, [p('a'), p('b'), p('c')], [0, 0], { toolbar: [] });
  await page.locator('.ui-fixture-editor p').nth(1).hover();
  await expect(page.locator('.kw-ui-context')).toContainText('Block 2');
  await action(page, 'move').click();
  await action(page, 'down').click();
  await expect.poll(async () => (await snapshot(page)).content).toEqual([p('a'), p('c'), p('b')]);
  await expect(page.getByRole('status')).toContainText('position 3');
  await expect(page.locator('.kw-ui-context')).toContainText('Block 3');
  expect((await snapshot(page)).selection).toEqual(before.selection);
  await page.evaluate(content => window.host.replace(content), [p('new'), p('document')]);
  await expect(page.locator('.kw-ui-context')).toContainText('Block 1');
  await expect(action(page, 'move')).toHaveAttribute('aria-disabled', 'false');
  await action(page, 'move').click();
  await action(page, 'down').click();
  await expect.poll(async () => (await snapshot(page)).content).toEqual([p('document'), p('new')]);
});

for (const [id, path, direction] of [
  ['N03', [0, 0, 0], 'unnest'],
  ['N08', [1, 0], 'nest'],
]) {
  const item = JSON.parse(readFileSync('contracts/ui/v1/nesting-oracles.json', 'utf8')).cases.find(c => c.id === id);
  test('OSR-357 ' + id + ' preserves native Move diagnostics in the profile', async ({ page }) => {
    const before = await mount(page, JSON.parse(item.input_canonical).content, path, { toolbar: [] });
    await action(page, 'move').click();
    const button = action(page, direction),
      code = item.expected.query.value.diagnostic.code;
    await expect(button).toHaveAttribute('aria-disabled', 'true');
    await expect(button).toHaveAccessibleDescription(new RegExp(code.replaceAll('.', '\\.')));
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status')).toContainText(code);
    await page.evaluate(() => window.host.controls.setLocale('ru'));
    await expect(page.getByRole('status')).toContainText(code);
    expect(await snapshot(page)).toEqual(before);
  });
}

test('OSR-359 a refused replacement retires a drag before pointer release', async ({ page }) => {
  const before = await mount(page, [p('a'), p('b'), p('c')], [0, 0], { toolbar: [], drag: true });
  const target = await page.locator('.ui-fixture-editor p').last().boundingBox();
  await page.locator('[data-editor-ui-control="drag"]').hover();
  await page.mouse.down();
  await page.mouse.move(target.x + 12, target.y + target.height / 2, { steps: 8 });
  const preview = page.locator('.kw-ui-drag-preview');
  await expect(preview).toBeVisible();
  const result = await page.evaluate(async () => {
    const { editor, controls } = window.host;
    const refused = await editor.replace(new Uint8Array([255]));
    controls.refresh();
    return { code: refused.diagnostic?.code, resources: controls.resources() };
  });
  expect(result.code).toBe('dom.invalid_utf8');
  expect(result.resources).toMatchObject({ dragGestures: 0, pointerCaptures: 0, hostRequests: 0 });
  await expect(preview).toBeHidden();
  await page.mouse.up();
  expect(await snapshot(page)).toEqual(before);
});

test('OSR-357 drag starts on the same whole task as the handle menu, never just the first paragraph', async ({
  page,
}) => {
  const tasks = [
    {
      type: 'task_list',
      content: [
        { type: 'task_item', attrs: { checked: true }, content: [p('start'), p('end')] },
        { type: 'task_item', attrs: { checked: false }, content: [p('next')] },
      ],
    },
  ];
  const before = await mount(page, tasks, [0, 0, 0, 0], { toolbar: ['strong', 'task-list'], drag: true });
  const source = await page.evaluate(() => {
    const { editor } = window.host;
    const read = editor.geometry.read.bind(editor.geometry);
    window.dragSources = [];
    editor.geometry = {
      read: req => {
        if (req.kind === 'drag') window.dragSources.push(req.source);
        return read(req);
      },
    };
    const node = id => editor.read({ kind: 'node', stamp: editor.capture(), node: id }).value.node;
    const root = editor.read({ kind: 'state' }).value.state.root;
    return node(node(root).children[0]).children[0];
  });
  const handle = page.locator('[data-editor-ui-control="drag"]');
  await expect(handle).toHaveAttribute('aria-disabled', 'false');
  await handle.hover();
  await page.mouse.down();
  await expect.poll(() => page.evaluate(() => window.dragSources[0])).toBe(source);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  expect(await snapshot(page)).toEqual(before);
  // Choose the containing list (second parent above the destination paragraph).
  const target = await page.locator('.ui-fixture-editor').getByText('next', { exact: true }).boundingBox();
  const painted = () =>
    page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await handle.hover();
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 8 });
  await painted();
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press('ArrowRight');
    await painted();
  }
  await page.mouse.up();
  const reordered = [{ ...tasks[0], content: [...tasks[0].content].reverse() }];
  await expect.poll(async () => (await snapshot(page)).content).toEqual(reordered);
  expect((await snapshot(page)).history.undo_entries).toBe('1');
  // Unwrap without a pointermove over the editor. The old drag source no longer exists.
  await action(page, 'task-list').click();
  await expect.poll(async () => (await snapshot(page)).content).toEqual([p('next'), p('start'), p('end')]);
  await page.evaluate(() => window.host.controls.refresh());
  await expect(action(page, 'strong')).toHaveAttribute('aria-disabled', 'false');
  await expect(action(page, 'task-list')).toHaveAttribute('aria-pressed', 'false');
  await history(page, 'undo');
  expect((await snapshot(page)).content).toEqual(reordered);
  await history(page, 'undo');
  expect((await snapshot(page)).content).toEqual(before.content);
  await handle.focus();
  await page.keyboard.press('Enter');
  await expect(action(page, 'down')).toHaveAccessibleName('Move down (list item 1)');
  await action(page, 'down').click();
  await expect
    .poll(async () => (await snapshot(page)).content)
    .toEqual([{ ...tasks[0], content: [...tasks[0].content].reverse() }]);
});

test('OSR-357 locale updates a native toolbar refusal in the live region', async ({ page }) => {
  await mount(
    page,
    [{ type: 'task_list', content: [{ type: 'task_item', attrs: { checked: true }, content: [p('task')] }] }],
    [0, 0, 0, 0],
    { toolbar: ['bullet-list'] },
  );
  const button = action(page, 'bullet-list');
  await expect(button).toHaveAttribute('aria-disabled', 'true');
  await button.focus();
  await page.keyboard.press('Enter');
  const status = page.getByRole('status');
  await expect(status).toContainText('Unavailable in this document.');
  const code = (await status.textContent()).match(/\(kwdj\.[^)]+\)/)[0];
  await page.evaluate(() => window.host.controls.setLocale('ru'));
  await expect(status).toHaveText('Недоступно в этом документе. ' + code);
});

const paragraphButtons = ['align-default', 'align-left', 'align-center', 'align-right', 'align-justify', 'first-line-indent'];

for (const reversed of [false, true]) test('OSR-362 mixed paragraph layout, keyboard and Undo ' + (reversed ? 'backwards' : 'forwards'), async ({ page }) => {
  const content = [
    { ...p('Title', [{ type: 'strong' }]), type: 'heading', attrs: { level: 6, align: 'right', first_line_indent: true } },
    { type: 'paragraph', content: [] },
    { ...p('End'), attrs: { align: 'center' } },
    p('Next'),
  ];
  await mount(page, content, [0, 0], { toolbar: paragraphButtons }, false, { modern: reversed });
  await page.evaluate(reversed => reversed ? window.host.selectBlocks(2, 0) : window.host.selectBlocks(0, 2), reversed);
  const before = await snapshot(page);
  const align = action(page, 'align-center'), indent = action(page, 'first-line-indent');
  await expect(align).toHaveAttribute('aria-pressed', 'mixed');
  await expect(indent).toHaveAttribute('aria-pressed', 'mixed');
  await expect(indent).toHaveAccessibleName('First-line indent');
  await align.click();
  await expect(align).toHaveAttribute('aria-pressed', 'true');
  const centered = structuredClone(content);
  for (const block of centered.slice(0, 3)) block.attrs = { ...block.attrs, align: 'center' };
  expect((await snapshot(page)).content).toEqual(centered);
  await indent.focus();
  await page.keyboard.press('Space');
  await expect(indent).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.ui-fixture-editor')).toBeFocused();
  const after = await snapshot(page);
  const expected = structuredClone(centered);
  for (const block of expected.slice(0, 3)) block.attrs.first_line_indent = true;
  expect(after.content).toEqual(expected);
  expect(after.selection).toEqual(before.selection);
  expect(after.history.undo_entries).toBe('2');
  await expect(page.locator('.ui-fixture-editor .editor-first-line-indent.editor-align-center')).toHaveCount(3);
  const rendered = await page.locator('.ui-fixture-editor p').nth(1).evaluate(el => {
    const css = getComputedStyle(el);
    return [css.textAlign, parseFloat(css.textIndent) / parseFloat(css.fontSize)];
  });
  expect(rendered).toEqual(['center', 2]);
  await test.info().attach('paragraph-layout-kwdj', {
    contentType: 'application/json', body: await page.evaluate(() => window.host.canonical()),
  });
  await history(page, 'undo');
  expect((await snapshot(page)).content).toEqual(centered);
  await history(page, 'undo');
  expect((await snapshot(page)).content).toEqual(content);
  await history(page, 'redo');
  await history(page, 'redo');
  expect((await snapshot(page)).content).toEqual(expected);
  await page.evaluate(() => window.host.controls.setLocale('ru'));
  await expect(align).toHaveAccessibleName('По центру');
  await expect(indent).toHaveAccessibleName('Красная строка');
  await indent.click();
  await expect(indent).toHaveAttribute('aria-pressed', 'false');
  await action(page, 'align-default').click();
  await expect(action(page, 'align-default')).toHaveAttribute('aria-pressed', 'true');
  expect((await snapshot(page)).content).toEqual([
    { ...content[0], attrs: { level: 6 } }, content[1], p('End'), content[3],
  ]);
});

for (const type of ['code_block', 'verse_line']) test('OSR-362 layout refuses in ' + type, async ({ page }) => {
  const line = { ...p('Line'), type };
  const verse = type === 'verse_line';
  const before = await mount(page, verse ? [{ type: 'verse', content: [line] }] : [line],
    verse ? [0, 0, 0] : [0, 0], { toolbar: paragraphButtons }, false, { mode: verse ? 'poetry' : 'prose' });
  for (const id of paragraphButtons) await expect(action(page, id)).toHaveAttribute('aria-disabled', 'true');
  await action(page, 'first-line-indent').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toContainText('kwdj.command_unsupported_context');
  expect(await snapshot(page)).toEqual(before);
});

test('OSR-362 paragraph alignment and cell alignment stay independent', async ({ page }) => {
  const table = { type: 'table', content: [
    { type: 'table_row', content: [{ type: 'table_header', content: [p('Head')] }] },
    { type: 'table_row', content: [{ type: 'table_cell', attrs: { align: 'center' }, content: [p('Cell')] }] },
  ] };
  await mount(page, [table], [0, 1, 0, 0, 0], { toolbar: [...paragraphButtons, 'set-table-cell-align'] });
  const expected = structuredClone(table);
  for (const align of ['left', 'right', 'justify']) {
    const button = action(page, 'align-' + align);
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    expected.content[1].content[0].content[0].attrs = { align };
    expect((await snapshot(page)).content).toEqual([expected]);
  }
  await action(page, 'align-default').click();
  await expect(action(page, 'align-default')).toHaveAttribute('aria-pressed', 'true');
  expect((await snapshot(page)).content).toEqual([table]);
});

test('OSR-357 full KWDJ profile exposes all mark toggles, H1–H6 and wrapping with native undo', async ({ page }) => {
  const before = await mount(page, [p('Oak')], [0, 0], undefined, true);
  for (const name of ['strong', 'emphasis', 'strike', 'code', 'subscript', 'superscript', 'text-color', 'highlight']) {
    await expect(action(page, name)).toHaveAttribute('aria-pressed', 'false');
  }
  for (const name of ['blockquote', 'bullet-list', 'ordered-list', 'task-list']) {
    await expect(action(page, name)).toHaveAttribute('aria-pressed', 'false');
  }
  for (let n = 1; n <= 6; n++) await expect(action(page, 'heading' + n)).toHaveAccessibleName('Heading ' + n);
  await action(page, 'heading6').click();
  await expect
    .poll(async () => (await snapshot(page)).content)
    .toEqual([{ ...p('Oak'), type: 'heading', attrs: { level: 6 } }]);
  await history(page, 'undo');
  await action(page, 'strike').click();
  await expect.poll(async () => (await snapshot(page)).content).toEqual([p('Oak', [{ type: 'strike' }])]);
  await expect(action(page, 'strike')).toHaveAttribute('aria-pressed', 'true');
  await history(page, 'undo');
  expect((await snapshot(page)).content).toEqual(before.content);
  await page.evaluate(() => window.host.controls.setLocale('ru'));
  await expect(action(page, 'strong')).toHaveAccessibleName('Полужирный');
  await expect(action(page, 'author-note')).toHaveAttribute('aria-disabled', 'false');
  await expect(action(page, 'warning')).toHaveAttribute('aria-disabled', 'false');
  await action(page, 'author-note').click();
  await expect
    .poll(async () => (await snapshot(page)).content)
    .toEqual([{ type: 'literary_block', attrs: { kind: 'author_note' }, content: before.content }]);
});

async function decorated(button, name) {
  await expect(button).toHaveAccessibleName(name);
  await expect(button).toHaveText(name);
  await expect(button).toHaveAttribute('title', name);
  const icon = button.locator('svg');
  await expect(icon).toHaveCount(1);
  await expect(icon).toHaveAttribute('aria-hidden', 'true');
  await expect(icon).toHaveAttribute('focusable', 'false');
  await expect(icon.locator('use')).toHaveCount(1);
}

test('OSR-393 toolbar and built-ins retain the focused control, label and one icon across languages and themes', async ({
  page,
}) => {
  const icons = { strong: '#ink', emphasis: '#ink', drag: '#ink', find: '#ink', outline: '#ink' };
  const before = await mount(page, [p('Oak')], [0, 0], { toolbar: ['strong', 'emphasis'], drag: true }, true, {
    icons,
  });
  const bold = action(page, 'strong'),
    outline = page.locator('[data-editor-ui-outline-toggle]');
  await decorated(bold, 'Bold');
  await decorated(page.locator('[data-editor-ui-find-open]'), 'Find');
  await expect(page.locator('[data-editor-ui-control="drag"] svg')).toHaveCount(1);
  await bold.focus();
  const icon = await bold.locator('svg').elementHandle();
  for (const [locale, text, color, background] of [
    ['ru', 'Полужирный', 'rgb(255, 255, 255)', 'rgb(0, 0, 0)'],
    ['en', 'Bold', 'rgb(0, 0, 0)', 'rgb(255, 255, 255)'],
  ]) {
    await bold.evaluate(
      (button, { locale, color, background }) => {
        Object.assign(button.style, { color, background });
        window.host.controls.setLocale(locale);
        window.host.controls.refresh();
      },
      { locale, color, background },
    );
    await decorated(bold, text);
    await expect(bold).toBeFocused();
    await expect(bold.locator('use')).toHaveCSS('color', color);
    expect(await icon.evaluate(svg => svg.isConnected && svg.getBBox().width > 0)).toBe(true);
    await page.keyboard.press('ArrowRight');
    await expect(action(page, 'emphasis')).toBeFocused();
    await page.keyboard.press('ArrowLeft');
  }
  await outline.press('Enter');
  await decorated(outline, 'Close outline');
  await page.evaluate(() => window.host.controls.setLocale('ru'));
  await decorated(outline, 'Закрыть оглавление');
  await decorated(page.locator('[data-editor-ui-find-open]'), 'Найти');
  await outline.press('Enter');
  await decorated(outline, 'Оглавление');
  expect(await snapshot(page)).toEqual(before);
});

test('OSR-393 reopened Move and Add and typed slash keep names and keyboard navigation, then release all owners', async ({
  page,
}) => {
  const icons = { add: '#ink', move: '#ink', up: '#ink', 'org.klenwriter.kwdj/slash/heading2': '#ink' };
  await mount(
    page,
    [p('Ash'), p('Oak ')],
    [1, 0],
    { toolbar: [], insertions: ['heading2'], moves: ['up', 'down'] },
    false,
    { icons },
  );
  for (let i = 0; i < 2; i++) {
    await action(page, 'move').press('Enter');
    await decorated(action(page, 'up'), 'Move up');
    await expect(action(page, 'up')).toBeFocused();
    await page.evaluate(() => window.host.controls.setLocale('ru'));
    await decorated(action(page, 'up'), 'Выше');
    await expect(action(page, 'up')).toBeFocused();
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.host.controls.setLocale('en'));
    await decorated(action(page, 'add'), 'Add block');
    await action(page, 'add').click({ position: { x: 14, y: 14 } });
    const option = page.getByRole('option', { name: 'Heading 2' });
    await expect(option.locator('svg')).toHaveCount(1);
    await expect(option.locator('svg')).toHaveAttribute('aria-hidden', 'true');
    await page.evaluate(() => window.host.controls.setLocale('ru'));
    await expect(page.getByRole('option', { name: 'Заголовок 2' }).locator('svg')).toHaveCount(1);
    if (i === 0) await page.keyboard.press('Escape');
    else {
      // Even host CSS that makes SVGs hit-testable must preserve the second-click toggle.
      const icon = action(page, 'add').locator('svg');
      await icon.evaluate(node => {
        node.style.pointerEvents = 'all';
      });
      await icon.click();
      await expect(action(page, 'add')).toHaveAttribute('aria-expanded', 'false');
    }
    await page.evaluate(() => window.host.controls.setLocale('en'));
  }
  await page.evaluate(() => window.host.focus());
  await page.keyboard.type('/sec');
  await expect(page.getByRole('option', { name: 'Heading 2' }).locator('svg')).toHaveCount(1);
  await expect(page.locator('.ui-fixture-editor')).toBeFocused();
  const resources = await page.evaluate(async () => {
    const { controls } = window.host;
    await controls.destroy().settled;
    return controls.resources();
  });
  expect(Object.values(resources).every(n => n === 0)).toBe(true);
  await expect(page.locator('.ui-fixture .kw-ui-icon')).toHaveCount(0);
});

test('OSR-393 invalid, refused, inaccessible and missing icons keep usable text without invoking host code', async ({
  page,
}) => {
  const icons = {
    emphasis: '<svg onload="bad()">',
    strong: null,
    code: '//outside.test/a.svg#x',
    subscript: '/static/../x.svg#y',
    superscript: 'data:image/svg+xml,abc#x',
    highlight: 'javascript:alert(1)',
    'text-color': '#bad" onload="x',
    add: '#missing',
    heading2: '#ink',
  };
  const toolbar = ['strong', 'emphasis', 'code', 'strike', 'subscript', 'superscript', 'highlight', 'text-color'];
  await mount(page, [p('Oak')], [0, 0], { toolbar, insertions: ['heading2'], slash: false }, true, { icons });
  const buttons = page.getByRole('toolbar').getByRole('button');
  await expect(buttons).toHaveCount(toolbar.length);
  await expect(buttons.locator('svg')).toHaveCount(0);
  await expect(action(page, 'strong')).toHaveText('Bold');
  await expect(action(page, 'emphasis')).toHaveAccessibleName('Italic');
  await expect(action(page, 'add')).toHaveText('Add block');
  await expect(action(page, 'add')).toBeVisible();
  await action(page, 'add').press('Enter');
  await decorated(page.getByRole('option'), 'Heading 2');
});

test('OSR-357 a reduced profile limits both Add and slash, Move and toolbar', async ({ page }) => {
  await mount(page, [p('Oak ')], [0, 0], { toolbar: ['strong'], insertions: ['heading2'], moves: ['up', 'down'] });
  await expect(page.getByRole('toolbar').getByRole('button')).toHaveCount(1);
  await expect(action(page, 'strong')).toHaveAccessibleName('Bold');
  await action(page, 'move').click();
  await expect(page.getByRole('menuitem')).toHaveText(['Move up', 'Move down']);
  await page.keyboard.press('Escape');
  await action(page, 'add').click();
  await expect(page.getByRole('option')).toHaveText(['Heading 2']);
  await page.keyboard.press('Enter');
  // Both native paths split the paragraph at the text caret, leaving a trailing editing position.
  const inserted = [
    p('Oak '),
    { type: 'heading', attrs: { level: 2 }, content: [] },
    { type: 'paragraph', content: [] },
  ];
  await expect.poll(async () => (await snapshot(page)).content).toEqual(inserted);
  await history(page, 'undo');
  await page.evaluate(() => window.host.focus());
  await page.keyboard.type('/sec');
  await expect.poll(() => page.evaluate(() => window.host.controls.resources().animationFrames)).toBe(0);
  await expect(page.getByRole('option')).toHaveText(['Heading 2']);
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await snapshot(page)).content).toEqual(inserted);
});

const settled = page =>
  expect.poll(() => page.evaluate(() => window.host.controls.resources().animationFrames)).toBe(0);
async function openBlockMenu(page, gutter = 'flow', input = 'Enter', hostMenu = 'block') {
  await page.setViewportSize({ width: 1780, height: 940 });
  const before = await mount(page, [p('One'), p('Two')], [0, 0], { toolbar: [] }, true, {
    hostMenu,
    icons: { 'host-block': '#ink' },
    placement: { gutter },
  });
  await settled(page);
  const trigger = page.getByRole('button', { name: 'Block actions' });
  await expect(trigger.locator('svg use')).toHaveCount(1);
  await expect(page.locator('.ui-fixture .kw-ui-gutter')).toHaveCSS('position', gutter === 'auto' ? 'fixed' : 'relative');
  if (input === 'pointer') await trigger.click();
  else await trigger.press(input);
  await expect(page.getByRole('menuitem', { name: 'Remove' })).toBeFocused();
  return before;
}

const hostBounds = page => page.evaluate(() => window.host.menu.connections[0].trigger.bounds());
const actualButtonBounds = locator => locator.evaluate(button => {
  const { left, top, right, bottom, width, height } = button.getBoundingClientRect();
  return { left, top, right, bottom, width, height };
});

for (const gutter of ['flow', 'auto']) {
  for (const input of ['pointer', 'Enter', 'Space']) {
    test(`OSR-428 ${input} in ${gutter} gutter gives a live anchor and Escape returns to its exact button`, async ({ page }) => {
      const before = await openBlockMenu(page, gutter, input);
      const original = page.getByRole('button', { name: 'Block actions' });
      const first = await actualButtonBounds(original);
      expect(await page.evaluate(() => window.host.menu.bounds)).toEqual(first);
      expect(await page.evaluate(() => Object.isFrozen(window.host.menu.bounds))).toBe(true);
      await page.setViewportSize({ width: 1520, height: 880 });
      await page.evaluate(() => window.host.controls.setLocale('ru'));
      await settled(page);
      const localized = page.getByRole('button', { name: 'Действия с блоком' });
      const next = await actualButtonBounds(localized);
      expect(next).not.toEqual(first);
      expect(await hostBounds(page)).toEqual(next);
      await page.keyboard.press('Escape');
      await expect(localized).toBeFocused();
      await expect(page.getByRole('menu')).toHaveCount(0);
      expect(await hostBounds(page)).toBeNull();
      expect(await snapshot(page)).toEqual(before);
      expect(await page.evaluate(() => window.host.menu.closed)).toEqual(['cancelled']);
      expect(await page.evaluate(() => window.host.editor.resources().hostRequests.pending)).toBe(0);
    });
  }
}

test('OSR-428 toolbar trigger restores the tab stop and follows keyboard navigation', async ({ page }) => {
  await mount(page, [p('One')], [0, 0], { toolbar: ['strong'] }, true, { hostMenu: 'toolbar' });
  const trigger = page.getByRole('button', { name: 'Block actions' });
  await trigger.click();
  await expect(page.getByRole('menuitem')).toBeFocused();
  expect(await hostBounds(page)).toEqual(await actualButtonBounds(trigger));
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('tabindex', '0');
  await page.keyboard.press('ArrowLeft');
  await expect(action(page, 'strong')).toBeFocused();
});

test('OSR-428 synchronous cancellation during open closes once with the original reason', async ({ page }) => {
  await mount(page, [p('One')], [0, 0], { toolbar: [] }, true, { hostMenu: 'immediate' });
  await action(page, 'host-block').press('Enter');
  await expect(action(page, 'host-block')).toBeFocused();
  expect(await page.evaluate(() => window.host.menu.closed)).toEqual(['cancelled']);
  expect(await hostBounds(page)).toBeNull();
});

test('OSR-428 legacy cancel still restores editor focus', async ({ page }) => {
  const before = await openBlockMenu(page, 'flow', 'Enter', 'legacy');
  await page.keyboard.press('Escape');
  await expect(page.locator('.ui-fixture-editor')).toBeFocused();
  expect(await snapshot(page)).toEqual(before);
});

for (const transition of ['detach', 'remove node', 'replace', 'refused replace', 'destroy', 'disabled', 'external focus']) {
  test(`OSR-428 no late focus after ${transition}`, async ({ page }) => {
    await openBlockMenu(page);
    const outcome = await page.evaluate(async transition => {
      const { menu, editor, controls, replace } = window.host;
      const connection = menu.connections[0];
      const button = document.querySelector('[data-editor-ui-action="host-block"]');
      if (transition === 'detach') {
        const replacement = button.cloneNode(true);
        button.replaceWith(replacement);
      }
      if (transition === 'remove node') connection.accept(null);
      if (transition === 'replace') await replace([{ type: 'paragraph', content: [{ type: 'text', text: 'New' }] }]);
      if (transition === 'refused replace') {
        const previous = editor.capture();
        const attempt = await editor.replace(new TextEncoder().encode('{}'));
        const result = attempt.status === 'queued' ? await attempt.completion : attempt.response;
        if (result?.status === 'ok' || JSON.stringify(previous) !== JSON.stringify(editor.capture())) throw Error('Fixture');
      }
      if (transition === 'destroy') await controls.destroy().settled;
      if (transition === 'disabled') editor.setInteractionMode('disabled');
      if (transition === 'external focus') menu.outside.focus();
      const bounds = connection.trigger.bounds();
      menu.focus.length = 0;
      connection.trigger.cancelAndFocus();
      connection.trigger.cancelAndFocus();
      return { bounds, focus: menu.focus.slice() };
    }, transition);
    if (transition !== 'external focus') expect(outcome.bounds).toBeNull();
    expect(outcome.focus).toEqual([]);
    if (transition === 'external focus') await expect(page.getByRole('textbox', { name: 'Outside' })).toBeFocused();
    if (transition === 'remove node') expect((await snapshot(page)).content).toEqual([p('Two')]);
    await settled(page);
    expect(await hostBounds(page)).toBeNull();
    expect(await page.evaluate(() => window.host.menu.closed)).toHaveLength(1);
    expect(await page.evaluate(() => window.host.editor.resources().hostRequests.pending)).toBe(0);
  });
}

test('OSR-428 an expired connection cannot close a newer menu or override host focus', async ({ page }) => {
  await openBlockMenu(page);
  await page.evaluate(() => {
    const { menu } = window.host;
    menu.onClose = () => menu.outside.focus();
  });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('textbox', { name: 'Outside' })).toBeFocused();
  await action(page, 'host-block').press('Space');
  await page.evaluate(() => window.host.menu.connections[0].trigger.cancelAndFocus());
  await expect(page.getByRole('menuitem', { name: 'Remove' })).toBeFocused();
  expect(await hostBounds(page)).toBeNull();
  expect(await page.evaluate(() => window.host.menu.connections[1].trigger.bounds())).not.toBeNull();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('textbox', { name: 'Outside' })).toBeFocused();
});

const panelConfig = { toolbar: ['strong', 'emphasis'], moves: ['up', 'down'] };
const bothInFlow = { toolbar: 'flow', gutter: 'flow' };
const placementTrace = page => page.evaluate(() => window.host.trace);

for (const [name, placement] of [
  ['omitted', undefined],
  ['explicit auto', { toolbar: 'auto', gutter: 'auto' }],
  ['toolbar in flow', { toolbar: 'flow' }],
  ['gutter in flow', { gutter: 'flow' }],
  ['both in flow', bothInFlow],
]) {
  test(`OSR-418 independent panel placement, ${name}`, async ({ page }) => {
    await page.setViewportSize({ width: 1720, height: 940 });
    const before = await mount(page, [p('First'), p('Middle'), p('Last')], [1, 0], panelConfig, true, {
      placement,
      tracePlacement: true,
    });
    await settled(page);
    const toolbar = page.getByRole('toolbar');
    const gutter = page.locator('.ui-fixture .kw-ui-gutter');
    await expect(toolbar).toBeVisible();
    await expect(gutter).toBeVisible();
    const trace = await placementTrace(page);
    for (const [panel, locator, geometry, floating] of [
      ['toolbar', toolbar, 'selection', 'kw-ui-toolbar-floating'],
      ['gutter', gutter, 'block', 'kw-ui-floating'],
    ]) {
      const auto = placement?.[panel] !== 'flow';
      expect(trace.reads.includes(geometry)).toBe(auto);
      expect(trace.writes.includes(panel)).toBe(auto);
      expect(await locator.evaluate((el, cls) => el.classList.contains(cls), floating)).toBe(auto);
      if (!auto) {
        await expect(locator).toHaveCSS('position', 'relative');
        expect(await locator.evaluate(el => [el.style.top, el.style.left])).toEqual(['', '']);
      }
    }
    expect(await snapshot(page)).toEqual(before);
    await action(page, 'move').press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Move up' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(action(page, 'move')).toBeFocused();
    expect(await snapshot(page)).toEqual(before);
  });
}

test('OSR-418 flow panels survive disclosure, resize and keyboard commands without positioning reads', async ({ page }) => {
  const before = await mount(page, [p('First'), p('Last')], [0, 0], panelConfig, true, {
    placement: bothInFlow,
    tracePlacement: true,
  });
  await page.evaluate(() => {
    const section = window.host.element.parentElement;
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = 'Tools';
    section.prepend(details);
    details.append(summary, ...['toolbar', 'gutter'].map(name => section.querySelector('.kw-ui-' + name).parentElement));
  });
  const summary = page.locator('.ui-fixture summary');
  const toolbar = page.getByRole('toolbar');
  for (const width of [390, 1690]) {
    await page.setViewportSize({ width, height: 850 });
    await expect(toolbar).toBeHidden();
    await summary.press('Enter');
    await expect(toolbar).toBeVisible();
    await action(page, 'strong').press('ArrowRight');
    await expect(action(page, 'emphasis')).toBeFocused();
    await action(page, 'move').press('Space');
    await expect(page.getByRole('menuitem', { name: 'Move down' })).toHaveAttribute('aria-disabled', 'false');
    await page.keyboard.press('Escape');
    await summary.press('Enter');
    await settled(page);
    await expect(toolbar).toBeHidden();
  }
  expect(await snapshot(page)).toEqual(before);
  await summary.press('Enter');
  await page.locator('.ui-fixture-editor p').nth(1).hover();
  await expect(page.locator('.kw-ui-context')).toContainText('Block 2');
  await action(page, 'move').click();
  await action(page, 'up').click();
  await expect.poll(async () => (await snapshot(page)).content).toEqual([p('Last'), p('First')]);
  await settled(page);
  const trace = await placementTrace(page);
  expect(trace.reads).toContain('block_at_point');
  expect(trace.reads).not.toContain('block');
  expect(trace.reads).not.toContain('selection');
  expect(trace.writes).toEqual([]);
});

for (const invalid of [null, 'flow', { toolbar: true }, { gutter: 'static' }, { entry: 'flow' }]) {
  test(`OSR-418 rejects invalid placement ${JSON.stringify(invalid)}`, async ({ page }) => {
    await expect(mount(page, [p('A')], [0, 0], panelConfig, false, { placement: invalid })).rejects.toThrow(
      'ui.invalid_options',
    );
  });
}

const emptyParagraph = { type: 'paragraph', content: [] };
const addConfig = { toolbar: [], insertions: ['heading2'] };
const appendPolicy = { addFallback: 'document-end' };
const editorState = page => page.evaluate(() => window.host.editor.read({ kind: 'state' }).value.state);

for (const [scenario, mode, content] of [
  ['empty', 'prose', [emptyParagraph]],
  ['nested tail', 'poetry', [p('A'), { type: 'verse', content: [{ type: 'verse_line', content: [] }] }]],
]) {
  for (const gesture of ['pointer', 'Enter', 'Space', 'accessible click']) {
    test(`OSR-417 Add appends at the root on ${gesture}, ${scenario}`, async ({ page }) => {
      await mount(page, content, null, addConfig, false, { ...appendPolicy, mode });
      await settled(page);
      const before = await editorState(page);
      expect(before).toMatchObject({ selection: null, dirty: false, history: { undo_entries: '0' } });
      expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
      const button = action(page, 'add');
      if (gesture === 'pointer') await button.click();
      else if (gesture === 'accessible click') await button.evaluate(b => b.click());
      else await button.press(gesture);
      const option = page.getByRole('option', { name: 'Heading 2' });
      await expect(option).toBeFocused();
      await expect(option).toHaveAttribute('aria-disabled', 'false');
      const end = { kind: 'child', parent: before.root, index: content.length, affinity: 'after' };
      expect(await editorState(page)).toMatchObject({
        selection: { anchor: end, focus: end },
        stamp: { revision: before.stamp.revision, selection_epoch: '1' },
        dirty: false,
        history: before.history,
      });
      await page.keyboard.press('Enter');
      await expect.poll(async () => (await snapshot(page)).content).toEqual([
        ...content,
        { type: 'heading', attrs: { level: 2 }, content: [] },
      ]);
      expect((await editorState(page)).history.undo_entries).toBe('1');
      await history(page, 'undo');
      expect((await snapshot(page)).content).toEqual(content);
    });
  }
}

test('OSR-417 no implicit selection without opt-in', async ({ page }) => {
  await mount(page, [emptyParagraph], null, addConfig);
  const before = await editorState(page);
  await action(page, 'add').click();
  await expect(page.getByRole('option')).toHaveAttribute('aria-disabled', 'true');
  expect(await editorState(page)).toEqual(before);
});

test('OSR-417 Add without slash supports the same policy and Escape does not edit', async ({ page }) => {
  await mount(page, [p('A')], null, { ...addConfig, slash: false }, false, appendPolicy);
  await action(page, 'add').press('Space');
  await expect(page.getByRole('option')).toBeFocused();
  await expect(page.getByRole('option')).toHaveAttribute('aria-disabled', 'false');
  await page.keyboard.press('Escape');
  await settled(page);
  expect(await editorState(page)).toMatchObject({
    selection: { focus: { kind: 'child', index: 1 } },
    dirty: false,
    history: { undo_entries: '0' },
  });
});

for (const range of [false, true]) {
  test(`OSR-417 Add respects an existing ${range ? 'range' : 'caret'}`, async ({ page }) => {
    await mount(page, [p('A'), p('B')], [0, 0], addConfig, range, appendPolicy);
    const before = await editorState(page);
    await action(page, 'add').click();
    await expect(page.getByRole('option')).toBeVisible();
    expect(await editorState(page)).toEqual(before);
  });
}

for (const blocker of ['readOnly', 'disabled', 'pending', 'composition', 'modified click']) {
  test(`OSR-417 no implicit end during ${blocker} or replay afterwards`, async ({ page }) => {
    await mount(page, [p('A')], null, addConfig, false, appendPolicy);
    const before = await editorState(page);
    const result = await page.evaluate(blocker => {
      const { editor, element, controls } = window.host;
      const add = document.querySelector('.ui-fixture [data-editor-ui-control="add"]');
      let release = () => {};
      if (blocker === 'pending') {
        const held = editor.hostRequests.capture();
        if (held.status !== 'captured') throw Error(JSON.stringify(held));
        release = () => {
          if (!editor.hostRequests.release(held.request)) throw Error('Lost host request');
        };
      } else if (blocker === 'composition') {
        element.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
        release = () => element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
      } else if (blocker !== 'modified click') {
        if (editor.setInteractionMode(blocker).status !== 'updated') throw Error('Mode');
        release = () => editor.setInteractionMode('editable');
      }
      const blocked = editor.hostRequests.status().status;
      if (blocker === 'modified click') add.dispatchEvent(new MouseEvent('click', { ctrlKey: true, bubbles: true }));
      else add.click();
      const expanded = add.getAttribute('aria-expanded');
      release();
      controls.refresh();
      return { blocked, expanded };
    }, blocker);
    expect(result.expanded).toBe('false');
    if (['readOnly', 'disabled', 'composition'].includes(blocker)) expect(result.blocked).toBe('dom_refused');
    await settled(page);
    expect(await editorState(page)).toEqual(before);
    await expect(page.getByRole('option')).toHaveCount(0);
    expect(await page.evaluate(() => window.host.editor.resources().hostRequests.pending)).toBe(0);
  });
}

test('OSR-417 a newer selection during or after preparation invalidates the gesture', async ({ page }) => {
  await mount(page, [p('A')], null, addConfig, false, appendPolicy);
  const button = action(page, 'add');
  await button.hover();
  await page.mouse.down();
  expect((await editorState(page)).selection?.focus).toMatchObject({ kind: 'child', index: 1 });
  const clear = () => {
    const { editor } = window.host;
    return editor.submit({ kind: 'set_selection', stamp: editor.capture(), selection: null }).status;
  };
  expect(await page.evaluate(clear)).toBe('completed');
  await page.mouse.up();
  await settled(page);
  await expect(page.getByRole('option')).toHaveCount(0);
  expect((await editorState(page)).selection).toBeNull();

  // A subscriber can also submit a newer stamp synchronously during set_selection.
  await page.evaluate(() => {
    const { editor } = window.host;
    let once = true;
    editor.subscribe(() => {
      if (!once) return;
      once = false;
      window.raced = editor.submit({ kind: 'set_selection', stamp: editor.capture(), selection: null }).status;
    });
  });
  await button.evaluate(b => b.click());
  await settled(page);
  expect(await page.evaluate(() => window.raced)).toBe('queued');
  await expect(page.getByRole('option')).toHaveCount(0);
  expect(await editorState(page)).toMatchObject({ selection: null, dirty: false, history: { undo_entries: '0' } });
  expect(await page.evaluate(() => window.host.editor.resources().hostRequests.pending)).toBe(0);
});

test('OSR-417 Tab from the empty editor must not pin a missing position for Add', async ({ page }) => {
  await mount(page, [emptyParagraph], null, addConfig, false, appendPolicy);
  const button = action(page, 'add');
  await page.evaluate(() => {
    const { element, editor } = window.host;
    element.focus();
    editor.submit({ kind: 'set_selection', stamp: editor.capture(), selection: null });
    window.getSelection().removeAllRanges();
  });
  await expect(page.locator('.ui-fixture-editor')).toBeFocused();
  for (let i = 0; i < 6 && !(await button.evaluate(b => b === document.activeElement)); i++) {
    await page.keyboard.press('Tab');
  }
  await expect(button).toBeFocused();
  // Chromium may establish a caret in the paragraph as the editor loses focus.
  const before = await editorState(page);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('option')).toHaveAttribute('aria-disabled', 'false');
  const end = { kind: 'child', parent: before.root, index: 1, affinity: 'after' };
  expect((await editorState(page)).selection).toEqual(before.selection ?? { anchor: end, focus: end });
});

test('OSR-417 a composing key on Add cannot select the end', async ({ page }) => {
  await mount(page, [emptyParagraph], null, addConfig, false, appendPolicy);
  const button = action(page, 'add');
  await button.focus();
  for (const key of ['Enter', ' ']) await button.dispatchEvent('keydown', { key, isComposing: true });
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  expect((await editorState(page)).selection).toBeNull();
});

test('OSR-417 rejects an ambiguous fallback', async ({ page }) => {
  await expect(mount(page, [emptyParagraph], null, addConfig, false, { addFallback: true })).rejects.toThrow(
    'ui.invalid_options',
  );
});

const row = type => ({
  type: 'table_row',
  content: Array.from({ length: 2 }, () => ({ type, content: [{ type: 'paragraph', content: [] }] })),
});
for (const [id, en, ru, term, block] of [
  ['table', 'Table', 'Таблица', 'cells', { type: 'table', content: [row('table_header'), row('table_cell')] }],
  ['verse', 'Verse', 'Стих', 'poetry', { type: 'verse', content: [{ type: 'verse_line', content: [] }] }],
  [
    'author-note',
    'Author note',
    'Примечание автора',
    'callout',
    { type: 'literary_block', attrs: { kind: 'author_note' }, content: [emptyParagraph] },
  ],
  [
    'warning',
    'Warning',
    'Предупреждение',
    'alert',
    { type: 'warning', attrs: { kind: 'general' }, content: [emptyParagraph] },
  ],
  [
    'content-warning',
    'Content warning',
    'О содержании',
    'sensitive',
    { type: 'warning', attrs: { kind: 'content' }, content: [emptyParagraph] },
  ],
]) {
  for (const modern of [false, true])
    test(
      'OSR-356 Add and slash insert ' +
        id +
        ' in KWDJ ' +
        (modern ? '1.1' : '1.0') +
        ' with one Undo and a usable caret',
      async ({ page }) => {
        const mode = id === 'verse' ? 'poetry' : 'prose';
        const before = await mount(page, [p('Oak ')], [0, 0], { toolbar: [] }, false, { mode, modern });
        await action(page, 'add').click();
        await expect(page.getByRole('option')).toHaveCount(14);
        await page.evaluate(() => window.host.controls.setLocale('ru'));
        const option = page.getByRole('option', { name: ru, exact: true });
        await expect(option).toHaveAttribute('aria-disabled', 'false');
        await option.click();
        const inserted = [p('Oak '), block];
        await expect.poll(async () => (await snapshot(page)).content).toEqual(inserted);
        await history(page, 'undo');
        expect((await snapshot(page)).content).toEqual(before.content);
        await page.evaluate(() => window.host.controls.setLocale('en'));
        await page.evaluate(() => window.host.focus());
        await page.keyboard.type('/' + term);
        await settled(page);
        await expect(page.getByRole('option')).toHaveText([en]);
        const query = await snapshot(page);
        await page.keyboard.press('Enter');
        await expect.poll(async () => (await snapshot(page)).content).toEqual(inserted);
        await history(page, 'undo');
        const restored = await snapshot(page);
        expect(restored.content).toEqual(query.content);
        expect(restored.selection).toEqual(query.selection);
        await history(page, 'redo');
        await page.evaluate(() => window.host.focus());
        await page.keyboard.type('Q');
        const typed = structuredClone(inserted);
        const body = id === 'table' ? typed[1].content[1].content[0].content[0] : typed[1].content[0];
        body.content = p('Q').content;
        await expect.poll(async () => (await snapshot(page)).content).toEqual(typed);
      },
    );
}

for (const picker of ['Add', 'slash']) {
  test('OSR-356 ' + picker + ' keeps the keyboard choice visible when the viewport shrinks', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 1350 });
    await mount(page, [p('Oak ')], [0, 0], { toolbar: [] });
    if (picker === 'Add') await action(page, 'add').click();
    else await page.keyboard.press('/');
    const last = page.getByRole('option').last();
    await expect(last).toHaveText('Content warning');
    await page.keyboard.press('ArrowUp');
    await expect(last).toHaveAttribute('aria-selected', 'true');
    await expect(last).toBeInViewport({ ratio: 1 });
    const before = await snapshot(page);
    await page.setViewportSize({ width: 900, height: 410 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(last).toBeInViewport({ ratio: 1, timeout: 1800 });
    await expect(last).toHaveAttribute('aria-selected', 'true');
    expect(await snapshot(page)).toEqual(before);
  });
  test('OSR-356 ' + picker + ' keeps the last row reachable on a short screen', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 410 });
    await mount(page, [p('Oak ')], [0, 0], { toolbar: [] });
    if (picker === 'Add') await action(page, 'add').click();
    else await page.keyboard.press('/');
    const popup = page.locator('.kw-ui-slash:visible');
    await expect(popup.getByRole('option')).toHaveCount(14);
    const last = popup.getByRole('option').last();
    const visible = () =>
      last.evaluate(row => {
        const option = row.getBoundingClientRect();
        const list = row.closest('.kw-ui-slash').getBoundingClientRect();
        return option.top >= list.top && option.bottom <= list.bottom;
      });
    expect(await visible()).toBe(false);
    // Some engines target the scrolling container for a scrollbar press.
    await popup.dispatchEvent('pointerdown', { pointerId: 18, button: 0, bubbles: true });
    await popup.dispatchEvent('pointerup', { pointerId: 18, button: 0, bubbles: true });
    await expect(popup).toBeVisible({ timeout: 1000 });
    const scrollEvents = await popup.evaluate(async menu => {
      let count = 0;
      const scrolled = () => count++;
      menu.addEventListener('scroll', scrolled);
      menu.scrollTop = menu.scrollHeight;
      for (let i = 0; i < 6; i++) await new Promise(resolve => requestAnimationFrame(resolve));
      menu.removeEventListener('scroll', scrolled);
      return count;
    });
    expect(scrollEvents).toBe(1);
    expect(await visible()).toBe(true);
    await expect(last).toBeInViewport({ ratio: 1, timeout: 1200 });
    await page.keyboard.press('ArrowDown');
    expect(await visible()).toBe(false);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    expect(await visible()).toBe(true);
    await expect(last).toHaveAttribute('aria-selected', 'true');
    await expect(last).toBeInViewport({ ratio: 1 });
    await last.click();
    await expect
      .poll(async () => (await snapshot(page)).content)
      .toEqual([p('Oak '), { type: 'warning', attrs: { kind: 'content' }, content: [emptyParagraph] }]);
  });
}

test('OSR-356 verse is unavailable in prose without consuming the literal', async ({ page }) => {
  await mount(page, [p('Oak ')], [0, 0], { toolbar: [] });
  await page.keyboard.type('/verse');
  await settled(page);
  const option = page.getByRole('option');
  await expect(option).toHaveAttribute('aria-disabled', 'true');
  await expect(option).toContainText('kwdj.command_poetry_unavailable');
  const before = await snapshot(page);
  await page.keyboard.press('Enter');
  expect(await snapshot(page)).toEqual(before);
  expect(await page.evaluate(() => window.host.events)).toEqual([]);
});

test('OSR-356 a nested table refuses without a partial cut in a cell', async ({ page }) => {
  const table = { type: 'table', content: [row('table_header'), row('table_cell')] };
  table.content[1].content[0].content = [p('Cell ')];
  await mount(page, [table], [0, 1, 0, 0, 0], { toolbar: [] }, false, { modern: true });
  await page.keyboard.type('/cells');
  await settled(page);
  const option = page.getByRole('option');
  await expect(option).toHaveAttribute('aria-disabled', 'true');
  await expect(option).toContainText('kwdj.nested_table');
  const before = await snapshot(page);
  await page.keyboard.press('Enter');
  expect(await snapshot(page)).toEqual(before);
  expect(await page.evaluate(() => window.host.events)).toEqual([]);
});

test('OSR-356 plain Add permits the verse allowlist without slash handling', async ({ page }) => {
  await mount(page, [p('Oak ')], [0, 0], { toolbar: [], insertions: ['verse'], slash: false }, false, {
    mode: 'poetry',
  });
  await action(page, 'add').click();
  await expect(page.getByRole('option')).toHaveText(['Verse']);
  await page.keyboard.press('Enter');
  await expect
    .poll(async () => (await snapshot(page)).content)
    .toEqual([p('Oak '), { type: 'verse', content: [{ type: 'verse_line', content: [] }] }]);
});

test('OSR-356 host refusal at activation preserves the query without a submitted event', async ({ page }) => {
  await mount(page, [p('Oak ')], [0, 0], { toolbar: [] }, false, { hostPolicy: true });
  await page.keyboard.type('/table');
  await settled(page);
  await expect(page.getByRole('option')).toHaveAttribute('aria-disabled', 'false');
  const before = await snapshot(page);
  await page.evaluate(() => {
    window.host.policy.refused = true;
  });
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toContainText('Denied by host');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  expect(await page.evaluate(() => window.host.controls.resources().hostRequests)).toBe(0);
  expect(await snapshot(page)).toEqual(before);
  expect(await page.evaluate(() => window.host.events)).toEqual([]);
});

for (const kind of ['bullet', 'ordered', 'task']) {
  test(
    'OSR-357 ' + kind + ' Nest and Unnest move the whole item, announce the position and undo once',
    async ({ page }) => {
      const list = content => ({
        type: kind + '_list',
        ...(kind === 'ordered' ? { attrs: { start: 4 } } : {}),
        content,
      });
      const item = (content, checked = false) =>
        kind === 'task' ? { type: 'task_item', attrs: { checked }, content } : { type: 'list_item', content };
      const first = item([p('first')]),
        current = item([p('second', [{ type: 'strong' }]), p('tail')], true),
        last = item([p('last')]);
      const parent = children => item([p('outer'), list(children)]);
      const initial = [list([parent([first]), current, last])];
      const nested = [list([parent([first, current]), last])];
      const before = await mount(page, initial, [0, 1, 0, 0], { toolbar: ['strong'] });
      await action(page, 'move').focus();
      await page.keyboard.press('Alt+ArrowRight');
      await expect.poll(async () => (await snapshot(page)).content).toEqual(nested);
      const result = await snapshot(page);
      expect(result.selection).toEqual(before.selection);
      expect(result.history.undo_entries).toBe('1');
      await expect(page.getByRole('status')).toContainText('position 2');
      await expect(action(page, 'move')).toBeFocused();
      await history(page, 'undo');
      expect((await snapshot(page)).content).toEqual(before.content);
      await history(page, 'redo');
      expect((await snapshot(page)).content).toEqual(nested);
      await action(page, 'move').click();
      await action(page, 'unnest').click();
      await expect.poll(async () => (await snapshot(page)).content).toEqual(before.content);
      expect((await snapshot(page)).history.undo_entries).toBe('2');
      await history(page, 'undo');
      expect((await snapshot(page)).content).toEqual(nested);
      expect(await page.evaluate(() => window.host.events)).toEqual([
        ['submitted', 'nest'],
        ['submitted', 'unnest'],
      ]);
    },
  );
}

test('OSR-357 flat siblings and outermost list explain both refusals without a mutation', async ({ page }) => {
  const before = await mount(
    page,
    [{ type: 'bullet_list', content: ['a', 'b'].map(t => ({ type: 'list_item', content: [p(t)] })) }],
    [0, 1, 0, 0],
    { toolbar: [] },
  );
  await action(page, 'move').click();
  await expect(action(page, 'nest')).toHaveAccessibleName('Nest (list item 2)');
  await expect(action(page, 'nest')).toHaveAccessibleDescription(/previous item.*sublist/i);
  await expect(action(page, 'unnest')).toHaveAccessibleDescription(/outermost list/i);
  await action(page, 'nest').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toContainText(/sublist/i);
  await page.evaluate(() => window.host.controls.setLocale('ru'));
  await expect(action(page, 'nest')).toBeFocused();
  await expect(action(page, 'nest')).toHaveAccessibleName('Внутрь (пункт 2)');
  await expect(action(page, 'nest')).toHaveAccessibleDescription(/предыдущ.*вложенн/i);
  await expect(action(page, 'unnest')).toHaveAccessibleDescription(/верхн.*уровн/i);
  await expect(page.getByRole('status')).toContainText(/предыдущ.*вложенн/i);
  expect(await snapshot(page)).toEqual(before);
  expect(await page.evaluate(() => window.host.events.filter(([s]) => s === 'submitted'))).toEqual([]);
});

test('OSR-357 OSR-393 contextual table action updates one icon and label for the current cell', async ({ page }) => {
  const before = await mount(
    page,
    [
      {
        type: 'table',
        content: [
          { type: 'table_row', content: [{ type: 'table_header', content: [p('Head')] }] },
          { type: 'table_row', content: [{ type: 'table_cell', content: [p('Cell')] }] },
        ],
      },
    ],
    [0, 1, 0, 0, 0],
    { toolbar: ['emphasis', 'set-table-cell-align'], insertions: [] },
    false,
    { icons: { 'set-table-cell-align': '#ink' } },
  );
  const buttons = page.getByRole('toolbar').getByRole('button');
  const align = action(page, 'set-table-cell-align');
  await decorated(align, 'Center cell content');
  await expect(buttons).toHaveText(['Italic', 'Center cell content']);
  await expect(action(page, 'add')).toHaveAttribute('aria-disabled', 'true');
  await action(page, 'set-table-cell-align').click();
  await expect(buttons).toHaveText(['Italic', 'Align cell content right']);
  await decorated(align, 'Align cell content right');
  const expected = structuredClone(before.content);
  expected[0].content[1].content[0].attrs = { align: 'center' };
  expect((await snapshot(page)).content).toEqual(expected);
  await history(page, 'undo');
  expect((await snapshot(page)).content).toEqual(before.content);
  await decorated(align, 'Center cell content');
  await page.evaluate(() => window.host.replace([{ type: 'paragraph', content: [{ type: 'text', text: 'End' }] }]));
  await expect(align).toHaveCount(0);
});

for (const [name, items, reason] of [
  ['empty list', ['a'], /cannot be left empty/i],
  ['reordering siblings', ['a', 'b'], /reorder the text/i],
])
  test('OSR-357 Unnest prevents ' + name, async ({ page }) => {
    const inner = { type: 'bullet_list', content: items.map(t => ({ type: 'list_item', content: [p(t)] })) };
    const before = await mount(
      page,
      [{ type: 'bullet_list', content: [{ type: 'list_item', content: [p('outer'), inner] }] }],
      [0, 0, 1, 0, 0, 0],
      { moves: ['unnest'], toolbar: [] },
    );
    await action(page, 'move').click();
    await expect(page.getByRole('menuitem')).toHaveAccessibleDescription(reason);
    await expect(action(page, 'unnest')).toHaveAttribute('aria-disabled', 'true');
    await page.keyboard.press('Alt+ArrowLeft');
    expect(await snapshot(page)).toEqual(before);
  });
