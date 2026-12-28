// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Source-authored three-engine measurements. Controlled sources/writers are not OS delivery.
import {test,expect} from '@playwright/test';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
const corpus=['positive','negative'].flatMap(name=>JSON.parse(readFileSync(`contracts/kwdj/v1/fixtures/${name}.json`,'utf8')).fixtures)
  .filter(f=>/^DOC-0(?:2[89]|3[0-4])$/.test(f.id));
const call=(page,method,...args)=>page.evaluate(({method,args})=>window.clipboardHost[method](...args),{method,args});
const p=text=>({type:'paragraph',content:text===''?[]:[{type:'text',text}]});
const doc=content=>({schema:'klenwriter.document',schema_version:1,profile:'prose',content});
const text=(path,offset)=>({kind:'text',path,offset,affinity:'after'});
const dom=(path,offset)=>({path,offset});
const plainSelection={anchor:text([0,0],1),focus:text([1,0],2)};
const plainDom={anchor:dom([0,0,0],1),focus:dom([1,0,0],2)};
const richSource=doc([{type:'paragraph',content:[{type:'text',text:'a'},{type:'text',text:'bc',marks:[{type:'strong'}]}]},
  {type:'paragraph',content:[{type:'text',text:'de',marks:[{type:'link',attrs:{href:'/owned'}}]},{type:'hard_break'},{type:'text',text:'f'}]}]);
const richSelection={anchor:text([0,1],0),focus:text([1,2],0)};
const richDom={anchor:dom([0,1,0,0],0),focus:dom([1,2,0],0)};
const measurements=new WeakMap();
const canonical=point=>JSON.parse(point.canonical);
const published=point=>point.events.filter(e=>e.change.kind==='document');
async function checkpoint(page,id,label){const value=await call(page,'inspect',id);measurements.get(page).checkpoints.push({label,...value});return value;}
function pure(after,before){expect(after.state).toEqual(before.state);expect(after.rows).toEqual(before.rows);expect(after.canonical).toBe(before.canonical);expect(after.events).toEqual(before.events);expect(after.dom).toBe(before.dom);}
const response=result=>{expect(['completed','queued']).toContain(result.status);return result.response;};
test.beforeEach(async({page},info)=>{
  const value={engine:info.project.name,tier:info.project.name==='firefox'?'experimental behavior; integrity required':'required',installed:false,
    provenance:'Actual delivered packaged SDK2/sealed WASM; controlled DataTransfer-like strings and host writer; not OS clipboard ACK',errors:[],requests:[],unexpectedRequests:[],dialogs:[],checkpoints:[]};measurements.set(page,value);
  page.on('pageerror',error=>value.errors.push(error.message));page.on('dialog',dialog=>{value.dialogs.push(dialog.type());void dialog.dismiss();});
  const allowed=url=>{const u=new URL(url);return u.origin==='http://127.0.0.1:4174'&&(u.pathname==='/clipboard'||u.pathname==='/clipboard-host.js'||u.pathname==='/clipboard-recovery.mjs'||u.pathname==='/clipboard.css'||u.pathname==='/style.css'||u.pathname==='/extensions-packet.json'||u.pathname==='/favicon.ico'||u.pathname.startsWith('/packages/')||u.pathname.startsWith('/snippets/')||u.pathname==='/clipboard-contract/positive.json'||u.pathname==='/clipboard-contract/negative.json');};
  await page.route('**/*',route=>{const url=route.request().url();value.requests.push(url);if(allowed(url))return route.continue();value.unexpectedRequests.push(url);return route.abort();});
  await page.addInitScript(()=>{window.clipboardStartupErrors=[];window.clipboardViolations=[];window.__clipboardUnexpectedExecution=0;
    window.addEventListener('error',e=>window.clipboardStartupErrors.push(e.message));window.addEventListener('unhandledrejection',e=>window.clipboardStartupErrors.push(String(e.reason?.message??e.reason)));
    document.addEventListener('securitypolicyviolation',e=>window.clipboardViolations.push({directive:e.violatedDirective,blocked:e.blockedURI}));});
  const loaded=await page.goto('/clipboard');value.csp=loaded.headers()['content-security-policy'];
  expect(value.csp).toContain("default-src 'none'");expect(value.csp).toContain("'wasm-unsafe-eval'");expect(value.csp).not.toContain("'unsafe-inline'");expect(value.csp).not.toMatch(/(?:^|\s)'unsafe-eval'/);
  await page.waitForFunction(()=>window.clipboardHostReady===true||window.clipboardStartupErrors.length>0,undefined,{timeout:15000});
  expect(await page.evaluate(()=>window.clipboardStartupErrors)).toEqual([]);value.metadata=await call(page,'metadata');
});
test.afterEach(async({page},info)=>{
  const value=measurements.get(page);if(!value)return;
  try{
    value.disposal=await call(page,'allDisposed');expect(value.disposal.native).toEqual({sessions:0,snapshot_handles:0,snapshot_bytes:'0',protected_cursors:0});
    for(const item of value.disposal.readbacks){const resources=item.resources,sdk=resources.sdk??resources;
      for(const [key,count] of Object.entries(sdk))if(typeof count==='number')expect(count,key).toBe(0);
      expect(sdk.lifecycle).toBe('destroyed');
      if(resources.dom){expect(resources.dom.listeners).toBe(0);expect(resources.dom.observers).toBe(0);expect(resources.dom.continuations).toBe(0);
        for(const count of Object.values(resources.selection))expect(count).toBe(0);for(const count of Object.values(resources.clipboard))expect(count).toBe(0);
        expect(resources.dom.retainedInputBytes).toBe(0);expect(resources.dom.retainedRecoveryRegions).toBe(0);
        for(const name of ['hostRequests','inputObservations','popupPresentation'])for(const count of Object.values(resources[name]))expect(count,name).toBe(0);}
    }
    value.cspViolations=await page.evaluate(()=>window.clipboardViolations);expect(value.cspViolations).toEqual([]);expect(value.errors).toEqual([]);expect(value.dialogs).toEqual([]);expect(value.unexpectedRequests).toEqual([]);expect(await page.evaluate(()=>window.clipboardStartupErrors)).toEqual([]);
  }finally{value.status=info.status;mkdirSync('artifacts/clipboard',{recursive:true});const path=`artifacts/clipboard/${info.project.name}-${info.testId.replaceAll(/[^A-Za-z0-9_-]/g,'_')}.json`;writeFileSync(path,JSON.stringify(value,null,2)+'\n');await info.attach('clipboard-observations',{path,contentType:'application/json'});}
});

for(const direction of ['forward','reverse'])test(`CB01 ${direction}: fresh exact cross-block replacement, one Undo, save/reopen`,async({page},info)=>{
  const {id}=await call(page,'mount');const selection=direction==='forward'?plainSelection:{anchor:plainSelection.focus,focus:plainSelection.anchor};const literal=direction==='forward'?plainDom:{anchor:plainDom.focus,focus:plainDom.anchor};
  const selected=await call(page,'select',id,selection,literal);expect(selected.raw.inside).toBe(true);expect(selected.raw.anchor.offset).toBe(literal.anchor.offset);expect(selected.raw.focus.offset).toBe(literal.focus.offset);
  expect(selected.raw.anchor.text).toBe(direction==='forward'?'abc':'def');expect(selected.raw.focus.text).toBe(direction==='forward'?'def':'abc');
  const before=await checkpoint(page,id,'actual directed native/DOM selection before fresh source');expect(before.state.selection).toEqual(selected.native);expect(before.projection.value.text).toBe('bc\nde');
  const marker=`CP47-${info.project.name}-${randomUUID()}`;measurements.get(page).freshMarker=marker;
  const result=await call(page,'paste',id,{'text/plain':marker});expect(result.status).toBe('inserted');expect(result.diagnostics).toEqual([]);expect(result.submission.status).toBe('completed');
  const after=await checkpoint(page,id,'native exact replacement');expect(canonical(after)).toEqual(doc([p('a'+marker+'f')]));expect(after.state.history.undo_entries).toBe('1');expect(published(after).length-published(before).length).toBe(1);expect(after.sourceReads.at(-1).calls).toEqual(['text/plain']);
  const reopened=await call(page,'mount',{source:after.canonical});const readback=await checkpoint(page,reopened.id,'save/reopen independent mount');expect(readback.canonical).toBe(after.canonical);expect(readback.state.history.undo_entries).toBe('0');
  expect(response(await call(page,'history',id,'undo')).status).toBe('ok');const undone=await checkpoint(page,id,'one Undo restores source and native directed range');expect(undone.canonical).toBe(before.canonical);expect(undone.state.selection).toEqual(before.state.selection);expect(undone.state.history.undo_entries).toBe('0');expect(undone.state.history.redo_entries).toBe('1');
});

test('CB02 rich copy over the selected range preserves marks, link, hard break and block edges',async({page})=>{
  const {id}=await call(page,'mount',{source:richSource});await call(page,'select',id,richSelection,richDom);const before=await checkpoint(page,id,'rich selected source');expect(before.projection.value.text).toBe('bc\nde\n');
  const copied=await call(page,'copy',id);expect(copied.status).toBe('copied');expect(copied.clipboard).toBe('confirmed');
  const afterCopy=await checkpoint(page,id,'controlled writer confirmed copy; no native edit');expect(afterCopy.canonical).toBe(before.canonical);expect(afterCopy.state.history).toEqual(before.state.history);
  const payload=afterCopy.writes.at(-1).payload;expect(payload).toEqual({text:'bc\nde\n',html:'<p><strong>bc</strong></p><p><a href="/owned">de</a><br></p>'});
  expect((await call(page,'paste',id,{'text/plain':payload.text,'text/html':payload.html})).status).toBe('inserted');
  const after=await checkpoint(page,id,'rich same-selection roundtrip');expect(canonical(after)).toEqual(richSource);expect(after.state.history.undo_entries).toBe('1');expect(published(after).length-published(before).length).toBe(1);
  expect(response(await call(page,'history',id,'undo')).status).toBe('ok');expect(canonical(await checkpoint(page,id,'rich Undo'))).toEqual(richSource);
});

