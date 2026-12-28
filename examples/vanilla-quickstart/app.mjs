// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { destroy, export as exportDocument, mountKwdj } from '@klenwriter/editor';
import '@klenwriter/editor/style.css';
import { createKwdjRenderers } from '@klenwriter/editor-kwdj/dom';
import { loadSdkV2, sdkAbiV2, sdkBuildId } from '@klenwriter/editor-sdk';
import registry from './kwdj-registry.json';

const element = document.querySelector('#editor');
const actions = document.querySelector('#actions');
const status = document.querySelector('#status');
const canonical = document.querySelector('#canonical');
const storageKey = 'klenwriter-vanilla-quickstart';
const encoder = new TextEncoder();
const imageId = 'a2222222-2222-4222-8222-222222222222';
const renderers = createKwdjRenderers({ resolveMediaImageUrl: id => id === imageId ? './hills.png' : null });
const initial = JSON.stringify({
  schema: 'klenwriter.document', schema_version: 1, profile: 'prose',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello, editor.' }] }],
});
let editor;

async function open(input) {
  if (editor) {
    const { sdk } = destroy(editor);
    const closed = sdk.status === 'queued' ? await sdk.completion : sdk.response;
    if (closed.status !== 'ok') throw new Error(JSON.stringify(closed));
  }
  editor = mountKwdj({
    element,
    renderers,
    editor: {
      input: encoder.encode(input), loader: () => loadSdkV2(),
      options: {
        abi: sdkAbiV2, build_id: sdkBuildId,
        profile: renderers.definition.binding.profile,
        registry_json: JSON.stringify(registry), admission: 'validate', access: 'editable',
        profile_options_json: JSON.stringify({ identities: { media: [{ id: imageId, status: 'exists' }], references: [] }, limits: null }),
      },
    },
  });
  const ready = await editor.ready;
  if (ready.status !== 'ready') throw new Error(JSON.stringify(ready));
}

async function snapshot() {
  const result = await exportDocument(editor);
  if (result.status !== 'exported') throw new Error(JSON.stringify(result));
  canonical.textContent = result.canonicalJson;
  return result.canonicalJson;
}

function bind(selector, run) {
  document.querySelector(selector).addEventListener('click', async () => {
    actions.disabled = true;
    try {
      status.textContent = await run();
    } catch (error) {
      status.textContent = 'Editor action failed';
      console.error(error);
    } finally {
      actions.disabled = editor.lifecycle !== 'ready';
    }
  });
}

bind('#chapter-sample', async () => {
  await open(JSON.stringify({
    schema: 'klenwriter.document', schema_version: 1, profile: 'poetry',
    content: [
      { type: 'verse', content: [
        { type: 'verse_line', content: [{ type: 'text', text: 'Mist drifts across the lake.' }] },
        { type: 'verse_line', attrs: { indent: 2 }, content: [{ type: 'text', text: 'One boat remains.' }] },
      ] },
      { type: 'table', content: [{ type: 'table_row', content: [
        { type: 'table_cell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'First draft' }] }] },
        { type: 'table_cell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'June' }] }] },
      ] }] },
    ],
  }));
  await snapshot();
  return 'Opened chapter sample';
});
bind('#image-sample', async () => {
  await open(JSON.stringify({
    schema: 'klenwriter.document', schema_version: 1, profile: 'prose',
    content: [
      { type: 'media_image', attrs: { media_asset_id: imageId, align: 'center', alt: 'Sun over green hills' } },
      { type: 'paragraph', content: [{ type: 'text', text: 'A landscape illustration.' }] },
    ],
  }));
  await snapshot();
  return 'Opened image sample';
});
bind('#save', async () => {
  localStorage.setItem(storageKey, await snapshot());
  return 'Saved in this browser';
});
bind('#reopen', async () => {
  const saved = localStorage.getItem(storageKey);
  if (saved === null) return 'No saved document';
  await open(saved);
  await snapshot();
  return 'Reopened saved document';
});

try {
  await open(initial);
  actions.disabled = false;
  status.textContent = 'Editor ready';
} catch (error) {
  status.textContent = 'Could not open editor';
  console.error(error);
}
