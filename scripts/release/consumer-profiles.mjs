// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Copied into the clean npm consumer so every import resolves its installed archives.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createKwdjRenderers } from '@klenwriter/editor-kwdj/dom';
import { createEditor, loadSdkV2, sdkBuildId } from '@klenwriter/editor-sdk';

const wasm = await readFile(new URL(import.meta.resolve('@klenwriter/editor-wasm/artifact.wasm')));
const module = await loadSdkV2({ wasm });
const profiles = [];
for (const [filename, version] of [['registry.json', '1.0.0'], ['registry-1.1.json', '1.1.0']]) {
  const bytes = await readFile(new URL(import.meta.resolve('@klenwriter/editor-kwdj/' + filename)));
  const legacy = version === '1.0.0';
  const renderers = legacy ? createKwdjRenderers() : createKwdjRenderers({ profileVersion: version });
  const profile = renderers.definition.binding.profile;
  assert.equal(profile.profile_version, version);
  const table = { type: 'table', content: [{ type: 'table_row', content: [
    { type: 'table_cell', content: [{ type: 'paragraph', content: [] }] },
  ] }] };
  if (!legacy) table.attrs = { caption: 'Sample caption' };
  const document = { schema: 'klenwriter.document', schema_version: 1, profile: 'prose', content: [table] };
  const editor = createEditor({
    input: new TextEncoder().encode(JSON.stringify(document)), loader: async () => module,
    options: { abi: 'editor-sdk/2', build_id: sdkBuildId, profile, registry_json: bytes.toString('utf8'),
      admission: 'validate', access: 'editable',
      profile_options_json: JSON.stringify({ identities: { media: [], references: [] }, limits: null }) },
  });
  try {
    const ready = await editor.ready;
    assert.equal(ready.status, 'ok', JSON.stringify(ready));
    const saved = editor.submit({ kind: 'snapshot', stamp: editor.capture(), max_bytes: 16384 }).response;
    assert.equal(saved.status, 'ok', JSON.stringify(saved));
    assert.deepEqual(JSON.parse(saved.value.canonical_json), document);
    editor.submit({ kind: 'release_snapshot', handle: saved.value.handle });
    profiles.push({ version, sha256: createHash('sha256').update(bytes).digest('hex') });
  } finally {
    editor.destroy();
  }
}
console.log(JSON.stringify(profiles));