for (const version of ['1.0.0', '1.1.0']) {
  for (const [name, selected, strong] of [
    ['U+00A0', '\u00a0'], ['U+202F', '\u202f'], ['U+0020', ' '], ['ordinary text', 'ся'], ['bold U+00A0', '\u00a0', true],
  ]) test(`OSR-381 KWDJ ${version} copies ${name} between letters and undoes each paste once`, async ({page}) => {
    const profile = version === '1.1.0' ? {captionRegistry:readFileSync('packages/kwdj/dist/registry-1.1.json', 'utf8')} : {};
    const source = doc([p('и' + selected + 'текст')]);
    if (strong) source.content[0].content[0].marks = [{type:'strong'}];
    const {id:from} = await call(page, 'mount', {...profile, source});
    const path = strong ? [0,0,0,0] : [0,0,0];
    await call(page, 'select', from,
      {anchor:text([0,0], 1), focus:text([0,0], 1 + selected.length)},
      {anchor:dom(path, 1), focus:dom(path, 1 + selected.length)});
    expect(await call(page, 'copy', from)).toMatchObject({status:'copied', clipboard:'confirmed'});
    const copied = await checkpoint(page, from, 'confirmed writer output');
    const payload = copied.writes.at(-1).payload;
    expect(payload.text).toBe(selected);
    expect(payload.html).toContain(selected);

    for (const rich of [false, true]) {
      const {id} = await call(page, 'mount', {...profile, source:doc([p('аб')])});
      const caret = text([0,0], 1), point = dom([0,0,0], 1);
      await call(page, 'select', id, {anchor:caret, focus:caret}, {anchor:point, focus:point});
      const before = await checkpoint(page, id, 'caret between letters');
      const formats = {'text/plain':payload.text, ...(rich ? {'text/html':payload.html} : {})};
      const pasted = await call(page, 'paste', id, formats);
      expect(pasted).toMatchObject({status:'inserted', diagnostics:[]});
      expect(await call(page, 'takeRecovery', id)).toBeNull();
      const after = await checkpoint(page, id, rich ? 'paste both formats' : 'paste plain only');
      const paragraph = strong && rich ? {type:'paragraph', content:[
        {type:'text', text:'а'}, {type:'text', text:selected, marks:[{type:'strong'}]}, {type:'text', text:'б'},
      ]} : p('а' + selected + 'б');
      expect(canonical(after)).toEqual(doc([paragraph]));
      expect(after.state.history.undo_entries).toBe('1');
      expect(published(after).length - published(before).length).toBe(1);
      expect(response(await call(page, 'history', id, 'undo')).status).toBe('ok');
      const undone = await checkpoint(page, id, 'one Undo restores text and caret');
      expect(undone.canonical).toBe(before.canonical);
      expect(undone.state.selection).toEqual(before.state.selection);
      expect(undone.state.history.undo_entries).toBe('0');
    }
  });
}

const replyProfile = {captionRegistry:readFileSync('packages/kwdj/dist/registry-1.1.json', 'utf8')};
for (const [name,character,bold] of [
  ['thin space','\u2009'], ['en space','\u2002'], ['em space','\u2003'], ['ideographic space','\u3000'],
  ['TAB','\t'], ['FEFF','\ufeff'], ['bold thin space','\u2009',true],
  ['bold TAB','\t',true], ['bold FEFF','\ufeff',true], ['bold space',' ',true],
]) test('OSR-414 copy '+name+' into an empty paragraph and paste again without recovery', async ({page}) => {
  const first = p('и'+character+'текст');
  if (bold) first.content[0].marks = [{type:'strong'}];
  const source = doc([first,p('')]);
  const {id} = await call(page,'mount',{...replyProfile,source});
  const path = bold ? [0,0,0,0] : [0,0,0];
  await call(page,'select',id,{anchor:text([0,0],1),focus:text([0,0],2)},
    {anchor:dom(path,1),focus:dom(path,2)});
  expect(await call(page,'copy',id)).toMatchObject({status:'copied',clipboard:'confirmed'});
  const payload = (await checkpoint(page,id,'own writer output')).writes.at(-1).payload;
  expect(payload.text).toBe(character);
  expect(payload.html.length).toBeGreaterThan(0);
  const caret = {kind:'child',path:[1],index:0};
  await call(page,'select',id,{anchor:caret,focus:caret},{anchor:dom([1],0),focus:dom([1],0)});
  const before = await checkpoint(page,id,'empty target');
  for (const format of ['both','html','plain']) {
    const formats = {
      ...(format !== 'plain' && {'text/html':payload.html}),
      ...(format !== 'html' && {'text/plain':payload.text}),
    };
    expect(await call(page,'paste',id,formats),format).toMatchObject({status:'inserted',diagnostics:[]});
    const pasted = await checkpoint(page,id,format);
    const target = p(character);
    if (bold && format !== 'plain') target.content[0].marks = [{type:'strong'}];
    expect(canonical(pasted)).toEqual(doc([first,target]));
    expect(pasted.state.history.undo_entries).toBe('1');
    // Do not clear recovery between the two pastes.
    expect(await call(page,'paste',id,{'text/plain':'X'})).toMatchObject({status:'inserted',diagnostics:[]});
    const second = await checkpoint(page,id,format+' followed by X');
    expect(canonical(second).content[1].content.map(n=>n.text).join('')).toBe(character+'X');
    expect(second.state.history.undo_entries).toBe('2');
    expect(await call(page,'takeRecovery',id)).toBeNull();
    for (const expected of [pasted,before]) {
      expect(response(await call(page,'history',id,'undo')).status).toBe('ok');
      const undo = await checkpoint(page,id,'one Undo');
      expect(undo.canonical).toBe(expected.canonical);
      expect(undo.state.selection).toEqual(expected.state.selection);
      expect(undo.state.history.undo_entries).toBe(expected.state.history.undo_entries);
    }
  }
});

test('OSR-414 empty HTML indentation still refuses without editing or discarding recovery', async ({page}) => {
  const {id} = await call(page,'mount',{source:doc([p('ab')])});
  const at = text([0,0],1), point = dom([0,0,0],1);
  await call(page,'select',id,{anchor:at,focus:at},{anchor:point,focus:point});
  const before = await checkpoint(page,id,'before refused indentation');
  const html = '\n\t  ';
  const result = await call(page,'paste',id,{'text/html':html,'text/plain':'\u2009'});
  expect(result).toMatchObject({status:'refused',diagnostics:['clipboard.empty_payload']});
  pure(await checkpoint(page,id,'refused'),before);
  expect((await call(page,'paste',id,{'text/plain':'X'})).failure.diagnostic.code).toBe('dom.clipboard_recovery_pending');
  pure(await checkpoint(page,id,'blocked retry'),before);
  const raw = (await call(page,'takeRecovery',id)).capture.representations;
  expect(raw['text/html'].text).toBe(html);
  expect(raw['text/plain'].text).toBe('\u2009');
  expect((await call(page,'paste',id,{'text/plain':'X'})).status).toBe('inserted');
  expect(canonical(await checkpoint(page,id,'fresh retry'))).toEqual(doc([p('aXb')]));
});

const reply = 'Реплика';
const replyParagraph = {type:'paragraph', content:[{type:'text', text:reply, marks:[{type:'strong'}]}]};

for (const format of ['both', 'html', 'plain']) {
  test(`OSR-408 ${format}: copying one reply across both boundaries, six pastes and one-step Undo/Redo`, async ({page}) => {
    const original = doc([p('Начало'), replyParagraph, p('Конец'), p('')]);
    const {id} = await call(page, 'mount', {...replyProfile, source:original});
    await call(page, 'select', id,
      {anchor:text([0,0],6), focus:text([2,0],0)},
      {anchor:dom([0,0,0],6), focus:dom([2,0,0],0)});
    expect(await call(page, 'copy', id)).toMatchObject({status:'copied', clipboard:'confirmed'});
    const copied = await checkpoint(page, id, 'one reply, from the end of the preceding paragraph');
    expect(copied.projection.value.text).toBe('\nРеплика\n');
    const payload = copied.writes.at(-1).payload;
    expect(payload).toEqual({text:reply, html:'<p><strong>Реплика</strong></p>'});
    const data = {
      ...(format !== 'html' && {'text/plain':payload.text}),
      ...(format !== 'plain' && {'text/html':payload.html}),
    };
    const at = {kind:'child', path:[3], index:0};
    await call(page, 'select', id, {anchor:at,focus:at}, {anchor:dom([3],0),focus:dom([3],0)});
    const expected = count => {
      const last = p(reply.repeat(count));
      if (format !== 'plain') last.content[0].marks = [{type:'strong'}];
      return doc([...original.content.slice(0,3),last]);
    };
    for (let i = 1; i <= 6; i++) {
      expect(await call(page, 'paste', id, data)).toMatchObject({status:'inserted',diagnostics:[]});
      const after = await checkpoint(page, id, 'paste ' + i);
      expect(canonical(after)).toEqual(expected(i));
      expect(after.state.history.undo_entries).toBe(String(i));
    }
    expect(response(await call(page, 'history', id, 'undo')).status).toBe('ok');
    expect(canonical(await checkpoint(page,id,'Undo last reply'))).toEqual(expected(5));
    expect(response(await call(page, 'history', id, 'redo')).status).toBe('ok');
    expect(canonical(await checkpoint(page,id,'Redo last reply'))).toEqual(expected(6));
  });
}

