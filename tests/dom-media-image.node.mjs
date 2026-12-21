// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveImageUrl } from '../packages/dom/dist/image-presentation.js';
import { createKwdjRenderers, createKwdjTypingRenderers, kwdjBasicRenderers } from '@klenwriter/editor-kwdj/dom';

const base = 'http://editor.example.test/article/edit';
const origin = new URL(base).origin;

test('media URL permits explicit HTTPS and host-relative HTTP(S) paths', () => {
  for (const [value, expected] of [
    ['https://cdn.example.test/a.png', 'https://cdn.example.test/a.png'],
    ['/media/a.png', origin + '/media/a.png'],
    ['../media/a.png?t=1', origin + '/media/a.png?t=1'],
    ['media/a b.png', origin + '/article/media/a%20b.png'],
  ]) assert.equal(resolveImageUrl(value, base, origin), expected);
  assert.equal(resolveImageUrl('/a', 'https://editor.example.test/', 'https://editor.example.test'), 'https://editor.example.test/a');
});

test('media URL rejects unsupported schemes, ambiguous authorities and external bases', () => {
  for (const value of ['', ' ', '//other.example.test/a', 'https:/a', 'https:///a',
    'http://editor.example.test/a', 'data:text/plain,image', 'javascript:void(0)',
    'blob:https://editor.example.test/id', 'file:///a', '/\\other.example.test/a', '/a\tb']) {
    assert.equal(resolveImageUrl(value, base, origin), null, value);
  }
  assert.equal(resolveImageUrl('/a', 'https://cdn.example.test/', origin), null);
});

const typeId = 'org.klenwriter.kwdj/media_image';
const stringAttr = value => ({ kind: 'string', value });
const attributes = { align: stringAttr('center'), alt: stringAttr('Island'), media_asset_id: stringAttr('asset-id') };
const present = (catalog, attrs = attributes) => catalog.definition.nodes[typeId].present({ type_id: typeId, attributes: attrs });

test('both KWDJ factories preserve legacy placeholders and validate the node before invoking the host', () => {
  const fallback = present(kwdjBasicRenderers);
  assert.deepEqual(fallback, { tag: 'div', classes: ['editor-media-placeholder', 'editor-media-center'],
    attributes: { role: 'group', 'aria-label': 'Island' } });
  for (const factory of [createKwdjRenderers, createKwdjTypingRenderers]) {
    assert.deepEqual(present(factory()), fallback);
    assert.deepEqual(present(factory({ resolveMediaImageUrl() { throw Error('unavailable'); } })), fallback);
    const requests = [];
    const catalog = factory({ resolveMediaImageUrl(id) { requests.push(id); return '/images/a.png'; } });
    assert.equal(present(catalog, { ...attributes, align: stringAttr('invalid') }).status, 'dom_refused');
    assert.equal(present(catalog, { ...attributes, media_asset_id: undefined }).status, 'dom_refused');
    assert.deepEqual(present(catalog).image, { src: '/images/a.png', alt: 'Island' });
    assert.deepEqual(requests, ['asset-id']);
  }
});
