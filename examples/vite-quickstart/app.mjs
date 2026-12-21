// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { destroy, export as exportDocument, mount } from '@klenwriter/editor';
import '@klenwriter/editor/style.css';
import { createKwdjRenderers } from '@klenwriter/editor-kwdj/dom';
import registry from '@klenwriter/editor-kwdj/registry.json?raw';
import { loadSdkV2, sdkAbiV2, sdkBuildId } from '@klenwriter/editor-sdk';

const actions = document.querySelector('#actions');
const status = document.querySelector('[role="status"]');
const canonical = document.querySelector('#canonical');
const storageKey = 'klenwriter-vite-quickstart';
const renderers = createKwdjRenderers();
let editor;

async function open(input) {
  if (editor) {
    const { sdk } = destroy(editor);
    const closed = sdk.status === 'queued' ? await sdk.completion : sdk.response;
    if (closed.status !== 'ok') throw new Error(closed.status);
  }
  editor = mount({
    element: document.querySelector('#editor'),
    renderers,
    editor: {
      input: new TextEncoder().encode(input),
      loader: () => loadSdkV2(),
      options: {
        abi: sdkAbiV2, build_id: sdkBuildId, admission: 'validate', access: 'editable',
        profile: renderers.definition.binding.profile, registry_json: registry,
        profile_options_json: JSON.stringify({ identities: { media: [], references: [] }, limits: null }),
      },
    },
  });
  const ready = await editor.ready;
  if (ready.status !== 'ready') throw new Error(ready.response?.diagnostic?.code ?? ready.status);
}

async function snapshot() {
  const result = await exportDocument(editor);
  if (result.status !== 'exported') throw new Error(result.status);
  canonical.textContent = result.canonicalJson;
  return result.canonicalJson;
}

async function run(action) {
  actions.disabled = true;
  try {
    status.textContent = await action();
  } catch (error) {
    status.textContent = 'Editor error (' + error.message + ')';
  } finally {
    actions.disabled = editor?.lifecycle !== 'ready';
  }
}

document.querySelector('#save').onclick = () => run(async () => {
  localStorage.setItem(storageKey, await snapshot());
  return 'Saved in this browser';
});

document.querySelector('#reopen').onclick = () => run(async () => {
  const saved = localStorage.getItem(storageKey);
  if (saved === null) return 'No saved document';
  await open(saved);
  await snapshot();
  return 'Reopened saved document';
});

await run(async () => {
  await open(JSON.stringify({
    schema: 'klenwriter.document', schema_version: 1, profile: 'prose',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello, editor.' }] }],
  }));
  return 'Editor ready';
});