test('OSR-408 triple click and letters only preserve deliberate Enter between replies', async ({page}) => {
  for (const triple of [false,true]) {
    const source = doc([p('Начало'), p(reply), p('Конец'), p('')]);
    const {id} = await call(page, 'mount', {...replyProfile,source});
    if (triple) {
      await page.locator('#' + id + ' p').nth(1).click({clickCount:3,position:{x:10,y:8}});
      await expect.poll(() => page.evaluate(() => getSelection().toString().trim())).toBe(reply);
      await expect.poll(async () => (await call(page,'inspect',id)).projection?.value?.text?.trim()).toBe(reply);
    } else {
      await call(page,'select',id,
        {anchor:text([1,0],0),focus:text([1,0],7)},
        {anchor:dom([1,0,0],0),focus:dom([1,0,0],7)});
    }
    expect(await call(page,'copy',id)).toMatchObject({status:'copied'});
    const copied = await checkpoint(page,id,triple ? 'triple click' : 'letters only');
    const payload = copied.writes.at(-1).payload;
    expect(payload.text).toBe(reply);
    const at = {kind:'child', path:[3], index:0};
    await call(page, 'select', id, {anchor:at,focus:at}, {anchor:dom([3],0),focus:dom([3],0)});
    for (let i = 0; i < 3; i++) {
      if (i) await page.keyboard.press('Enter');
      expect(await call(page,'paste',id,{'text/plain':payload.text,'text/html':payload.html})).toMatchObject({status:'inserted'});
    }
    expect(canonical(await checkpoint(page,id,'explicit paragraph breaks'))).toEqual(
      doc([p('Начало'),p(reply),p('Конец'),p(reply),p(reply),p(reply)]));
  }
});

test('OSR-408 explicit blank paragraphs survive copying complete blocks', async ({page}) => {
  const source = doc([p('До'),p(''),p(reply),p(''),p('После')]);
  const {id} = await call(page,'mount',{...replyProfile,source});
  const gap = index => ({kind:'child',path:[],index});
  await call(page,'select',id,{anchor:gap(1),focus:gap(4)},{anchor:dom([],1),focus:dom([],4)});
  expect(await call(page,'copy',id)).toMatchObject({status:'copied'});
  const payload = (await checkpoint(page,id,'three whole blocks')).writes.at(-1).payload;
  expect(payload).toEqual({text:'\nРеплика\n',html:'<p><span></span></p><p>Реплика</p><p><span></span></p>'});
  const {id:to} = await call(page,'mount',{...replyProfile,source:doc([p('')])});
  const at = {kind:'child',path:[0],index:0};
  await call(page,'select',to,{anchor:at,focus:at},{anchor:dom([0],0),focus:dom([0],0)});
  expect(await call(page,'paste',to,{'text/html':payload.html})).toMatchObject({status:'inserted'});
  expect(canonical(await checkpoint(page,to,'intentional blanks'))).toEqual(doc([p(''),p(reply),p('')]));
  for (const offset of [5,2]) {
    const target = doc([p('После')]);
    const {id:filled} = await call(page,'mount',{...replyProfile,source:target});
    const caret = text([0,0],offset), point = dom([0,0,0],offset);
    await call(page,'select',filled,{anchor:caret,focus:caret},{anchor:point,focus:point});
    const before = await checkpoint(page,filled,'nonempty destination');
    expect(await call(page,'paste',filled,{'text/html':payload.html})).toMatchObject({status:'inserted'});
    const expected = [p('После'.slice(0,offset)),p(''),p(reply),p('')];
    if (offset < 5) expected.push(p('После'.slice(offset)));
    expect(canonical(await checkpoint(page,filled,'explicit blanks remain separate'))).toEqual(doc(expected));
    expect(response(await call(page,'history',filled,'undo')).status).toBe('ok');
    const undone = await checkpoint(page,filled,'Undo all three blocks');
    expect(canonical(undone)).toEqual(target);
    expect(undone.state.selection).toEqual(before.state.selection);
  }
});

test('OSR-408 one intentionally selected empty paragraph inserts a block and can be undone', async ({page}) => {
  const source = doc([p('До'),p(''),p('После')]);
  const {id} = await call(page,'mount',{...replyProfile,source});
  const gap = index => ({kind:'child',path:[],index});
  await call(page,'select',id,{anchor:gap(1),focus:gap(2)},{anchor:dom([],1),focus:dom([],2)});
  expect(await call(page,'copy',id)).toMatchObject({status:'copied'});
  const payload = (await checkpoint(page,id,'single empty block')).writes.at(-1).payload;
  expect(payload).toEqual({text:'',html:'<p><span></span></p>'});
  const end = text([2,0],5), point = dom([2,0,0],5);
  await call(page,'select',id,{anchor:end,focus:end},{anchor:point,focus:point});
  expect(await call(page,'paste',id,{'text/plain':payload.text,'text/html':payload.html})).toMatchObject({status:'inserted'});
  expect(canonical(await checkpoint(page,id,'intentional blank'))).toEqual(doc([...source.content,p('')]));
  expect(response(await call(page,'history',id,'undo')).status).toBe('ok');
  expect(canonical(await checkpoint(page,id,'Undo intentional blank'))).toEqual(source);
});

test('OSR-408 cut keeps the separators that will be deleted', async ({page}) => {
  const source = doc([p('Начало'), p(reply), p('Конец')]);
  const {id} = await call(page,'mount',{...replyProfile,source});
  await call(page,'select',id,
    {anchor:text([2,0],0),focus:text([0,0],6)},
    {anchor:dom([2,0,0],0),focus:dom([0,0,0],6)});
  expect(await call(page,'copy',id,'cut')).toMatchObject({status:'cut'});
  const cut = await checkpoint(page,id,'cut includes both separators');
  expect(cut.writes.at(-1).payload).toEqual({text:'\nРеплика\n',html:'<p></p><p>Реплика</p><p></p>'});
  expect(canonical(cut)).toEqual(doc([p('НачалоКонец')]));
  expect(response(await call(page,'history',id,'undo')).status).toBe('ok');
  expect(canonical(await checkpoint(page,id,'Undo cut'))).toEqual(source);
});

test('a selected scene break survives a confirmed rich copy and paste', async ({ page }) => {
  const original = doc([p('До сцены'), { type: 'scene_break' }, p('После сцены')]);
  const { id: from } = await call(page, 'mount', { source: original });
  const before = { kind: 'child', path: [], index: 1 };
  const after = { kind: 'child', path: [], index: 2 };
  await call(page, 'select', from, { anchor: before, focus: after }, { anchor: dom([], 1), focus: dom([], 2) });
  const copy = await call(page, 'copy', from);
  expect(copy).toMatchObject({ status: 'copied', clipboard: 'confirmed' });
  const copied = await checkpoint(page, from, 'selected atom written as bare HTML');
  expect(canonical(copied)).toEqual(original);
  expect(copied.dom).toContain('class="editor-scene-break"');
  expect(copied.state.history.undo_entries).toBe('0');
  const payload = copied.writes.at(-1).payload;
  expect(payload).toEqual({ text: '', html: '<hr>' });

  const without = doc([p('До сцены'), p('После сцены')]);
  const { id: to } = await call(page, 'mount', { source: without });
  const at = dom([], 1);
  await call(page, 'select', to, { anchor: before, focus: before }, { anchor: at, focus: at });
  const pasted = await call(page, 'paste', to, { 'text/plain': payload.text, 'text/html': payload.html });
  expect(pasted.status).toBe('inserted');
  const saved = await checkpoint(page, to, 'native fragment inserts one bare scene break');
  expect(saved.canonical).toBe(copied.canonical);
  expect(saved.state.history.undo_entries).toBe('1');
  expect(response(await call(page, 'history', to, 'undo')).status).toBe('ok');
  expect(canonical(await checkpoint(page, to, 'Undo removes only the pasted atom'))).toEqual(without);
  expect(response(await call(page, 'history', to, 'redo')).status).toBe('ok');
  expect((await checkpoint(page, to, 'Redo restores the exact atom')).canonical).toBe(saved.canonical);
});

for (const caption of ['Island', '']) test(`OSR-305 copy a table with ${caption ? 'an authored' : 'an empty'} caption, paste after a paragraph and Undo`, async ({page}) => {
  const table = {type:'table', attrs:{caption}, content:[
    {type:'table_row', content:[{type:'table_cell', content:[p('Cell')]}]},
  ]};
  const original = doc([table, p('Between')]);
  const {id} = await call(page, 'mount', {
    source: original, captionRegistry: readFileSync('packages/kwdj/dist/registry-1.1.json', 'utf8'),
  });
  const gap = index => ({kind:'child', path:[], index});
  await call(page, 'select', id, {anchor:gap(0), focus:gap(1)}, {anchor:dom([], 0), focus:dom([], 1)});
  const copy = await call(page, 'copy', id);
  expect(copy).toMatchObject({status:'copied', clipboard:'confirmed'});
  const copied = await checkpoint(page, id, 'selected whole table written to the host clipboard');
  expect(canonical(copied)).toEqual(original);
  expect(copied.writes).toHaveLength(1);
  const {text,html} = copied.writes[0].payload;
  expect(text).toBe(`${caption}\nCell`);
  expect(html).toBe(`<table><caption>${caption}</caption><tr><td><p>Cell</p></td></tr></table>`);

  await call(page, 'select', id, {anchor:gap(2), focus:gap(2)}, {anchor:dom([], 2), focus:dom([], 2)});
  const before = await checkpoint(page, id, 'caret after the following paragraph');
  const paste = await call(page, 'paste', id, {'text/plain':text, 'text/html':html});
  expect(paste).toMatchObject({status:'inserted', diagnostics:[]});
  const after = await checkpoint(page, id, 'both tables retain their exact caption');
  expect(canonical(after)).toEqual(doc([table, p('Between'), table]));
  await expect(page.locator(`#${id} table`)).toHaveCount(2);
  expect(after.state.history.undo_entries).toBe('1');
  expect(published(after).length - published(before).length).toBe(1);
  expect(response(await call(page, 'history', id, 'undo')).status).toBe('ok');
  const undone = await checkpoint(page, id, 'one Undo removes only the pasted table');
  expect(undone.canonical).toBe(before.canonical);
  expect(undone.state.selection).toEqual(before.state.selection);
  expect(undone.state.history.undo_entries).toBe('0');
});

