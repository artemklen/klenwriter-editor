// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Run node scripts/benchmark-find.mjs after npm run build. Outputs JSONL
// in milliseconds. Compare median and nearest-rank p95 on the same host.
// No timing thresholds in CI. Measure ordinary edits in the 30k-word chapter.
// --stress-edits also edits the paragraph with 4000 active highlights. On
// older revisions this optional stress run can take hours in WebKit.
// --typing measures actual prefix input on 10k and 60k words instead.
// For Ctrl+V use --typing-x11 on a disposable Linux display (see docs/find.en.md).
import { execFileSync, fork } from 'node:child_process';
import { once } from 'node:events';
import { chromium, firefox, webkit } from '@playwright/test';

const sizes = [1, 100, 500, 1000, 2000, 4000, 'chapter'];
const paste = process.argv.includes('--typing-x11');
const typing = paste || process.argv.includes('--typing');
if (paste && (process.platform !== 'linux' || process.env.WAYLAND_DISPLAY
  || !/^:\d+$/.test(process.env.DISPLAY ?? '') || !/\/xvfb-run\.[^/]+\/Xauthority$/.test(process.env.XAUTHORITY ?? ''))) {
  throw Error('Run --typing-x11 under xvfb-run on an isolated display');
}
execFileSync(process.execPath, ['scripts/prepare-typography-fixture.mjs']);
const server = fork('scripts/workspace-server.mjs');
try {
  const ready = await Promise.race([once(server, 'message'), once(server, 'exit')]);
  if (ready[0]?.kind !== 'workspace-fixture-ready') throw Error('Workspace server did not start');
  for (const engine of typing ? [chromium, webkit] : [chromium, firefox, webkit]) {
    const browser = await engine.launch({ headless: !paste });
    try {
      for (const size of typing ? [100, 600] : sizes) {
        const page = await browser.newPage({ viewport: { width: 1000, height: 720 } });
        await page.goto('http://127.0.0.1:4174/ui');
        const samples = typing ? await measureTyping(page, size)
          : await page.evaluate(measure, { size, stress: process.argv.includes('--stress-edits') });
        await page.close();
        console.log(JSON.stringify({ engine: engine.name(), version: browser.version(), size: typing ? size*100 : size, ...samples }));
      }
    } finally { await browser.close(); }
  }
} finally { server.kill(); }

async function measureTyping(page, rows) {
  await page.evaluate(measure, { size:'chapter', rows });
  if (paste) {
    await page.evaluate(() => {
      const source = document.createElement('textarea');
      source.value = 'кот';
      document.body.append(source);
      source.select();
    });
    await page.keyboard.press('Control+c');
  }
  const samples = {};
  const type = letter => page.keyboard.insertText(letter);
  const erase = () => page.keyboard.press('Backspace');
  for (let i = -3; i < 20; i++) {
    const run = async (action, expected, send) => {
      await send();
      const events = await page.evaluate(values => window.takeInputs(values), expected);
      if (action === 'paste' && events[0].type !== 'insertFromPaste') throw Error('Expected a clipboard paste');
      if (i < 0) return;
      events.forEach((event, index) => {
        const key = action + '/' + (event.query || 'empty');
        (samples[key] ??= []).push({
          ...event, nextInput: index+1 < events.length ? events[index+1].start-event.start : null,
          totalToResult: event.first === null ? null : event.start-events[0].start+event.first,
        });
      });
    };
    await page.evaluate(() => window.resetInput());
    for (const word of ['к','ко','кот']) await run('pause', [word], () => type(word.at(-1)));
    for (const word of ['ко','к','']) await run('erase', [word], erase);
    await run('fast', ['к','ко','кот'], async () => { for (const letter of 'кот') await type(letter); });
    await run('backspace', ['ко','к',''], async () => { for (let n=0;n<3;n++) await erase(); });
    if (paste) await run('paste', ['кот'], () => page.keyboard.press('Control+v'));
    else await run('wholeInput', ['кот'], () => type('кот'));
  }
  await page.evaluate(() => window.finishTyping());
  const summary = {};
  for (const [key, events] of Object.entries(samples)) {
    const metrics = summary[key] = {};
    for (const metric of ['dispatch','first','through2raf','nextInput','totalToResult']) {
      const sorted = events.map(e => e[metric]).filter(Number.isFinite).sort((a,b) => a-b);
      const n = sorted.length;
      metrics[metric] = n ? {n, p50:(sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2,
        p95:sorted[Math.ceil(n*0.95)-1]} : {n};
    }
  }
  return {summary, samples};
}

async function measure({ size, stress, rows }) {
  const [wasm, dom, kwdj, ui, render, packet] = await Promise.all([
    import('@klenwriter/editor-wasm'), import('@klenwriter/editor-dom'), import('@klenwriter/editor-kwdj'),
    import('@klenwriter/editor-ui'), import('@klenwriter/editor-kwdj/dom'),
    fetch('/extensions-packet.json').then(r => r.json()),
  ]);
  const { sdk } = await wasm.loadSdkV2WithKwdjTools();
  const marks = [{ type: 'strong' }];
  // Keep the text identical while varying only formatting boundaries.
  const content = size === 'chapter'
    ? Array.from({ length: rows ?? 300 }, () => ({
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
  if (rows) element.style.cssText = 'width:820px;height:500px;overflow:auto;font:16px/24px serif';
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
  if (rows) {
    const events = [];
    const firstRow = element.querySelector('p');
    const exact = record => {
      if (input.value !== record.query || Number(find.dataset.count) !== record.count) return false;
      const current = CSS.highlights.get(find.dataset.highlightCurrent);
      if (!record.count) return !current && find.dataset.index === '0';
      if (current?.size !== 1 || find.dataset.index !== '1') return false;
      const range = current.values().next().value;
      return firstRow.contains(range.startContainer) && range.startOffset === 0 && range.toString() === record.query;
    };
    input.addEventListener('input', event => {
      if (!event.isTrusted) return;
      const start = performance.now();
      const record = {start, query:input.value, type:event.inputType, count:input.value === 'к' ? 34*rows : input.value ? rows : 0,
        first:null, through2raf:null};
      events.push(record);
    }, true);
    input.addEventListener('input', event => {
      if (!event.isTrusted) return;
      const record = events.at(-1);
      record.dispatch = performance.now()-record.start;
      record.exact = exact(record);
      // Queue after the owner's reveal callback on the same frame.
      requestAnimationFrame(() => {
        if (events.at(-1) === record && exact(record)) record.first = performance.now()-record.start;
        requestAnimationFrame(() => { record.through2raf = performance.now()-record.start; });
      });
    });
    window.resetInput = async () => { input.focus(); query(''); await frames(); };
    window.takeInputs = async values => {
      await frames();
      if (events.length !== values.length || events.some((e,i) => e.query !== values[i] || !e.exact || e.through2raf === null)
        || events.at(-1).first === null || !exact(events.at(-1))) throw Error('Unexpected inputs '+JSON.stringify(events));
      return events.splice(0);
    };
    window.finishTyping = async () => { await bar.destroy().settled; await editor.destroy().settled; };
    return;
  }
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
