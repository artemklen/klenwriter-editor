// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { expect, test } from '@playwright/test';

const assetId = '41111111-1111-4111-8111-111111111111';
const imageUrl = '/favicon.ico?fixture=media-image';
const paragraph = text => ({ content: [{ text, type: 'text' }], type: 'paragraph' });
const documentWith = content => JSON.stringify({ content, profile: 'prose', schema: 'klenwriter.document', schema_version: 1 });
const initial = documentWith([paragraph('Before'), paragraph('Caption')]);
const media = (align, decorative = false) => ({
  attrs: { align, ...(decorative ? { decorative: true } : { alt: 'Island' }), media_asset_id: assetId },
  type: 'media_image',
});

test.use({ viewport: { width: 960, height: 720 } });
test.beforeEach(async ({ page }) => {
  // Use the one image path allowed by this fixture's existing CSP.
  await page.route('**/favicon.ico?fixture=media-image', route => route.fulfill({
    contentType: 'image/gif',
    body: Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'),
  }));
  await page.goto('/ui');
});

async function open(page, { source = initial, resolver = 'resolved', typing = false } = {}) {
  await page.evaluate(async ({ source, resolver, typing, assetId, imageUrl }) => {
    const { mountEditor } = await import('@klenwriter/editor-dom');
    const { loadSdkV2 } = await import('@klenwriter/editor-sdk');
    const { kwdjCommand } = await import('@klenwriter/editor-kwdj');
    const catalogs = await import('@klenwriter/editor-kwdj/dom');
    const packet = await (await fetch('/extensions-packet.json')).json();
    const sdk = await loadSdkV2();
    window.mediaFixture?.close();
    const element = document.createElement('div');
    element.id = 'image-editor';
    document.body.append(element);
    const options = {
      abi: 'editor-sdk/2', build_id: sdk.manifest.build_id,
      profile: typing ? packet.kwdjTypingProfile : packet.kwdjProfile,
      registry_json: typing ? packet.kwdjTypingRegistryJson : packet.kwdjRegistryJson,
      access: 'editable', admission: 'validate',
      profile_options_json: JSON.stringify({
        identities: { media: [{ id: assetId, status: 'exists' }], references: [] }, limits: null,
        ...(typing ? { typing_rules: { version: 1, locale: 'en', rules: null, limits: null } } : {}),
      }),
    };
    const resolveMediaImageUrl = id => {
      if (id !== assetId || resolver === 'missing') return null;
      if (resolver === 'refused') return 'data:text/plain,unavailable';
      return imageUrl;
    };
    const renderers = typing ? catalogs.createKwdjTypingRenderers({ resolveMediaImageUrl })
      : resolver === 'legacy' ? catalogs.kwdjBasicRenderers : catalogs.createKwdjRenderers({ resolveMediaImageUrl });
    const editor = mountEditor({ element, renderers, editor: { input: new TextEncoder().encode(source), options, loader: async () => sdk } });
    const ready = await editor.ready;
    if (ready.status !== 'ready') throw Error(JSON.stringify(ready));
    const ok = reply => {
      if (reply.status !== 'ok') throw Error(JSON.stringify(reply));
      return reply.value;
    };
    async function submit(request) {
      const result = editor.submit(request.kind === 'release_snapshot' ? request : { stamp: editor.capture(), ...request });
      return ok(result.status === 'queued' ? await result.completion : result.response);
    }
    function nodeAt(path) {
      let id = ok(editor.read({ kind: 'state' })).state.root;
      for (const index of path) id = ok(editor.read({ kind: 'node', node: id, stamp: editor.capture() })).node.children[index];
      return id;
    }
    async function select(path, from, to = from) {
      element.focus();
      const node = nodeAt(path);
      const point = offset => ({ kind: 'text', node, offset, affinity: 'after' });
      await submit({ kind: 'set_selection', selection: { anchor: point(from), focus: point(to) } });
    }
    window.mediaFixture = {
      select,
      async insert(align) {
        await select([0, 0], 1);
        await submit({ kind: 'command', history_hint: { kind: 'isolated' }, command: kwdjCommand({
          kind: 'insert_media', media_asset_id: assetId, align, accessibility: { kind: 'alt', alt: 'Island' },
          placement: { kind: 'after_root_block', node: nodeAt([0]) },
        }) });
      },
      async canonical() {
        const snapshot = await submit({ kind: 'snapshot', max_bytes: 8192 });
        await submit({ kind: 'release_snapshot', handle: snapshot.handle });
        return snapshot.canonical_json;
      },
      close() { editor.destroy(); element.remove(); },
    };
  }, { source, resolver, typing, assetId, imageUrl });
}
const canonical = page => page.evaluate(() => window.mediaFixture.canonical());
const select = (page, path, from, to) => page.evaluate(({ path, from, to }) => window.mediaFixture.select(path, from, to), { path, from, to });
const surface = page => page.locator('#image-editor');