for (const reverse of [false, true]) {
  for (const action of ['Backspace', 'Delete', 'cut']) {
    test(`OSR-411 ${action} keeps the next edit at the seam (reverse: ${reverse})`, async ({page}) => {
      const range = (a, b) => reverse ? {anchor:b, focus:a} : {anchor:a, focus:b};
      for (const across of [false, true]) {
        const source = doc(across ? [p('abc'), p('def')] : [p('abcdef')]);
        const {id} = await call(page, 'mount', {source, writer:'pending'});
        const end = across ? 2 : 5, last = across ? 1 : 0;
        await call(page, 'select', id, range(text([0,0], 1), text([last,0], end)),
          range(dom([0,0,0], 1), dom([last,0,0], end)));
        const before = await checkpoint(page, id, 'directed bcde selection');
        if (action === 'cut') {
          const start = async () => {
            expect((await call(page, 'startCopy', id, 'cut')).writers).toBe(1);
            pure(await checkpoint(page, id, 'waiting for writer'), before);
          };
          await start();
          await call(page, 'settleWriter', id, false);
          expect(await call(page, 'finish', id)).toMatchObject({status:'write_failed', clipboard:'unconfirmed'});
          const refused = await checkpoint(page, id, 'writer refused');
          pure(refused, before);
          expect(refused.raw).toEqual(before.raw);
          await start();
          await call(page, 'settleWriter', id, true);
          expect(await call(page, 'finish', id)).toMatchObject({status:'cut', clipboard:'confirmed'});
        } else {
          await page.keyboard.press(action);
        }
        const deleted = await checkpoint(page, id, 'after deletion');
        expect(canonical(deleted)).toEqual(doc([p('af')]));
        const point = {kind:'text', node:before.rows.find(row => row.path.join('/') === '0/0').node.id,
          offset:1, affinity:'after'};
        expect(deleted.state.selection).toEqual({anchor:point, focus:point});
        const actual = {text:'af', offset:1};
        expect(deleted.raw).toMatchObject({anchor:actual, focus:actual, rangeText:''});
        expect(deleted.state.history.undo_entries).toBe('1');
        const restore = async (direction, expected) => {
          expect(response(await call(page, 'history', id, direction)).status).toBe('ok');
          const restored = await checkpoint(page, id, direction);
          expect(restored.canonical).toBe(expected.canonical);
          expect(restored.state.selection).toEqual(expected.state.selection);
          expect(restored.raw).toEqual(expected.raw);
        };
        if (action === 'cut') {
          const {text:plain, html} = deleted.writes.at(-1).payload;
          expect(plain).toBe(across ? 'bc\nde' : 'bcde');
          // Paste directly at the returned caret without restoring a test selection.
          const result = await call(page, 'paste', id, {'text/plain':plain, 'text/html':html});
          expect(result.status).toBe('inserted');
          const pasted = await checkpoint(page, id, 'cut and paste');
          expect(pasted.canonical).toBe(before.canonical);
          expect(pasted.state.history.undo_entries).toBe('2');
          await restore('undo', deleted);
          await restore('undo', before);
          await restore('redo', deleted);
          await restore('redo', pasted);
          await restore('undo', deleted);
        } else {
          await restore('undo', before);
          await restore('redo', deleted);
        }
        await page.keyboard.press('x');
        expect(canonical(await checkpoint(page, id, 'next input'))).toEqual(doc([p('axf')]));
      }
    });
  }
}

test('CB03 cut waits for explicit controlled write ACK; paste reconstructs open block structure',async({page})=>{
  const {id}=await call(page,'mount',{source:richSource,writer:'pending'});await call(page,'select',id,richSelection,richDom);const before=await checkpoint(page,id,'before controlled pending cut');
  expect((await call(page,'startCopy',id,'cut')).writers).toBe(1);const pending=await checkpoint(page,id,'no deletion before writer settles');expect(pending.canonical).toBe(before.canonical);expect(pending.state.history.undo_entries).toBe('0');expect(published(pending)).toEqual(published(before));
  await call(page,'settleWriter',id,true);const cut=await call(page,'finish',id);expect(cut.status).toBe('cut');expect(cut.clipboard).toBe('confirmed');
  const deleted=await checkpoint(page,id,'cut native exact effect');expect(canonical(deleted)).toEqual(doc([p('af')]));expect(deleted.state.history.undo_entries).toBe('1');
  const caret={anchor:text([0,0],1),focus:text([0,0],1)},literal={anchor:dom([0,0,0],1),focus:dom([0,0,0],1)};await call(page,'select',id,caret,literal);
  const payload=deleted.writes.at(-1).payload;expect((await call(page,'paste',id,{'text/plain':payload.text,'text/html':payload.html})).status).toBe('inserted');const after=await checkpoint(page,id,'paste independently restores native structure');expect(canonical(after)).toEqual(richSource);expect(after.state.history.undo_entries).toBe('2');
  expect(response(await call(page,'history',id,'undo')).status).toBe('ok');expect(canonical(await checkpoint(page,id,'one Undo removes only paste'))).toEqual(doc([p('af')]));
  expect(response(await call(page,'history',id,'undo')).status).toBe('ok');expect(canonical(await checkpoint(page,id,'second Undo restores cut'))).toEqual(richSource);
});

test('CB04 writer rejection preserves exact source and history',async({page})=>{
  const {id}=await call(page,'mount',{writer:'reject'});await call(page,'select',id,plainSelection,plainDom);const before=await checkpoint(page,id,'before refused writer');const cut=await call(page,'copy',id,'cut');expect(cut.status).toBe('write_failed');expect(cut.clipboard).toBe('unconfirmed');pure(await checkpoint(page,id,'writer failure unchanged'),before);
});

const html427 = '<meta charset="utf-8"><b id="docs-internal-guid-123" style="font-weight:normal">'
  +'<span style="font-weight:700">Клён</span> <span style="font-style:italic">и дуб</span></b>';
for (const version of ['1.0.0','1.1.0']) {
  test('OSR-427 a neutral b preserves exact marks across a directed replacement, Undo and Redo '+version, async ({page}) => {
    const config = version === '1.1.0' ? replyProfile : {};
    for (const plain of [true,false]) {
      const {id} = await call(page,'mount',{...config,source:doc([p('ДоXXXПосле')])});
      await call(page,'select',id,{anchor:text([0,0],5),focus:text([0,0],2)},
        {anchor:dom([0,0,0],5),focus:dom([0,0,0],2)});
      const before = await checkpoint(page,id,'before external inline replacement');
      const result = await call(page,'paste',id,{'text/html':html427,...(plain && {'text/plain':'Клён и дуб'})});
      expect(result).toMatchObject({status:'inserted',diagnostics:['clipboard.editor_metadata_ignored'],recovery:'none'});
      const after = await checkpoint(page,id,'external inline replacement');
      expect(canonical(after)).toEqual(doc([{type:'paragraph',content:[
        {type:'text',text:'До'},{type:'text',text:'Клён',marks:[{type:'strong'}]},
        {type:'text',text:' '},{type:'text',text:'и дуб',marks:[{type:'emphasis'}]},{type:'text',text:'После'},
      ]}]));
      expect(after.dom).not.toMatch(/docs-internal-guid|font-weight|font-style/);
      expect(after.state.history.undo_entries).toBe('1');
      expect(published(after)).toHaveLength(1);
      expect(response(await call(page,'history',id,'undo')).status).toBe('ok');
      const undone = await checkpoint(page,id,'one Undo restores directed range');
      expect(undone.canonical).toBe(before.canonical);
      expect(undone.state.selection).toEqual(before.state.selection);
      expect(undone.raw).toEqual(before.raw);
      expect(response(await call(page,'history',id,'redo')).status).toBe('ok');
      const redone = await checkpoint(page,id,'one Redo restores distinct marks');
      expect(redone.canonical).toBe(after.canonical);
      expect(redone.state.selection).toEqual(after.state.selection);
    }
  });
}

test('OSR-427 inert styles, diagnosed plain fallback and raw recovery for unsupported formatting', async ({page}) => {
  const {id} = await call(page,'mount',{source:doc([p('A')])});
  const caret = text([0,0],1), point = dom([0,0,0],1);
  await call(page,'select',id,{anchor:caret,focus:caret},{anchor:point,focus:point});
  const before = await checkpoint(page,id,'before controlled HTML');
  const inert = '<b style="font-weight:normal;background-image:url(/clipboard-unexpected/image)">B</b>';
  expect(await call(page,'paste',id,{'text/html':inert})).toMatchObject({
    status:'inserted',diagnostics:['clipboard.editor_metadata_ignored'],
  });
  const neutral = await checkpoint(page,id,'no CSS applied');
  expect(canonical(neutral)).toEqual(doc([p('AB')]));
  expect(neutral.dom).not.toContain('clipboard-unexpected');
  expect(response(await call(page,'history',id,'undo')).status).toBe('ok');
  const html = '<b style="font-weight:var(--unknown)">discarded</b>';
  expect(await call(page,'paste',id,{'text/html':html,'text/plain':'plain'})).toMatchObject({
    status:'inserted',diagnostics:['clipboard.rich_branch_rejected','clipboard.plain_fallback_used','clipboard.unsupported_semantics'],
  });
  const plain = await checkpoint(page,id,'only independent plain');
  expect(canonical(plain)).toEqual(doc([p('Aplain')]));
  expect(plain.state.history.undo_entries).toBe('1');
  expect(response(await call(page,'history',id,'undo')).status).toBe('ok');
  const restored = await checkpoint(page,id,'before refusal');
  expect(restored.canonical).toBe(before.canonical);
  expect(await call(page,'paste',id,{'text/html':html})).toMatchObject({
    status:'refused',diagnostics:['clipboard.unsupported_semantics'],recovery:'retained',
  });
  pure(await checkpoint(page,id,'refusal retains the HTML'),restored);
  const raw = (await call(page,'takeRecovery',id)).capture.representations;
  expect(raw['text/html'].text).toBe(html);
  expect(raw['text/plain'].status).toBe('unavailable');
  expect(await call(page,'takeRecovery',id)).toBeNull();
});

