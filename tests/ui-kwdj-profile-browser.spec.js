// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const p = (text, marks) => ({ type: 'paragraph', content: [{ type: 'text', text, ...(marks ? { marks } : {}) }] });
const action = (page, id) => page.locator('[data-editor-ui-action="' + id + '"]');
const snapshot = page => page.evaluate(() => window.host.snapshot());
const history = (page, direction) => page.evaluate(direction => window.host.history(direction), direction);
const errors = new WeakMap();

async function mount(page, content, path, options, select = false) {
  errors.set(page, []);
  page.on('pageerror', e => errors.get(page).push(e.message));
  await page.goto('/ui');
  await page.waitForFunction(() => !!window.ui42);
  await page.evaluate(
    async ({ content, path, options, select }) => {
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
      const source = { schema: 'klenwriter.document', schema_version: 1, profile: 'prose', content };
      const editor = dom.mountEditor({
        element,
        renderers: render.kwdjBasicRenderers,
        editor: {
          loader: async () => sdk,
          input: new TextEncoder().encode(JSON.stringify(source)),
          options: {
            abi: 'editor-sdk/2',
            build_id: sdk.manifest.build_id,
            profile: packet.kwdjProfile,
            admission: 'validate',
            access: 'editable',
            registry_json: packet.kwdjRegistryJson,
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
      const target = path.reduce((n, index) => node(n.children[index]), node(state().root));
      const focus = { kind: 'text', node: target.id, offset: target.text.length, affinity: 'after' };
      await submit({
        kind: 'set_selection',
        stamp: editor.capture(),
        selection: { anchor: select ? { ...focus, offset: 0 } : focus, focus },
      });
      const events = [];
      const controls = ui.createEditorUi({
        editor,
        editorElement: element,
        slots: { toolbar, gutter, entry },
        locale: 'en',
        profile: () => kwdj.createKwdjUiProfile(editor, options),
        onResult: r => events.push([r.status, r.action]),
      });
      const status = await controls.ready;
      if (status?.status !== 'ready') throw Error('profile ' + JSON.stringify(status ?? controls));
      window.host = {
        events,
        controls,
        editor,
        element,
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
          const result = await submit({ kind: 'snapshot', stamp: s.stamp, max_bytes: 2097152 });
          await submit({ kind: 'release_snapshot', handle: result.handle });
          return {
            content: JSON.parse(result.canonical_json).content,
            selection: s.selection,
            history: s.history,
            revision: s.stamp.revision,
          };
        },
        async destroy() {
          await controls.destroy().settled;
          await editor.destroy().settled;
          section.remove();
        },
      };
      await window.host.focus();
    },
    { content, path, options, select },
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

test('OSR-357 table actions respect the toolbar allowlist and the current cell', async ({ page }) => {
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
  );
  const buttons = page.getByRole('toolbar').getByRole('button');
  await expect(buttons).toHaveText(['Italic', 'Center cell content']);
  await expect(action(page, 'add')).toHaveAttribute('aria-disabled', 'true');
  await action(page, 'set-table-cell-align').click();
  await expect(buttons).toHaveText(['Italic', 'Align cell content right']);
  const expected = structuredClone(before.content);
  expected[0].content[1].content[0].attrs = { align: 'center' };
  expect((await snapshot(page)).content).toEqual(expected);
  await history(page, 'undo');
  expect((await snapshot(page)).content).toEqual(before.content);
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