for (const align of ['none', 'center', 'wide']) {
  test(`media_image ${align} loads at the placeholder's position after insertion and reopening`, async ({ page }) => {
    const source = documentWith([paragraph('Before'), media(align), paragraph('Caption')]);
    await open(page, { source, resolver: 'legacy' });
    const old = await surface(page).locator('.editor-media-placeholder').evaluate(block => {
      const pseudo = getComputedStyle(block, '::before');
      const box = block.getBoundingClientRect();
      return { left: box.x, available: box.width, width: parseFloat(pseudo.width) };
    });
    expect(old.width).toBe(align === 'wide' ? old.available : 288);
    await open(page, { typing: true });
    await page.evaluate(align => window.mediaFixture.insert(align), align);
    for (const phase of ['inserted', 'reopened']) {
      const snapshot = await canonical(page);
      expect(snapshot).toBe(source);
      if (phase === 'reopened') await open(page, { source: snapshot, typing: true });
      const image = surface(page).getByRole('img', { name: 'Island', exact: true });
      await expect(image).toBeVisible();
      await expect(image).toHaveJSProperty('naturalWidth', 1);
      await expect(image).toHaveJSProperty('src', new URL(imageUrl, page.url()).href);
      await expect(surface(page).locator('.editor-media-placeholder')).toHaveCount(0);
      await expect(surface(page).getByRole('group')).toHaveCount(0);
      const box = await image.boundingBox();
      expect(box.width).toBeCloseTo(old.width, 1);
      expect(box.x).toBeCloseTo(old.left + (align === 'center' ? (old.available - old.width) / 2 : 0), 1);
    }
    expect(await canonical(page)).toBe(source);
  });
}

test('decorative image has no accessible name or group and preserves a stored child paragraph', async ({ page }) => {
  const block = { attrs: media('center', true).attrs, content: [paragraph('Caption')], type: 'media_image' };
  await open(page, { source: documentWith([block]) });
  const editor = surface(page);
  const image = editor.locator('img');
  await expect(image).toHaveJSProperty('naturalWidth', 1);
  await expect(image).toHaveAttribute('alt', '');
  await expect(editor.getByRole('img')).toHaveCount(0);
  await expect(editor.getByRole('group')).toHaveCount(0);
  expect(await editor.ariaSnapshot()).not.toMatch(/\b(img|group)\b/);
  await expect(image).toHaveJSProperty('isContentEditable', false);
  await select(page, [0, 0, 0], 7);
  await page.keyboard.type('!');
  expect(await canonical(page)).toBe(documentWith([{ ...block, content: [paragraph('Caption!')] }]));
});

for (const resolver of ['resolved', 'legacy', 'missing', 'refused', 'load-error']) {
  test(`media_image ${resolver} preserves keyboard editing on both sides`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    if (resolver === 'load-error') {
      await page.route('**/favicon.ico?fixture=media-image', route => route.fulfill({ status: 404, body: '' }));
    }
    const source = documentWith([paragraph('Before'), media('none'), paragraph('Caption')]);
    await open(page, { source, resolver });
    const editor = surface(page);
    if (resolver === 'resolved') {
      const image = editor.getByRole('img', { name: 'Island' });
      await expect(image).toHaveJSProperty('naturalWidth', 1);
      await image.click();
      expect(await image.evaluate(el => el.contains(getSelection().focusNode))).toBe(false);
    } else {
      await expect(editor.locator('.editor-media-placeholder')).toHaveAccessibleName('Island');
      await expect(editor.locator('img')).toHaveCount(0);
    }
    await select(page, [0, 0], 6);
    await page.keyboard.press('Delete');
    expect(await canonical(page)).toBe(source);
    await select(page, [2, 0], 0);
    await page.keyboard.press('Backspace');
    expect(await canonical(page)).toBe(source);
    await select(page, [2, 0], 3, 7);
    expect(await page.evaluate(() => getSelection().toString())).toBe('tion');
    await page.keyboard.type('tured');
    await select(page, [0, 0], 6);
    await page.keyboard.type('!');
    expect(await canonical(page)).toBe(documentWith([paragraph('Before!'), media('none'), paragraph('Captured')]));
    expect(errors).toEqual([]);
  });
}