test('CB05 parser refusal retains both original strings and blocks a new paste until explicit transfer',async({page})=>{
  const {id}=await call(page,'mount');await call(page,'select',id,plainSelection,plainDom);const before=await checkpoint(page,id,'before media branch');
  const plain='independent e\u0301\r\nplain',html='<p>prefix</p><img src="https://example.test/clipboard-resource">';
  const result=await call(page,'paste',id,{'text/plain':plain,'text/html':html});expect(result.status).toBe('refused');expect(result.diagnostics).toEqual(['clipboard.media_item_forbidden','clipboard.remote_image_forbidden']);expect(result.recovery).toBe('retained');pure(await checkpoint(page,id,'codec refusal without native publication'),before);
  const second=await call(page,'paste',id,{'text/plain':'must not replace retained source'});expect(second.failure.diagnostic.code).toBe('dom.clipboard_recovery_pending');
  const raw=await call(page,'takeRecovery',id);expect(raw.capture.representations['text/plain'].text).toBe(plain);expect(raw.capture.representations['text/html'].text).toBe(html);expect(raw.capture.retainedUtf16Units).toBe(plain.length+html.length);expect(await call(page,'takeRecovery',id)).toBeNull();
  const reads=(await checkpoint(page,id,'after explicit raw transfer')).sourceReads;expect(reads).toHaveLength(2);expect(reads[1].calls).toEqual([]);
});

test('CB06 oversize is a truthful incomplete raw receipt, never a prefix or silent fallback',async({page})=>{
  const {id}=await call(page,'mount');await call(page,'select',id,plainSelection,plainDom);const before=await checkpoint(page,id,'before source cap');const result=await call(page,'paste',id,{'text/plain':'x'.repeat(524289),'text/html':'<p>must remain unread</p>'});expect(result.status).toBe('refused');
  pure(await checkpoint(page,id,'oversize refusal'),before);const recovery=await call(page,'takeRecovery',id);expect(recovery.capture.reason).toBe('representation_limit');expect(recovery.capture.representations['text/plain']).toEqual({status:'oversize_not_retained',availability:'declared',readAttempted:true,text:null,utf16Units:524289});expect(recovery.capture.representations['text/html'].status).toBe('unread_due_limit');expect(recovery.capture.retainedUtf16Units).toBe(0);expect((await checkpoint(page,id,'oversize transferred metadata')).sourceReads.at(-1).calls).toEqual(['text/plain']);
});

test('CB07 invalid scalar raw source is retained exactly without replacement characters',async({page})=>{
  const {id}=await call(page,'mount');await call(page,'select',id,plainSelection,plainDom);const before=await checkpoint(page,id,'before non-scalar string');const result=await call(page,'paste',id,{'text/plain':'\ud800'});expect(result.status).toBe('refused');expect(result.diagnostics).toEqual(['clipboard.invalid_input']);pure(await checkpoint(page,id,'invalid scalar unchanged'),before);const recovery=await call(page,'takeRecovery',id);expect(recovery.capture.representations['text/plain'].text).toBe('\ud800');expect(recovery.capture.retainedUtf16Units).toBe(1);
});

test('CB08 original target stamp survives async decode; stale selection refuses without replay',async({page})=>{
  const {id}=await call(page,'mount',{decode:'deferred'});await call(page,'select',id,plainSelection,plainDom);const raw='fresh pending '+randomUUID();const started=await call(page,'startPaste',id,{'text/plain':raw});expect(started.reads).toEqual([['text/plain']]);
  await page.waitForFunction(id=>window.clipboardHost.asyncState(id).deferred,id);await call(page,'select',id,{anchor:text([0,0],0),focus:text([0,0],0)},{anchor:dom([0,0,0],0),focus:dom([0,0,0],0)});const before=await checkpoint(page,id,'newer actual selection while old decode pending');
  await call(page,'resolveDecode',id);const result=await call(page,'finish',id);expect(result.status).toBe('refused');expect(result.failure.diagnostic.code).toBe('dom.stale_selection');pure(await checkpoint(page,id,'stale async refusal'),before);expect((await call(page,'takeRecovery',id)).capture.representations['text/plain'].text).toBe(raw);
});

test('CB09 foreign profile candidate is native refusal with the original raw input retained',async({page})=>{
  const {id}=await call(page,'mount',{decode:'foreign-profile'});await call(page,'select',id,plainSelection,plainDom);const before=await checkpoint(page,id,'before controlled foreign semantic candidate');const raw='foreign target '+randomUUID();const result=await call(page,'paste',id,{'text/plain':raw});expect(result.status).toBe('refused');expect(result.failure.status).toBe('native_unavailable');expect(result.failure.response.value.diagnostic.code).toBe('kwdj.invalid_envelope');pure(await checkpoint(page,id,'actual native profile boundary refusal'),before);expect((await call(page,'takeRecovery',id)).capture.representations['text/plain'].text).toBe(raw);
});

test('CB10 destroy transfers pending raw and suppresses late decoder publication',async({page})=>{
  const {id}=await call(page,'mount',{decode:'deferred'});await call(page,'select',id,plainSelection,plainDom);const raw='retained across destroy '+randomUUID();await call(page,'startPaste',id,{'text/plain':raw});await page.waitForFunction(id=>window.clipboardHost.asyncState(id).deferred,id);
  const destroyed=await call(page,'destroy',id);expect(destroyed.transferStatus).toBe('pending');expect(destroyed.resources.clipboard.retiredParsers).toBe(1);await call(page,'resolveDecode',id);const outcome=await call(page,'finish',id);expect(outcome.status).toBe('refused');expect(outcome.failure.diagnostic.code).toBe('dom.disposed');const final=await call(page,'dispose',id);expect(final.clipboardTransfer.capture.representations['text/plain'].text).toBe(raw);expect(final.resources.clipboard.retainedUtf16Units).toBe(0);
});

test('CB11 observer exception cannot rewrite successful native publication',async({page})=>{
  const {id}=await call(page,'mount',{throwResult:true});await call(page,'select',id,plainSelection,plainDom);const result=await call(page,'paste',id,{'text/plain':'observed'});expect(result.status).toBe('inserted');const after=await checkpoint(page,id,'receipt survives observer throw');expect(canonical(after)).toEqual(doc([p('aobservedf')]));expect(after.state.history.undo_entries).toBe('1');
});

test('CB12 literal decomposed code points stay exact; NFC equivalence is a separate observation',async({page})=>{
  const {id}=await call(page,'mount',{source:doc([p('old')])});await call(page,'select',id,{anchor:{kind:'child',path:[],index:0},focus:{kind:'child',path:[],index:1}},{anchor:dom([],0),focus:dom([],1)});
  const result=await call(page,'paste',id,{'text/plain':'e\u0301\r\n\u00a0Я😀'});expect(result.status).toBe('inserted');const after=await checkpoint(page,id,'code points and explicit external CRLF conversion');expect(canonical(after)).toEqual(doc([{type:'paragraph',content:[{type:'text',text:'e\u0301'},{type:'hard_break'},{type:'text',text:'\u00a0Я😀'}]}]));
  const first=canonical(after).content[0].content[0].text;expect([...first].map(c=>c.codePointAt(0))).toEqual([0x65,0x301]);measurements.get(page).unicode={exactDecomposed:first==='e\u0301',equalPrecomposed:first==='é',nfcEquivalent:first.normalize('NFC')==='é',OSClipboard:'not_observed'};expect(measurements.get(page).unicode).toEqual({exactDecomposed:true,equalPrecomposed:false,nfcEquivalent:true,OSClipboard:'not_observed'});
});

for(const fixture of corpus)test(`CB13 ${fixture.id}: conversion diagnostics and actual packaged WASM owner`,async({page})=>{
  const c=fixture.cases[0],stage=await call(page,'corpusStage',fixture.id);measurements.get(page).corpusStage=stage;expect(stage.decoded.diagnostics).toEqual(c.expected.diagnostic_codes);expect(stage.sourceInput).toEqual(c.input);
  expect(stage.nativeContext.format_id).toBe('org.klenwriter.kwdj/clipboard-context/1');expect(JSON.parse(stage.nativeContext.context_json).mode).toBe(c.input.profile);
  if(c.expected.outcome==='accepted'){
    expect(stage.decoded.status).toBe('candidate');expect(stage.decoded.fragment.content).toEqual(c.kwdj.content);expect(response(stage.applied).status).toBe('ok');expect(canonical(stage.after)).toEqual(c.kwdj);expect(stage.after.state.history.undo_entries).toBe('1');expect(published(stage.after).length-published(stage.before).length).toBe(1);expect(stage.reopened.canonical).toBe(stage.after.canonical);expect(stage.undone.canonical).toBe(stage.before.canonical);expect(stage.undone.state.selection).toEqual(stage.before.state.selection);
  }else{expect(stage.decoded.status).toBe('refused');expect(stage.applied).toBeNull();expect(stage.stages.nativeProfile).toBe('not_dispatched_conversion_refusal');pure(stage.after,stage.before);}
  if(['DOC-029','DOC-030'].includes(fixture.id))expect(stage.stages.mountedPresentation).toBe('not_attempted_basic_provider_excludes_verse_or_table');
});

