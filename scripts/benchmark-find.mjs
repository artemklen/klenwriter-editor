// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Run node scripts/benchmark-find.mjs after npm run build. Outputs JSONL
// in milliseconds. Compare median and nearest-rank p95 on the same host.
// No timing thresholds in CI. Measure ordinary edits in the 30k-word chapter.
// --stress-edits also edits the paragraph with 4000 active highlights. On
// older revisions this optional stress run can take hours in WebKit.
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { chromium, firefox, webkit } from '@playwright/test';

const sizes = [1, 100, 500, 1000, 2000, 4000, 'chapter'];
const server = fork('scripts/workspace-server.mjs');
try {
  const ready = await Promise.race([once(server, 'message'), once(server, 'exit')]);
  if (ready[0]?.kind !== 'workspace-fixture-ready') throw Error('Workspace server did not start');
  for (const engine of [chromium, firefox, webkit]) {
    const browser = await engine.launch();
    try {
      for (const size of sizes) {
        const page = await browser.newPage({ viewport: { width: 1000, height: 720 } });
        await page.goto('http://127.0.0.1:4174/ui');
        const samples = await page.evaluate(measure, { size, stress: process.argv.includes('--stress-edits') });
        await page.close();
        console.log(JSON.stringify({ engine: engine.name(), version: browser.version(), size, ...samples }));
      }
    } finally { await browser.close(); }
  }
} finally { server.kill(); }

async function measure({ size, stress }) {
  const [wasm, dom, kwdj, ui, render, packet] = await Promise.all([
    import('@klenwriter/editor-wasm'), import('@klenwriter/editor-dom'), import('@klenwriter/editor-kwdj'),
    import('@klenwriter/editor-ui'), import('@klenwriter/editor-kwdj/dom'),
    fetch('/extensions-packet.json').then(r => r.json()),
  ]);
  const { sdk } = await wasm.loadSdkV2WithKwdjTools();
  const marks = [{ type: 'strong' }];
  // Keep the text identical while varying only formatting boundaries.
  const content = size === 'chapter'
    ? Array.from({ length: 300 }, () => ({
      type: 'paragraph', content: [{ type: 'text', text: 'кот ' + 'лето лес река '.repeat(33) }],
    }))
    : [{ type: 'paragraph', content: Array.from({ length: size }, (_, index) => ({
      type: 'text', text: 'кот '.repeat(4000 / size), ...(index % 2 ? { marks } : {}),
    })) }];
  const source = { schema: 'klenwriter.document', schema_version: 1, profile: 'prose', content };
  const expected = size === 'chapter' ? 300 : 4000;
  const div = () => document.createElement('div');
  const element = div(), toolbar = div(), gutter = div(), entry = div();
  document.body.append(toolbar, element, gutter, entry);
  element.className = 'ui-fixture-editor';
  const editor = dom.mountEditor({
    element, renderers: render.kwdjBasicRenderers,
    editor: {
      input: new TextEncoder().encode(JSON.stringify(source)), loader: async () => sdk,
      options: {
        abi: 'editor-sdk/2', build_id: sdk.manifest.build_id, profile: packet.kwdjProfile,
        admission: 'validate', access: 'editable', registry_json: packet.kwdjRegistryJson,
        profile_options_json: JSON.stringify({ identities: { media: [], references: [] }, limits: null }),
      },
    },
  });
  if ((await editor.ready).status !== 'ready') throw Error('Mount failed');
  const bar = ui.createEditorUi({
    editor, editorElement: element, slots: { toolbar, gutter, entry }, locale: 'en', find: true,
    profile: () => ({ toolbar: [], insertions: [], blockActions: [], moves: () => [] }),
  });
  if ((await bar.ready).status !== 'ready') throw Error('UI failed');
  const settle = async request => {
    const result = editor.submit({ ...request, stamp: editor.capture() });
    const reply = result.status === 'queued' ? await result.completion : result.response;
    if (reply?.status !== 'ok') throw Error('Submission failed ' + JSON.stringify(reply).slice(0, 300));
  };
  let node = editor.read({ kind: 'state' }).value.state.root;
  for (;;) {
    const leaf = editor.read({ kind: 'node', node, stamp: editor.capture() }).value.node;
    if (leaf.primitive === 'text') break;
    node = leaf.children[0];
  }
  const point = { kind: 'text', node, offset: 0, affinity: 'after' };
  await settle({ kind: 'set_selection', selection: { anchor: point, focus: point } });
  const frames = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  entry.querySelector('[data-editor-ui-find-open]').click();
  await frames();
  const find = entry.querySelector('[data-editor-ui-find]');
  const input = find.querySelector('[data-editor-ui-find-input]');
  const query = value => {
    input.value = value;
    const event = new Event('input', { bubbles: true });
    const start = performance.now();
    input.dispatchEvent(event);
    return performance.now() - start;
  };
  const check = count => {
    const painted = (CSS.highlights.get(find.dataset.highlightMatch)?.size ?? 0)
      + (CSS.highlights.get(find.dataset.highlightCurrent)?.size ?? 0);
    if (Number(find.dataset.count) !== count || painted !== count) throw Error('Missing matches ' + [count, find.dataset.count, painted]);
  };
  const dispatch = [], edit = [];
  // Warm up, then take 20 samples for nearest-rank p95.
  for (let i = -3; i < 20; i++) {
    query('');
    const elapsed = query('кот');
    check(expected);
    if (i >= 0) dispatch.push(elapsed);
    await frames();
  }
  if (size === 'chapter' || stress) {
    // Include command, publication, reread, rematch and two animation frames.
    // A new match proves the search has refreshed on each insertion.
    const command = kwdj.kwdjCommand({ kind: 'insert_text', text: 'кот ' });
    for (let i = -3; i < 20; i++) {
      const start = performance.now();
      await settle({ kind: 'command', command, history_hint: { kind: 'isolated' } });
      await frames();
      const elapsed = performance.now() - start;
      check(expected + 1);
      if (i >= 0) edit.push(elapsed);
      await settle({ kind: 'history', direction: 'undo' });
      await frames();
      check(expected);
    }
  }
  await bar.destroy().settled;
  await editor.destroy().settled;
  return { dispatch, edit };
}
