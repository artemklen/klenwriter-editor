// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { test, expect } from '@playwright/test';

// Separate public mounts so the closed bookmark fixture never exposes its handles.
test.describe('writing position', () => {
  test.beforeEach(async ({page}) => {
    await page.evaluate(async () => {
      const {loadSdkV2, sdkBuildId} = await import('/packages/sdk/index.js');
      const {mountEditor} = await import('/packages/dom/index.js');
      const {kwdjBasicRenderers} = await import('/packages/kwdj/dom.js');
      const module = await loadSdkV2();
      const packet = await fetch('/extensions-packet.json').then(r => r.json());
      const options = {abi:'editor-sdk/2', build_id:sdkBuildId, profile:packet.kwdjProfile, admission:'validate',
        access:'editable', registry_json:packet.kwdjRegistryJson,
        profile_options_json:JSON.stringify({identities:{media:[],references:[]},limits:null})};
      const key = {chapterId:'c-42', canonicalRevision:'etag-17'};
      const target = 'Д😀е\u0301ло';
      const text = value => ({type:'text', text:value});
      const source = (profile, count) => {
        // Each of the 300 blocks has 100 whitespace-delimited words.
        const lines = Array.from({length:count}, (_,i) => ({
          type:profile === 'prose' ? 'paragraph' : 'verse_line',
          content:i === count - 1
            ? [text('слово '.repeat(99)), {...text(target), marks:[{type:'strong'}]}]
            : [text('слово '.repeat(99) + 'конец')],
        }));
        return JSON.stringify({schema:'klenwriter.document',schema_version:1,profile,
          content:profile === 'prose' ? lines : [{type:'verse',content:lines}]});
      };
      let editor, host, events, failures;
      function close() {
        if (!editor) return;
        editor.destroy();
        host.remove();
        editor = null;
      }
      async function open(json) {
        close();
        document.querySelector('#selection-host-control').focus();
        host = document.createElement('div');
        host.className = 'selection-example';
        document.querySelector('#selection-mounts').append(host);
        const input = new TextEncoder().encode(json);
        failures = [];
        const start = performance.now();
        editor = mountEditor({element:host, editor:{input,options,loader:()=>module},renderers:kwdjBasicRenderers,
          onRefusal:f => failures.push(f.diagnostic)});
        const ready = await editor.ready;
        if (ready.status !== 'ready') throw new Error(JSON.stringify(ready));
        events = [];
        editor.subscribe(event => events.push(event.change.kind));
        host.getBoundingClientRect();
        return performance.now() - start;
      }
      const state = () => editor.read({kind:'state'}).value.state;
      const node = id => editor.read({kind:'node',node:id,stamp:editor.capture()}).value.node;
      const leaf = path => path.reduce((id, index) => node(id).children[index], state().root);
      function select(path,offset) {
        const point = {kind:'text',node:leaf(path),offset,affinity:'after'};
        return editor.submit({kind:'set_selection',stamp:editor.capture(),selection:{anchor:point,focus:point}});
      }
      function snapshot() {
        const value = editor.submit({kind:'snapshot',stamp:editor.capture(),max_bytes:16777216}).response.value;
        editor.submit({kind:'release_snapshot',handle:value.handle});
        return value.canonical_json;
      }
      function inspect() {
        const browser = document.getSelection();
        return {state:state(), events:[...events], canonical:snapshot(), focused:document.activeElement === host,
          caret:host.contains(browser.focusNode) ? [browser.focusNode.textContent,browser.focusOffset] : null,
          snapshots:editor.nativeResources().snapshot_handles, bookmarks:editor.resources().selection.bookmarks};
      }
      window.writing = {open, close, source, key, select, leaf, state, snapshot, inspect, get editor(){return editor;}, get failures(){return failures;}};
    });
  });
  test.afterEach(async ({page}) => page.evaluate(() => window.writing?.close()));

  for (const [profile,offset] of [['prose',3], ['poetry',5]]) {
    test('30k ' + profile + ' words reopen at the visible formatted caret and resume typing', async ({page},info) => {
      const path = profile === 'prose' ? [299,1] : [0,299,1];
      const saved = await page.evaluate(async ({profile,path,offset}) => {
        const w = window.writing;
        await w.open(w.source(profile,300));
        const selected = w.select(path,offset);
        const capture = await w.editor.selection.captureWritingPosition(w.key);
        const beforeExit = w.inspect();
        w.close();
        return {selected:selected.response.status,capture,beforeExit};
      }, {profile,path,offset});
      expect(saved.selected).toBe('ok');
      expect(saved.capture?.status).toBe('captured');
      expect(saved.beforeExit).toMatchObject({snapshots:0,bookmarks:0,state:{dirty:false}});
      const token = JSON.parse(JSON.stringify(saved.capture.token));
      expect(token).toEqual({format:'writing-position/1',path,offset,affinity:'after',digest:expect.stringMatching(/^[0-9a-f]{64}$/)});
      const reopened = await page.evaluate(async ({canonical,token,path}) => {
        const w = window.writing;
        const samples = [];
        for (let i=0; i<3; i++) {
          const ordinaryMs = await w.open(canonical);
          const reopenMs = await w.open(canonical);
          const start = performance.now();
          const restore = await w.editor.selection.restoreWritingPosition(token,w.key);
          if (restore.status !== 'completed' || restore.response.status !== 'ok') throw new Error(JSON.stringify(restore));
          const range = document.getSelection().getRangeAt(0);
          const rect = range.getBoundingClientRect();
          const restoreMs = performance.now() - start;
          if (!(rect.height > 0 && rect.top >= 0 && rect.bottom <= innerHeight && range.startContainer.parentElement?.closest('strong'))) {
            throw new Error('Restored caret outside the visible formatted run');
          }
          samples.push({ordinaryMs,reopenMs,restoreMs,reopenWithCaretMs:reopenMs+restoreMs});
        }
        return {samples,leaf:w.leaf(path),after:w.inspect()};
      }, {canonical:saved.beforeExit.canonical,token,path});
      const point = {kind:'text',node:reopened.leaf,offset,affinity:'after'};
      expect(reopened.after.canonical === saved.beforeExit.canonical).toBe(true);
      expect(reopened.after).toMatchObject({focused:true,caret:['Д😀е\u0301ло',offset],events:['state'],snapshots:0,bookmarks:0,
        state:{selection:{anchor:point,focus:point},stamp:{revision:'0'},dirty:false,history:{undo_entries:'0',redo_entries:'0'}}});
      const timing = {profile,words:30000,samples:reopened.samples};
      await info.attach('writing-position-timing',{body:JSON.stringify(timing),contentType:'application/json'});
      await page.keyboard.type('x');
      const edit = await page.evaluate(() => window.writing.inspect());
      expect(edit.caret).toEqual([profile === 'prose' ? 'Д😀xе\u0301ло' : 'Д😀е\u0301xло',offset+1]);
      expect(edit.state).toMatchObject({dirty:true,history:{undo_entries:'1'}});
      expect(edit.events.filter(kind => kind === 'document')).toHaveLength(1);
    });
  }

  test('other chapter, changed revision or canonical bytes, and malformed positions have no side effects', async ({page}) => {
    const checks = await page.evaluate(async () => {
      const w = window.writing;
      await w.open(w.source('prose',1));
      w.select([0,1],3);
      const capture = await w.editor.selection.captureWritingPosition(w.key);
      const {token} = capture;
      const json = w.snapshot();
      await w.open(json);
      const result = [];
      async function refused(candidate,key) {
        const before = w.inspect();
        const reply = await w.editor.selection.restoreWritingPosition(candidate,key);
        result.push([reply.status, JSON.stringify(before) === JSON.stringify(w.inspect())]);
      }
      await refused(token,{...w.key,chapterId:'c-43'});
      await refused(token,{...w.key,canonicalRevision:'etag-18'});
      await refused(token,{chapterId:'c-42'});
      for (const candidate of [null,{}, {...token,digest:undefined}, {...token,offset:undefined}, {...token,offset:2},
        {...token,offset:4}, {...token,offset:5}, {...token,path:[0,2]}, {...token,path:[0,0]}, {...token,extra:'invalid'}]) {
        await refused(candidate,w.key);
      }
      await w.open(json.replace('слово','земля')); // same length and key, different canonical bytes away from the caret
      await refused(token,w.key);
      return result;
    });
    expect(checks).toEqual(Array(14).fill(['dom_refused',true]));
  });

  test('capture rejects an interior combining mark, including across a formatting boundary', async ({page}) => {
    const results = await page.evaluate(async () => {
      const w = window.writing, statuses = [];
      await w.open(w.source('prose',1));
      w.select([0,1],4);
      statuses.push((await w.editor.selection.captureWritingPosition(w.key))?.status);
      const split = JSON.parse(w.source('prose',1));
      split.content[0].content[0].text = 'слово e';
      split.content[0].content[1].text = '\u0301nd';
      await w.open(JSON.stringify(split));
      w.select([0,1],0);
      statuses.push((await w.editor.selection.captureWritingPosition(w.key))?.status);
      return statuses;
    });
    expect(results).toEqual(['dom_refused','dom_refused']);
  });

  test('a pending or delayed restore cannot overwrite newer intent, input or replacement', async ({page}) => {
    const saved = await page.evaluate(async () => {
      const w = window.writing;
      await w.open(w.source('prose',1));
      w.select([0,1],3);
      const capture = await w.editor.selection.captureWritingPosition(w.key);
      const json = w.snapshot();
      await w.open(json);
      const pending = w.editor.selection.restoreWritingPosition(capture.token,w.key);
      w.select([0,1],0);
      const before = w.inspect();
      const race = await pending;
      const unchanged = JSON.stringify(before) === JSON.stringify(w.inspect());
      await w.open(json);
      await w.editor.replace(new TextEncoder().encode(json));
      const replaced = await w.editor.selection.restoreWritingPosition(capture.token,w.key);
      await w.open(json);
      document.querySelector('.selection-example').focus();
      w.select([0,1],0);
      return {race:race.status,unchanged,replaced:replaced.status,token:capture.token};
    });
    expect(saved).toMatchObject({race:'dom_refused',unchanged:true,replaced:'dom_refused'});
    await page.keyboard.type('x');
    const after = await page.evaluate(async token => {
      const w = window.writing, before = w.inspect();
      const delayed = await w.editor.selection.restoreWritingPosition(token,w.key);
      const dirty = await w.editor.selection.captureWritingPosition(w.key);
      return {before,delayed:delayed.status,dirty:dirty.status,after:w.inspect()};
    },saved.token);
    expect(after.before.state.dirty).toBe(true);
    expect(after.delayed).toBe('dom_refused');
    expect(after.dirty).toBe('dom_refused');
    expect(after.after).toEqual(after.before);
  });

  test('controlled browser failures release snapshots and preserve an already committed native selection', async ({page}) => {
    const result = await page.evaluate(async () => {
      const w = window.writing;
      await w.open(w.source('prose',1));
      w.select([0,1],3);
      const saved = await w.editor.selection.captureWritingPosition(w.key);
      await w.open(w.snapshot());
      const before = w.inspect();
      const digest = crypto.subtle.digest;
      crypto.subtle.digest = async () => { throw new Error('Controlled Web Crypto failure'); };
      const failed = await w.editor.selection.restoreWritingPosition(saved.token,w.key);
      crypto.subtle.digest = digest;
      const afterFailure = w.inspect();
      document.querySelector('.selection-example strong').scrollIntoView = () => { throw new Error('Controlled scroll failure'); };
      const committed = await w.editor.selection.restoreWritingPosition(saved.token,w.key);
      return {before,failed,afterFailure,committed,after:w.inspect(),warning:w.failures.at(-1)};
    });
    expect(result.failed).toMatchObject({status:'dom_refused',diagnostic:{publication:'none'}});
    expect(result.afterFailure).toEqual(result.before);
    expect(result.committed).toMatchObject({status:'completed',response:{status:'ok'}});
    expect(result.after).toMatchObject({events:['state'],snapshots:0,caret:['Д😀е\u0301ло',3]});
    expect(result.warning).toMatchObject({code:'dom.selection_geometry_unsupported',publication:'alreadyPublished'});
  });

  test('an acknowledged edit can be captured and resumed in a new session at revision zero', async ({page}) => {
    await page.evaluate(async () => {
      const w = window.writing;
      await w.open(w.source('prose',1));
      document.querySelector('.selection-example').focus();
      w.select([0,1],3);
    });
    await page.keyboard.type('x');
    const saved = await page.evaluate(async () => {
      const w = window.writing;
      const value = w.editor.submit({kind:'snapshot',stamp:w.editor.capture(),max_bytes:16777216}).response.value;
      w.editor.submit({kind:'acknowledge_snapshot',stamp:value.stamp,handle:value.handle});
      w.editor.submit({kind:'release_snapshot',handle:value.handle});
      const capture = await w.editor.selection.captureWritingPosition(w.key);
      const before = w.inspect();
      await w.open(value.canonical_json);
      const reply = await w.editor.selection.restoreWritingPosition(capture.token,w.key);
      return {before,reply,after:w.inspect()};
    });
    expect(saved.before.state).toMatchObject({dirty:false,stamp:{revision:'1'},history:{undo_entries:'1'}});
    expect(saved.reply).toMatchObject({status:'completed',response:{status:'ok'}});
    expect(saved.after).toMatchObject({canonical:saved.before.canonical,caret:['Д😀xе\u0301ло',4],snapshots:0,bookmarks:0,
      state:{dirty:false,stamp:{revision:'0'},history:{undo_entries:'0'}}});
  });
});