test('CB14 actual delivered parser remains inert under strict CSP and makes no content requests',async({page})=>{
  const value=measurements.get(page);expect(value.requests.some(url=>url.includes('/clipboard-parser.js'))).toBe(false);
  const {id}=await call(page,'mount');const before=await checkpoint(page,id,'live editor before parser-only data');
  const sources=[
    '<p>A&amp;B\r\ne\u0301<strong>X</strong><br></p>',
    '<script>window.__clipboardUnexpectedExecution=1</script><img src="https://example.test/parser-image" srcset="https://example.test/parser-2 2x">',
    '<iframe src="/clipboard-unexpected/frame"></iframe><object data="/clipboard-unexpected/object"></object><link rel="stylesheet" href="/clipboard-unexpected/style">',
    '<style>@import url(/clipboard-unexpected/css);p{background:url(/clipboard-unexpected/background)}</style><template><img src="/clipboard-unexpected/template"></template>',
    '<svg xmlns="http://www.w3.org/2000/svg"><image href="/clipboard-unexpected/svg"></image></svg><math><mi>x</mi></math>',
  ];
  const observations=[];for(const source of sources){const result=await call(page,'parser',source);expect(result.result.status).toBe('parsed');expect(result.domAfter).toBe(result.domBefore);expect(result.attack).toBe(0);observations.push(result);}
  expect(observations[0].result.nodes[0].children[0]).toEqual({kind:'text',value:'A&B\ne\u0301'});
  const deep=await call(page,'parser','<div>'.repeat(80)+'x'+'</div>'.repeat(80));expect(deep.result.status).toBe('refused');expect(deep.result.reason).toBe('depth_limit');expect(deep.domBefore).toBe(deep.domAfter);
  const over=await call(page,'parser','x'.repeat(524289));expect(over.result.status).toBe('refused');expect(over.result.reason).toBe('input_limit');expect(over.result.usage).toEqual({nodeRequests:0,attributes:0,workUnits:0,stringCopyUnits:0,maximumDepth:0});
  await page.waitForTimeout(50);pure(await checkpoint(page,id,'live editor after parser-only data and bounded observation window'),before);
  value.parser={observations,deep,over,bundle:{path:'packages/kwdj/dist/clipboard-parser.js',sha256:createHash('sha256').update(readFileSync('packages/kwdj/dist/clipboard-parser.js')).digest('hex')},observationWindowMs:50,scope:'Actual delivered bundle/no content request observed; parser source and bundle graph gates are separate'};
  expect(value.requests.filter(url=>url.endsWith('/packages/kwdj/clipboard-parser.js'))).toHaveLength(1);expect(value.unexpectedRequests).toEqual([]);
});

test('CB15 unsupported internal MIME has explicit noncapture and never silently falls back to plain',async({page})=>{
  const {id}=await call(page,'mount');await call(page,'select',id,plainSelection,plainDom);const before=await checkpoint(page,id,'before unsupported internal format');
  const outcome=await call(page,'paste',id,{'text/plain':'must not be used','application/vnd.klenwriter.editor.fragment+json':'{"profile":"foreign"}'});expect(outcome.status).toBe('refused');pure(await checkpoint(page,id,'internal format native unchanged'),before);
  const receipt=await call(page,'takeRecovery',id);expect(receipt.capture.reason).toBe('unsupported_internal');expect(receipt.capture.metadata.internalFragment).toBe('present');expect(receipt.capture.representations['text/plain'].readAttempted).toBe(false);expect(receipt.capture.retainedUtf16Units).toBe(0);expect((await checkpoint(page,id,'internal format metadata transfer')).sourceReads.at(-1).calls).toEqual([]);
});

test('CB16 controlled paste event is canceled only inside the owned editor',async({page})=>{
  const {id}=await call(page,'mount');await call(page,'select',id,plainSelection,plainDom);const marker='event-'+randomUUID();const event=await call(page,'dispatchPaste',id,{'text/plain':marker});expect(event.isTrusted).toBe(false);expect(event.defaultPrevented).toBe(true);
  await page.waitForFunction(({id,index})=>window.clipboardHost.asyncState(id).pasteResults>index,{id,index:event.index});expect((await call(page,'pasteOutcome',id,event.index)).status).toBe('inserted');const after=await checkpoint(page,id,'owned synthetic event native effect');expect(canonical(after)).toEqual(doc([p('a'+marker+'f')]));expect(after.state.history.undo_entries).toBe('1');
  const outside=await call(page,'dispatchPaste',id,{'text/plain':'outside untouched'},true);expect(outside.defaultPrevented).toBe(false);pure(await checkpoint(page,id,'outside event did not invoke editor'),after);expect((await checkpoint(page,id,'outside source has no reads')).sourceReads.at(-1).calls).toEqual([]);
});

const verseLine = (value, indent = 0, marks) => ({
  type: 'verse_line', ...(indent ? {attrs:{indent}} : {}),
  content: [{type:'text', text:value, ...(marks ? {marks} : {})}],
});
const poetry = content => ({...doc([{type:'verse',content}]), profile:'poetry'});
async function selectVerse(page, id, last = 0, marked = false) {
  const anchor = text([0,0,0],1), focus = text([0,last,0],5);
  const point = index => [0,index,0,...(marked ? [0] : []),0];
  await call(page,'select',id,{anchor,focus},{anchor:dom(point(0),1),focus:dom(point(last),5)});
}

for (const marked of [false,true]) {
  test(`OSR-415 one verse line offers confirmed text only and never authorizes Cut (marked: ${marked})`, async ({page}) => {
    const config = marked ? { captionRegistry:readFileSync('packages/kwdj/dist/registry-1.1.json','utf8') } : {};
    const source = poetry([verseLine('ЛесШумит', marked ? 4 : 0, marked ? [{type:'strong'}] : undefined)]);
    const {id} = await call(page,'mount',{...config, source, verseCopy:'allow'});
    await selectVerse(page,id,0,marked);
    const before = await checkpoint(page,id,'verse selection');
    expect(await call(page,'copy',id)).toMatchObject({status:'copied',clipboard:'confirmed',submission:null});
    expect(await call(page,'copy',id,'cut')).toMatchObject({status:'refused',clipboard:'not_attempted',submission:null});
    const after = await checkpoint(page,id,'after copy and refused cut');
    pure(after,before);
    expect(after.confirmations).toEqual([{format:'text/plain',omits:['verse_line','indent','marks'],hasMarks:marked}]);
    expect(after.writes.map(w => w.payload)).toEqual([{text:'есШу'}]);
  });
}

test('OSR-415 strict, denied, stale and failed writes never cut or create history', async ({page}) => {
  for (const verseCopy of [undefined,'deny','blur','allow']) {
    const {id} = await call(page,'mount',{source:poetry([verseLine('ЛесШумит')]),verseCopy,writer:'reject'});
    await selectVerse(page,id);
    const before = await checkpoint(page,id,'before verse copy');
    const result = await call(page,'copy',id);
    expect(result).toMatchObject(verseCopy === 'allow' ? {status:'write_failed',clipboard:'unconfirmed'}
      : {status:'refused',clipboard:'not_attempted'});
    if (verseCopy === 'blur') expect(result.failure.diagnostic.code).toBe('dom.stale_selection');
    const after = await checkpoint(page,id,'after unsuccessful verse copy');
    expect(after.confirmations).toHaveLength(verseCopy ? 1 : 0);
    expect(after.writes).toHaveLength(verseCopy === 'allow' ? 1 : 0);
    pure(after,before);
  }
});

test('OSR-415 multiple lines, stanza boundaries and poetry prose refuse before confirmation', async ({page}) => {
  const line = verseLine('ЛесШумит');
  for (const last of [1,2,null]) {
    const source = last === null ? {...doc([p('ЛесШумит')]),profile:'poetry'}
      : poetry([line,...(last === 2 ? [{type:'stanza_break',attrs:{blank_lines:1}}] : []),line]);
    const {id} = await call(page,'mount',{source,verseCopy:'allow'});
    if (last === null) await call(page,'select',id,{anchor:text([0,0],1),focus:text([0,0],5)},
      {anchor:dom([0,0,0],1),focus:dom([0,0,0],5)});
    else await selectVerse(page,id,last);
    const before = await checkpoint(page,id,'unsupported verse boundary');
    for (const action of ['copy','cut']) {
      expect(await call(page,'copy',id,action)).toMatchObject({status:'refused',clipboard:'not_attempted'});
    }
    const after = await checkpoint(page,id,'no plain downgrade');
    expect(after.confirmations).toEqual([]);
    expect(after.writes).toEqual([]);
    pure(after,before);
  }
});

test('OSR-415 late rich Cut receipt cannot delete a newer selection with poetry export enabled', async ({page}) => {
  const {id} = await call(page,'mount',{source:richSource,verseCopy:'allow',writer:'pending'});
  await call(page,'select',id,richSelection,richDom);
  expect((await call(page,'startCopy',id,'cut')).writers).toBe(1);
  await call(page,'select',id,{anchor:text([0,0],0),focus:text([0,0],1)},
    {anchor:dom([0,0,0],0),focus:dom([0,0,0],1)});
  await page.keyboard.press('x');
  const newer = await checkpoint(page,id,'newer text before ACK');
  const updated = structuredClone(richSource);
  updated.content[0].content[0].text = 'x';
  expect(canonical(newer)).toEqual(updated);
  expect(newer.writes[0].payload.html).toContain('<strong>bc</strong>');
  expect(newer.confirmations).toEqual([]);
  await call(page,'settleWriter',id,true);
  expect(await call(page,'finish',id)).toMatchObject({status:'copied_but_not_cut',clipboard:'confirmed',submission:null});
  pure(await checkpoint(page,id,'after late ACK'),newer);
});

const stanza416 = { type:'verse', content:[
  verseLine('Шумит',3), {type:'stanza_break',attrs:{blank_lines:2}}, verseLine('Лес',1),
]};
const chapter416 = value => ({ ...doc([p(value),stanza416,p('Конец')]), profile:'poetry' });

for (const version of ['1.0.0','1.1.0']) {
  test('OSR-416 plain paste in a poetry paragraph keeps profile, stanza, selection and one Undo/Redo ' + version, async ({page}) => {
    const config = version === '1.1.0' ? replyProfile : {};
    for (const [original, from, to, value] of [['ДоПосле',2,2,'X'],['ДоубратьПосле',8,2,'  X😀']]) {
      const {id} = await call(page,'mount',{...config,source:chapter416(original)});
      await call(page,'select',id,{anchor:text([0,0],from),focus:text([0,0],to)},
        {anchor:dom([0,0,0],from),focus:dom([0,0,0],to)});
      const before = await checkpoint(page,id,'before plain poetry paragraph');
      const receipt = await call(page,'paste',id,{'text/plain':value});
      expect(receipt).toMatchObject({status:'inserted',diagnostics:[],recovery:'none'});
      const after = await checkpoint(page,id,'after plain poetry paragraph');
      expect(canonical(after)).toEqual(chapter416('До'+value+'После'));
      expect(after.state.history).toMatchObject({undo_entries:'1',redo_entries:'0'});
      expect(after.state.selection.anchor).toEqual(after.state.selection.focus);
      expect(after.state.selection.focus.offset).toBe(2+value.length);
      expect(after.raw.focus).toMatchObject({path:[0,0,0],offset:2+value.length});
      expect(published(after)).toHaveLength(1);
      expect(await call(page,'takeRecovery',id)).toBeNull();
      expect(response(await call(page,'history',id,'undo')).status).toBe('ok');
      const undone = await checkpoint(page,id,'poetry paragraph undo');
      expect(undone.canonical).toBe(before.canonical);
      expect(undone.state.selection).toEqual(before.state.selection);
      expect(undone.raw).toEqual(before.raw);
      expect(undone.state.history).toMatchObject({undo_entries:'0',redo_entries:'1'});
      expect(response(await call(page,'history',id,'redo')).status).toBe('ok');
      const redone = await checkpoint(page,id,'poetry paragraph redo');
      expect(redone.canonical).toBe(after.canonical);
      expect(redone.state.selection).toEqual(after.state.selection);
      expect(redone.raw).toEqual(after.raw);
      expect(redone.state.history).toMatchObject({undo_entries:'1',redo_entries:'0'});
    }
  });
}

test('OSR-416 an empty poetry paragraph accepts literal text without creating a verse', async ({page}) => {
  const {id} = await call(page,'mount',{source:chapter416('')});
  const caret = {kind:'child',path:[0],index:0};
  await call(page,'select',id,{anchor:caret,focus:caret},{anchor:dom([0],0),focus:dom([0],0)});
  const before = await checkpoint(page,id,'before empty poetry paragraph');
  const value = '  <br>😀';
  expect(await call(page,'paste',id,{'text/plain':value})).toMatchObject({status:'inserted',recovery:'none'});
  const filled = await checkpoint(page,id,'filled poetry paragraph');
  expect(canonical(filled)).toEqual(chapter416(value));
  expect(response(await call(page,'history',id,'undo')).status).toBe('ok');
  const undone = await checkpoint(page,id,'empty paragraph undo');
  expect(undone.canonical).toBe(before.canonical);
  expect(undone.state.selection).toEqual(before.state.selection);
  expect(response(await call(page,'history',id,'redo')).status).toBe('ok');
  expect((await checkpoint(page,id,'empty paragraph redo')).canonical).toBe(filled.canonical);
});

test('OSR-416 incompatible input and ranges spanning a verse retain the original clipboard', async ({page}) => {
  const cases = [
    [[0,0],{'text/plain':'X\r\nY'}],
    [[0,0],{'text/plain':'X\n\nY'}],
    [[0,0],{'text/plain':'X','text/html':'<b>X</b>'}],
    [[1,0,0],{'text/plain':'X'}],
    [[2,0],{'text/plain':'X'}],
  ];
  for (const [end, payload] of cases) {
    const {id} = await call(page,'mount',{source:chapter416('ДоПосле')});
    await call(page,'select',id,{anchor:text([0,0],2),focus:text(end,2)},
      {anchor:dom([0,0,0],2),focus:dom([...end,0],2)});
    const before = await checkpoint(page,id,'before unsupported poetry paste');
    expect(await call(page,'paste',id,payload)).toMatchObject({status:'refused',recovery:'retained'});
    const next = await call(page,'paste',id,{'text/plain':'next'});
    expect(next.failure.diagnostic.code).toBe('dom.clipboard_recovery_pending');
    const after = await checkpoint(page,id,'refused poetry and blocked follow-up');
    pure(after,before);
    expect(after.raw).toEqual(before.raw);
    const raw = (await call(page,'takeRecovery',id)).capture.representations;
    expect(raw['text/plain'].text).toBe(payload['text/plain']);
    expect(raw['text/html'].text).toBe(payload['text/html'] ?? null);
    expect(await call(page,'takeRecovery',id)).toBeNull();
  }
});

test('OSR-416 editing one indented verse line beside a paragraph preserves the stanza', async ({page}) => {
  const {id} = await call(page,'mount',{source:chapter416('ДоПосле')});
  const caret = text([1,0,0],1), point = dom([1,0,0,0],1);
  await call(page,'select',id,{anchor:caret,focus:caret},{anchor:point,focus:point});
  const before = await checkpoint(page,id,'before verse destination');
  expect(await call(page,'paste',id,{'text/plain':'X'})).toMatchObject({status:'inserted',recovery:'none'});
  const expected = canonical(before);
  expected.content[1].content[0].content[0].text = 'ШXумит';
  expect(canonical(await checkpoint(page,id,'unchanged indent and stanza'))).toEqual(expected);
  expect(response(await call(page,'history',id,'undo')).status).toBe('ok');
  expect((await checkpoint(page,id,'restored indent and stanza')).canonical).toBe(before.canonical);
});

for (const indent of [0, 4]) test(`OSR-345 plain verse paste keeps leading spaces as text at indent ${indent} across Undo and reopen`, async ({ page }) => {
  const poem = value => ({ ...doc([{ type: 'verse', content: [
    { type: 'verse_line', ...(indent ? { attrs: { indent } } : {}), content: [{ type: 'text', text: value }] },
  ] }]), profile: 'poetry' });
  const { id } = await call(page, 'mount', { source: poem('Свет') });
  const caret = text([0, 0, 0], 0), point = dom([0, 0, 0, 0], 0);
  await call(page, 'select', id, { anchor: caret, focus: caret }, { anchor: point, focus: point });
  const paste = await call(page, 'paste', id, { 'text/plain': '  Лунный ' });
  expect(paste, JSON.stringify(paste)).toMatchObject({ status: 'inserted', diagnostics: [] });
  const after = await checkpoint(page, id, 'plain poetry paste');
  expect(canonical(after)).toEqual(poem('  Лунный Свет'));
  expect(after.state.history.undo_entries).toBe('1');
  expect(response(await call(page, 'history', id, 'undo')).status).toBe('ok');
  expect(canonical(await checkpoint(page, id, 'paste Undo'))).toEqual(poem('Свет'));
  const fresh = await call(page, 'mount', { source: after.canonical });
  expect((await checkpoint(page, fresh.id, 'paste reopen')).canonical).toBe(after.canonical);
});

test('OSR-345 multiline plain verse paste preserves stanza breaks and independent leading spaces', async ({ page }) => {
  const line = value => ({ type: 'verse_line', content: value ? [{ type: 'text', text: value }] : [] });
  const poem = content => ({ ...doc([{ type: 'verse', content }]), profile: 'poetry' });
  const { id } = await call(page, 'mount', { source: poem([line('Свет')]) });
  const caret = text([0, 0, 0], 0), point = dom([0, 0, 0, 0], 0);
  await call(page, 'select', id, { anchor: caret, focus: caret }, { anchor: point, focus: point });
  const paste = await call(page, 'paste', id, { 'text/plain': '  Ночь\n\n    Лунный ' });
  expect(paste, JSON.stringify(paste)).toMatchObject({ status: 'inserted', diagnostics: [] });
  expect(canonical(await checkpoint(page, id, 'multiline poetry paste'))).toEqual(poem([
    line('  Ночь'), { type: 'stanza_break', attrs: { blank_lines: 1 } }, line('    Лунный Свет'),
  ]));
  expect(response(await call(page, 'history', id, 'undo')).status).toBe('ok');
  expect(canonical(await checkpoint(page, id, 'multiline paste Undo'))).toEqual(poem([line('Свет')]));
});

const recoveryProfile = readFileSync('packages/kwdj/dist/registry-1.1.json', 'utf8');
const mediaPaste = { 'text/plain': 'частное e\u0301\r\noriginal', 'text/html': '<img src="https://example.test/blocked">' };

async function mountRecovery(page, recoveryLabel, config = {}) {
  const { id } = await call(page, 'mount', { recoveryLabel, captionRegistry: recoveryProfile, ...config });
  await call(page, 'select', id, plainSelection, plainDom);
  return { id, panel: page.getByRole('region', { name: recoveryLabel, exact: true }) };
}

async function nextPaste(page, id) {
  await call(page, 'select', id, plainSelection, plainDom);
  expect((await call(page, 'paste', id, { 'text/plain': 'next' })).status).toBe('inserted');
  expect(JSON.parse(await call(page, 'snapshot', id))).toEqual(doc([p('anextf')]));
}

for (const keep of [true, false]) {
  test('OSR-386 blocked retry, keyboard ' + (keep ? 'transfer' : 'discard') + ', fresh paste', async ({ page }) => {
    const { id, panel } = await mountRecovery(page, 'Chapter A');
    const before = await call(page, 'inspect', id);
    const event = await call(page, 'dispatchPaste', id, mediaPaste);
    expect(event.defaultPrevented).toBe(true);
    const take = panel.getByRole('button', { name: 'Keep original' });
    await expect(take).toBeVisible();
    await expect(panel.getByRole('status')).toContainText('Paste stopped');
    const second = await call(page, 'paste', id, { 'text/plain': 'blocked' });
    expect(second.failure.diagnostic.code).toBe('dom.clipboard_recovery_pending');
    const after = await call(page, 'inspect', id);
    expect(after.sourceReads.at(-1).calls).toEqual([]);
    expect(JSON.stringify(after)).not.toContain('частное');
    expect(after.resources.clipboard.retainedRecoveries).toBe(1);
    expect(after.canonical).toBe(before.canonical);
    expect(after.state.history).toEqual(before.state.history);
    expect(await panel.textContent()).not.toContain('частное');
    await take.focus();
    if (!keep) await page.keyboard.press('Tab');
    await page.keyboard.press(keep ? 'Enter' : 'Space');
    await expect(take).toBeHidden();
    expect((await call(page, 'asyncState', id)).resources.clipboard.retainedRecoveries).toBe(0);
    expect(await call(page, 'snapshot', id)).toBe(before.canonical);
    if (keep) {
      expect(await panel.locator('pre').allTextContents()).toEqual(Object.values(mediaPaste));
      await expect(panel.locator('img')).toHaveCount(0);
    } else await expect(panel.locator('pre')).toHaveCount(0);
    await nextPaste(page, id);
    if (keep) {
      await panel.getByRole('button', { name: 'Clear saved copy' }).press('Enter');
      await expect(panel.locator('pre')).toHaveCount(0);
    }
  });
}

test('OSR-386 oversized capture offers an honest receipt even with zero retained units', async ({ page }) => {
  const { id, panel } = await mountRecovery(page, 'Incomplete');
  const refusal = await call(page, 'paste', id, { 'text/plain': 'x'.repeat(524289) });
  expect(refusal.recovery).toBe('retained');
  await panel.getByRole('button', { name: 'Keep original' }).click();
  await expect(panel.getByRole('status')).toContainText('No complete text');
  await expect(panel.locator('pre')).toHaveCount(0);
  await nextPaste(page, id);
});

for (const close of [false, true]) {
  test('OSR-386 timeout before decoder settles, ' + (close ? 'change chapter' : 'same mount'), async ({ page }) => {
    const { id, panel } = await mountRecovery(page, 'Old chapter', { decode: 'deferred-once' });
    await page.clock.install();
    await call(page, 'startPaste', id, { 'text/plain': 'old chapter secret' });
    await page.waitForFunction(id => window.clipboardHost.asyncState(id).deferred, id, { timeout: 5000 });
    await page.clock.fastForward(15100);
    const result = await call(page, 'finish', id);
    expect(result.failure.diagnostic.code).toBe('dom.clipboard_timeout');
    expect(result.recovery).toBe('pending');
    const take = panel.getByRole('button', { name: 'Keep original' });
    await expect(take).toBeHidden();
    await expect(panel.getByRole('status')).toContainText('Waiting');
    const blocked = await call(page, 'paste', id, { 'text/plain': 'blocked' });
    expect(blocked.failure.diagnostic.code).toBe('dom.busy');
    let fresh;
    if (close) {
      expect((await call(page, 'destroy', id)).transferStatus).toBe('pending');
      fresh = await mountRecovery(page, 'New chapter');
      await nextPaste(page, fresh.id);
    }
    await call(page, 'resolveDecode', id);
    await expect(take).toBeVisible();
    await take.press('Enter');
    expect(await panel.locator('pre').allTextContents()).toEqual(['old chapter secret']);
    expect((await call(page, 'asyncState', id)).pasteResults).toBe(2);
    if (close) {
      expect(await fresh.panel.textContent()).not.toContain('secret');
      await expect(fresh.panel.getByRole('button')).toHaveCount(0);
      expect(JSON.parse(await call(page, 'snapshot', fresh.id))).toEqual(doc([p('anextf')]));
    } else {
      expect(JSON.parse(await call(page, 'snapshot', id))).toEqual(doc([p('abc'), p('def')]));
      await nextPaste(page, id);
    }
  });
}

const readySignal = { same: true, pending: 0, retainedRecoveries: 1, retiredParsers: 0 };
async function timeoutPaste(page, id, beforeDeadline) {
  await page.clock.install();
  await call(page, 'startPaste', id, { 'text/plain': 'delayed original' });
  await page.waitForFunction(id => window.clipboardHost.asyncState(id).deferred, id);
  if (beforeDeadline) await beforeDeadline();
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  await page.clock.fastForward(15100);
  const outcome = await call(page, 'finish', id);
  expect(outcome).toMatchObject({ recovery: 'pending', status: 'refused', submission: null });
  expect(await call(page, 'asyncState', id)).toMatchObject({
    recoverySignals: [], pasteResults: 1,
    resources: { clipboard: { pending: 1, retiredParsers: 1, retainedRecoveries: 0 } },
  });
  return outcome;
}

for (const keep of [false, true]) {
  test('OSR-420 no polling before explicit ' + (keep ? 'take' : 'discard') + ' after a deadline', async ({ page }) => {
    const { id, panel } = await mountRecovery(page, 'Explicit choice', { decode: 'deferred-once', throwResult: true });
    const before = await call(page, 'inspect', id);
    const outcome = await timeoutPaste(page, id);
    expect(outcome.failure.diagnostic.code).toBe('dom.clipboard_timeout');
    const action = panel.getByRole('button', { name: keep ? 'Keep original' : 'Discard' });
    expect(await action.isVisible()).toBe(false);
    expect((await call(page, 'paste', id, { 'text/plain': 'busy' })).failure.diagnostic.code).toBe('dom.busy');
    await call(page, 'resolveDecode', id);
    // Browser timers and animation frames remain stopped throughout delivery.
    expect(await call(page, 'asyncState', id)).toMatchObject({ recoverySignals: [readySignal], pasteResults: 2 });
    expect(await action.isVisible()).toBe(true);
    expect((await call(page, 'paste', id, { 'text/plain': 'again' })).failure.diagnostic.code).toBe('dom.clipboard_recovery_pending');
    const pending = await call(page, 'inspect', id);
    expect(pending.sourceReads.map(r => r.calls)).toEqual([['text/plain'], [], []]);
    expect(pending.state.history).toEqual(before.state.history);
    expect(pending.canonical).toBe(before.canonical);
    expect(JSON.stringify(pending)).not.toContain('delayed original');
    await page.clock.resume();
    await action.press('Enter');
    expect(await panel.locator('pre').allTextContents()).toEqual(keep ? ['delayed original'] : []);
    await nextPaste(page, id);
    expect(await call(page, 'asyncState', id)).toMatchObject({ recoverySignals: [readySignal], pasteResults: 4 });
  });
}

test('OSR-420 replace cancels the paste but the retained original keeps its own target', async ({ page }) => {
  const { id } = await call(page, 'mount', { decode: 'deferred' });
  await call(page, 'select', id, plainSelection, plainDom);
  const before = await call(page, 'inspect', id);
  const replacement = doc([p('Fresh chapter')]);
  const outcome = await timeoutPaste(page, id, async () => {
    expect(response(await call(page, 'replace', id, replacement)).status).toBe('ok');
  });
  expect(outcome.failure.diagnostic.code).toBe('dom.stale_selection');
  await call(page, 'resolveDecode', id);
  expect(await call(page, 'asyncState', id)).toMatchObject({ recoverySignals: [readySignal], pasteResults: 1 });
  const saved = await call(page, 'takeRecovery', id);
  expect(saved.stamp).toEqual(before.state.stamp);
  expect(saved.reason).toBe('dom.stale_selection');
  expect(saved.capture.representations['text/plain'].text).toBe('delayed original');
  expect(await call(page, 'takeRecovery', id)).toBeNull();
  const after = await call(page, 'inspect', id);
  expect(canonical(after)).toEqual(replacement);
  expect(after.state.history.undo_entries).toBe('0');
});

test('OSR-420 destroy suppresses readiness and hands the original to the pending transfer', async ({ page }) => {
  const { id } = await call(page, 'mount', { decode: 'deferred' });
  await call(page, 'select', id, plainSelection, plainDom);
  await timeoutPaste(page, id);
  expect((await call(page, 'destroy', id)).transferStatus).toBe('pending');
  await call(page, 'resolveDecode', id);
  const final = await call(page, 'dispose', id);
  expect(final.clipboardTransfer.capture.representations['text/plain'].text).toBe('delayed original');
  expect(await call(page, 'asyncState', id)).toMatchObject({ recoverySignals: [], pasteResults: 1 });
});

test('OSR-386 destroy while retained, two independent mounts and explicit discard', async ({ page }) => {
  const a = await mountRecovery(page, 'First');
  await call(page, 'paste', a.id, mediaPaste);
  expect((await call(page, 'destroy', a.id)).transferStatus).toBe('transferred');
  const b = await mountRecovery(page, 'Second');
  await call(page, 'paste', b.id, { ...mediaPaste, 'text/plain': 'second only' });
  await a.panel.getByRole('button', { name: 'Discard' }).press('Space');
  await expect(a.panel.locator('pre')).toHaveCount(0);
  expect(JSON.stringify(await call(page, 'dispose', a.id))).not.toContain('частное');
  await b.panel.getByRole('button', { name: 'Keep original' }).press('Enter');
  expect(await b.panel.locator('pre').first().textContent()).toBe('second only');
  await nextPaste(page, b.id);
});

test('OSR-386 selecting a saved original never records it in fixture observations', async ({ page }) => {
  const { id, panel } = await mountRecovery(page, 'Private');
  await call(page, 'paste', id, mediaPaste);
  await panel.getByRole('button', { name: 'Keep original' }).click();
  const other = await call(page, 'mount');
  const selection = await panel.locator('pre').first().evaluate(element => {
    const range = document.createRange();
    range.selectNodeContents(element.firstChild);
    const selected = getSelection();
    selected.removeAllRanges();
    selected.addRange(range);
    return selected.toString();
  });
  expect(selection).toContain('частное');
  for (const editor of [id, other.id]) {
    const inspected = await call(page, 'inspect', editor);
    expect(JSON.stringify(inspected)).not.toContain('частное');
    expect(inspected.raw).toBeNull();
  }
  const observation = await call(page, 'parser', '<p>unrelated</p>');
  expect(JSON.stringify(observation)).not.toContain('частное');
  await expect(call(page, 'mount', { writer: 'platform', recoveryLabel: 'Unsafe' }))
    .rejects.toThrow('Platform capture cannot be combined with recovery');
});
