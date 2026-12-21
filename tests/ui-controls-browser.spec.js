// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { canonicalizeRaw } from '../scripts/canonical-reference/reference.mjs';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const nativePath='contracts/ui/v1/native-oracles.json', nestingPath='contracts/ui/v1/nesting-oracles.json';
const nativeBytes=readFileSync(nativePath), nestingBytes=readFileSync(nestingPath);
const native=JSON.parse(nativeBytes), nesting=JSON.parse(nestingBytes);
const literals=new Map([...native.cases,...nesting.cases].map(c=>[c.id,c]));
const records=new WeakMap();
const call=(page,method,...args)=>page.evaluate(({method,args})=>window.ui42[method](...args),{method,args});
const root=(page,id)=>page.locator(`#${id}`);
const control=(page,id,key)=>root(page,id).locator(`[data-editor-ui-action="${key}"]`);
const add=(page,id)=>root(page,id).locator('[data-editor-ui-control="add"]');
const move=(page,id)=>root(page,id).locator('[data-editor-ui-control="move"]');
const documentEvents=state=>state.events.filter(e=>e.change.kind==='document');
const stateEvents=state=>state.events.filter(e=>e.change.kind==='state');
const submitted=state=>state.results.filter(r=>r.status==='submitted');
const point=(roles,p)=>p===null?null:Object.fromEntries(Object.entries(p).map(([k,v])=>[k,['node','parent'].includes(k)?roles[v]??v:v]));
const selection=(roles,s)=>s===null?null:{anchor:point(roles,s.anchor),focus:point(roles,s.focus)};
const rolePaths=paths=>Object.fromEntries(Object.entries(paths).map(([k,v])=>[k,Array.isArray(v)?v:v.kind==='synthetic_root'?[]:v.path]));
const idsAt=state=>state.rows.map(r=>r.node.id).sort();
const receiptHash=bytes=>createHash('sha256').update(bytes).digest('hex');
async function mounted(page,configuration={}){
  const value=await call(page,'mount',configuration);records.get(page).mounts.push(value.id);
  expect(value.ready).toBe('ready');expect(value.uiReady).toBe('ready');
  if(configuration.createUiBeforeReady)expect(value.uiCreation).toEqual({mountedPhase:'loading',loaderHeld:true});
  expect(await root(page,value.id).getByRole('status').textContent()).not.toMatch(/^(Открываем документ…|Opening document…)$/);return value.id;
}
async function checkpoint(page,id,label){
  const value=await call(page,'inspect',id),statusText=await root(page,id).getByRole('status').textContent();records.get(page).checkpoints.push({label,id,...value,statusText});return value;
}
async function editorFocus(page,id){
  const response=await call(page,'editorFocus',id);expect(['completed','queued']).toContain(response.status);expect(response.response.status).toBe('ok');
  await expect(page.locator(`#${id}-editor`)).toBeFocused();
}
async function activate(page,id,key,method='pointer'){
  const button=control(page,id,key);await expect(button).toHaveAttribute('aria-disabled','false');
  if(method==='keyboard'){
    await editorFocus(page,id);await page.keyboard.press('Shift+Tab');
    await expect(control(page,id,'strong')).toBeFocused();
    if(key!=='strong')await button.focus();await page.keyboard.press('Enter');
  }else await button.click();
}
async function waitSubmissions(page,id,count){await expect.poll(async()=>submitted(await call(page,'inspect',id)).length).toBe(count);}
function unchanged(after,before){expect(after.canonical).toBe(before.canonical);expect(after.state).toEqual(before.state);expect(after.rows).toEqual(before.rows);expect(after.events).toEqual(before.events);}
function nativeChanged(after,before,item,{notes=false}={}){
  const e=item.expected,afterCanonical=notes?e.canonical:item.after_canonical??e.canonical_json;
  expect(after.canonical).toBe(afterCanonical);expect(after.state.stamp.revision).toBe(String(BigInt(before.state.stamp.revision)+1n));
  expect(after.state.history.undo_entries).toBe('1');expect(after.state.history.redo_entries).toBe('0');expect(after.state.dirty).toBe(true);
  expect(after.state.saved_revision).toBe('0');expect(documentEvents(after).length-documentEvents(before).length).toBe(1);
  const delta=e.stampDelta??e.command?.stamp_delta??{revision:1,selection_epoch:0,history_epoch:1};
  for(const key of ['revision','selection_epoch','history_epoch'])expect(BigInt(after.state.stamp[key])-BigInt(before.state.stamp[key])).toBe(BigInt(delta[key]));
  expect(stateEvents(after).length-stateEvents(before).length).toBe(0);
  expect(submitted(after).length-submitted(before).length).toBe(1);expect(submitted(after).at(-1).response.status).toBe('ok');
  expect(idsAt(after)).toEqual([...idsAt(before),...idsAt(after).filter(id=>!idsAt(before).includes(id))].sort());
}
async function nativeUndoRedo(page,id,item,before,after){
  const result=await call(page,'history',id,'undo');expect(result.response.status).toBe('ok');
  const undone=await checkpoint(page,id,'undo exact input, IDs, selection and stored marks');
  expect(undone.canonical).toBe(before.canonical);expect(undone.state.selection).toEqual(before.state.selection);expect(undone.state.stored_marks).toEqual(before.state.stored_marks);expect(idsAt(undone)).toEqual(idsAt(before));
  expect(undone.state.history.undo_entries).toBe('0');expect(undone.state.history.redo_entries).toBe('1');
  expect((await call(page,'history',id,'redo')).response.status).toBe('ok');
  const redone=await checkpoint(page,id,'redo exact output, IDs and directed selection');expect(redone.canonical).toBe(after.canonical);expect(redone.state.selection).toEqual(after.state.selection);expect(idsAt(redone)).toEqual(idsAt(after));
  expect(redone.state.history.undo_entries).toBe('1');expect(redone.state.history.redo_entries).toBe('0');
}

test.beforeEach(async({page},info)=>{
  const record={engine:info.project.name,installedBrowser:false,scope:'Actual packaged mounted SDK2/WASM/UI; browser-protocol keyboard/pointer. Explicit synthetic composition is controlled integration, not OS IME.',
    frozen:[{path:nativePath,bytes:nativeBytes.length,sha256:receiptHash(nativeBytes)},{path:nestingPath,bytes:nestingBytes.length,sha256:receiptHash(nestingBytes)}],errors:[],externalRequests:[],mounts:[],checkpoints:[],cleanup:[]};
  records.set(page,record);page.on('pageerror',error=>record.errors.push(error.message));page.on('request',request=>{if(!request.url().startsWith('http://127.0.0.1:4174/'))record.externalRequests.push(request.url());});
  await page.addInitScript(()=>{window.uiPolicy=[];document.addEventListener('securitypolicyviolation',event=>window.uiPolicy.push({directive:event.effectiveDirective,blocked:event.blockedURI}));});
  const response=await page.goto('/ui');record.csp=response.headers()['content-security-policy'];expect(record.csp).toContain("default-src 'none'");expect(record.csp).not.toContain("'unsafe-inline'");expect(record.csp).not.toContain("'unsafe-eval'");
  await page.waitForFunction(()=>!!window.ui42,undefined,{timeout:15000});
});
test.afterEach(async({page},info)=>{
  const record=records.get(page);if(!record)return;
  try{
    for(const id of record.mounts){const result=await call(page,'destroy',id);record.cleanup.push({id,...result});expect(result.ui).toEqual({listeners:0,observers:0,animationFrames:0,subscriptions:0,hostRequests:0,continuations:0,dragGestures:0,pointerCaptures:0});
      expect(result.mounted.dom.listeners).toBe(0);expect(result.mounted.dom.observers).toBe(0);expect(result.mounted.dom.continuations).toBe(0);expect(result.mounted.selection).toEqual({bookmarks:0,restoreTickets:0,activePointers:0,animationFrames:0});
      expect(result.mounted.clipboard).toEqual({pending:0,continuations:0,retainedTextBytes:0});for(const key of ['sessions','listeners','queued_mutations','queued_bytes','pending_tickets','host_requests','task_continuations'])expect(result.mounted.sdk[key]).toBe(0);
      expect(result.mounted.hostRequests).toEqual({pending:0,focusContinuations:0});
    }
    if(record.cleanup.length)expect(record.cleanup.at(-1).native).toEqual({sessions:0,snapshot_handles:0,snapshot_bytes:'0',protected_cursors:0});
    record.policy=await page.evaluate(()=>window.uiPolicy);expect(record.errors).toEqual([]);expect(record.externalRequests).toEqual([]);expect(record.policy).toEqual([]);
  }finally{
    record.status=info.status;mkdirSync('artifacts/ui',{recursive:true});const path=`artifacts/ui/${info.project.name}-controls-${info.testId.replaceAll(/[^a-zA-Z0-9_-]/g,'_')}.json`;
    writeFileSync(path,JSON.stringify(record,null,2)+'\n');await info.attach('ui-controls-observations',{path,contentType:'application/json'});
  }
});

test('K01: one roving toolbar stop, arrows/Home/End, Tab exit and keyed controls preserve native state',async({page})=>{
  const id=await mounted(page,{case:'V01-forward'}),bold=control(page,id,'strong'),italic=control(page,id,'emphasis');
  await editorFocus(page,id);const before=await checkpoint(page,id,'before keyboard navigation');
  await bold.evaluate(node=>window.uiControlIdentity=node);
  await page.keyboard.press('Shift+Tab');await expect(bold).toBeFocused();await page.keyboard.press('ArrowRight');await expect(italic).toBeFocused();
  await page.keyboard.press('Home');await expect(bold).toBeFocused();await page.keyboard.press('End');await expect(italic).toBeFocused();await page.keyboard.press('ArrowLeft');await expect(bold).toBeFocused();
  expect(await root(page,id).getByRole('toolbar').locator('button[tabindex="0"]').count()).toBe(1);
  await call(page,'refresh',id);await expect.poll(()=>bold.evaluate(node=>node===window.uiControlIdentity)).toBe(true);await expect(bold).toBeFocused();
  await page.keyboard.press('Tab');await expect(page.locator(`#${id}-editor`)).toBeFocused();
  const after=await checkpoint(page,id,'after navigation only');unchanged(after,before);expect(submitted(after)).toHaveLength(0);
});

test('ET01 actual packaged empty toolbar: no painted or tabbable ghost, selection geometry or native change',async({page})=>{
  try {
    const initial=await page.evaluate(async()=>{
      const [{loadSdkV2,sdkBuildId},{mountEditor},{createEditorUi},{kwdjBasicRenderers}]=await Promise.all([
        import('@klenwriter/editor-sdk'),import('@klenwriter/editor-dom'),import('@klenwriter/editor-ui'),import('@klenwriter/editor-kwdj/dom')]);
      const module=await loadSdkV2(),item=window.ui42.cases.find(value=>value.job.id==='V01-forward'),job=item.job;
      const wrapper=document.createElement('section');wrapper.className='ui-fixture';
      const element=document.createElement('div');element.id='empty-toolbar-editor';element.className='ui-fixture-editor';element.setAttribute('aria-label','Empty toolbar document');
      const slots=Object.fromEntries(['toolbar','gutter','entry'].map(key=>[key,document.createElement('div')]));
      wrapper.append(slots.toolbar,element,slots.gutter,slots.entry);document.querySelector('#ui-mounts').append(wrapper);
      const geometryKinds=[],events=[],fixture=window.emptyToolbarFixture={wrapper,element,geometryKinds,events,module,editor:null,ui:null,unsubscribe:null};
      const editor=fixture.editor=mountEditor({element,editor:{input:new TextEncoder().encode(job.input),options:{abi:'editor-sdk/2',build_id:sdkBuildId,profile:job.profile,admission:'validate',access:'editable',registry_json:job.registry_json,profile_options_json:job.profile_options_json},loader:()=>Promise.resolve(module)},renderers:kwdjBasicRenderers});
      // Observation delegates to the actual mounted geometry; no response is replaced.
      const observed=new Proxy(editor,{get(target,key){if(key==='geometry')return {read(request){if(geometryKinds.length>=128)throw Error('Finite empty-toolbar geometry observations');geometryKinds.push(request.kind);return target.geometry.read(request);}};const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;}});
      const ui=fixture.ui=createEditorUi({editor:observed,editorElement:element,slots,locale:'en',profile:()=>({toolbar:[],insertions:[],blockActions:[],moves:()=>[]})});
      if('status'in ui)throw Error('Real empty-profile UI creation refused');
      const toolbar=fixture.toolbar=slots.toolbar.querySelector('[role=toolbar]');
      fixture.paint=()=>({connected:toolbar.isConnected,hidden:toolbar.hidden,tabIndex:toolbar.tabIndex,rects:toolbar.getClientRects().length,width:toolbar.getBoundingClientRect().width,height:toolbar.getBoundingClientRect().height,left:toolbar.style.left,top:toolbar.style.top});
      const loading={phase:editor.lifecycle,paint:fixture.paint()};
      if((await editor.ready).status!=='ready'||(await ui.ready).status!=='ready')throw Error('Actual empty-profile owner not ready');
      const done=async result=>result.status==='queued'?{status:'queued',response:await result.completion}:result;
      const readTree=()=>{const response=editor.read({kind:'state'});if(response.status!=='ok'||response.value.kind!=='state')throw Error('Actual native state unavailable');const state=response.value.state,rows=[],queue=[{node:state.root,path:[]}];for(let index=0;index<queue.length;index++){if(index>=128)throw Error('Finite actual empty-toolbar tree');const next=queue[index],reply=editor.read({kind:'node',stamp:state.stamp,node:next.node});if(reply.status!=='ok'||reply.value.kind!=='node')throw Error('Actual native node unavailable');rows.push({path:next.path,node:reply.value.node});reply.value.node.children.forEach((node,i)=>queue.push({node,path:[...next.path,i]}));}return {state,rows};};
      const tree=readTree(),roles=Object.fromEntries(Object.entries(item.expected.rolesBefore).map(([role,path])=>[role,tree.rows.find(row=>JSON.stringify(row.path)===JSON.stringify(path)).node.id]));
      const resolve=value=>Array.isArray(value)?value.map(resolve):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([key,v])=>[key,['node','parent'].includes(key)?roles[v]??v:resolve(v)])):value;
      const selected=await done(editor.submit({kind:'set_selection',stamp:editor.capture(),selection:resolve(item.expected.selectionBefore)}));if(selected.response?.status!=='ok')throw Error('Actual selection setup refused');
      const bookmark=editor.selection.captureBookmark();if(bookmark.status!=='captured')throw Error('Actual selection capture refused');
      const focused=await done(editor.selection.restoreBookmark(bookmark.bookmark,{policy:'exact',focus:true}));if(focused.response?.status!=='ok')throw Error('Actual selection focus refused');
      const unsubscribe=editor.subscribe(event=>events.push(structuredClone(event)));if(typeof unsubscribe!=='function')throw Error('Actual subscription refused');fixture.unsubscribe=unsubscribe;
      fixture.inspect=async()=>{const tree=readTree(),snapshot=await done(editor.submit({kind:'snapshot',stamp:editor.capture(),max_bytes:2097152}));if(snapshot.response?.status!=='ok'||snapshot.response.value.kind!=='snapshot')throw Error('Actual snapshot refused');const value=snapshot.response.value;const released=await done(editor.submit({kind:'release_snapshot',handle:value.handle}));if(released.response?.status!=='ok')throw Error('Actual snapshot release refused');return {...tree,canonical:value.canonical_json,context:editor.context(),paint:fixture.paint(),geometryKinds:[...geometryKinds],events:structuredClone(events)};};
      ui.refresh();await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      return {scope:'Actual packaged SDK2/WASM/DOM/UI and static toolbar:[]; geometry is observed, never replaced.',loading,before:await fixture.inspect()};
    });
    records.get(page).emptyToolbar={initial};
    const hidden={connected:true,hidden:true,tabIndex:-1,rects:0,width:0,height:0,left:'',top:''};
    expect(initial.loading.phase).toBe('loading');expect(initial.loading.paint).toEqual(hidden);expect(initial.before.paint).toEqual(hidden);
    expect(initial.before.geometryKinds).not.toContain('selection');
    const editor=page.locator('#empty-toolbar-editor');await expect(editor).toBeFocused();
    await page.keyboard.press('Shift+Tab');await expect(page.locator('#ui-before')).toBeFocused();
    await page.keyboard.press('Tab');await expect(editor).toBeFocused();
    await page.keyboard.press('Shift+Tab');await expect(page.locator('#ui-before')).toBeFocused();
    const after=await page.evaluate(async()=>{const f=window.emptyToolbarFixture;const active=document.activeElement;f.toolbar.focus();const emptyCannotFocus=document.activeElement===active;f.ui.refresh();await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));return {emptyCannotFocus,observation:await f.inspect()};});
    records.get(page).emptyToolbar.after=after;
    expect(after.emptyCannotFocus).toBe(true);expect(after.observation.paint).toEqual(hidden);expect(after.observation.geometryKinds).not.toContain('selection');
    for(const key of ['state','rows','canonical','context','events'])expect(after.observation[key],`empty-toolbar presentation preserves actual ${key}`).toEqual(initial.before[key]);
  } finally {
    const cleanup=await page.evaluate(async()=>{const f=window.emptyToolbarFixture;if(!f)return null;try{try{if(f.ui&&typeof f.ui.destroy==='function')await f.ui.destroy().settled;}finally{f.unsubscribe?.();if(f.editor){const receipt=f.editor.destroy();if(receipt.sdk.status==='queued')await receipt.sdk.completion;}}return {ui:f.ui?.resources(),mounted:f.editor?.resources(),native:f.editor?.nativeResources()};}finally{f.wrapper.remove();delete window.emptyToolbarFixture;}});
    if(cleanup){records.get(page).cleanup.push({scope:'Actual standalone empty-toolbar owner',...cleanup});expect(cleanup.ui).toEqual({listeners:0,observers:0,animationFrames:0,subscriptions:0,hostRequests:0,continuations:0,dragGestures:0,pointerCaptures:0});expect(cleanup.mounted.selection).toEqual({bookmarks:0,restoreTickets:0,activePointers:0,animationFrames:0});expect(cleanup.mounted.hostRequests).toEqual({pending:0,focusContinuations:0});expect(cleanup.mounted.clipboard).toEqual({pending:0,continuations:0,retainedTextBytes:0});expect(cleanup.mounted.dom).toEqual({listeners:0,observers:0,continuations:0,retainedInputBytes:0,retainedRecoveryRegions:0});for(const key of ['sessions','listeners','queued_mutations','queued_bytes','pending_tickets','host_requests','task_continuations','original_input_bytes'])expect(cleanup.mounted.sdk[key],key).toBe(0);expect(cleanup.native).toEqual({sessions:0,snapshot_handles:0,snapshot_bytes:'0',protected_cursors:0});}
  }
});

test('ET02 controlled presentation context: populated toolbar returns and empty toolbar stops geometry again',async({page})=>{
  const observation=await page.evaluate(async()=>{
    const {createEditorUi}=await import('@klenwriter/editor-ui');
    const wrapper=document.createElement('section'),element=document.createElement('div'),slots=Object.fromEntries(['toolbar','gutter','entry'].map(key=>[key,document.createElement('div')]));
    wrapper.append(slots.toolbar,element,slots.gutter,slots.entry);document.querySelector('#ui-mounts').append(wrapper);
    // Controlled presentation data only: no native session/command or context-change claim.
    let phase=0,releaseReady;const reads=[],stamp={session:'controlled',generation:'1',revision:'0',selection_epoch:'0',history_epoch:'0'};
    const editor={ready:new Promise(resolve=>{releaseReady=resolve;}),capture:()=>stamp,context:()=>({capability_digest:String(phase)}),
      read:request=>({status:'ok',value:request.kind==='state'?{kind:'state',state:{stamp,root:'controlled-root',selection:null}}:{kind:'catalog',commands:[]}}),query:()=>{throw Error('Unavailable presentation action must not query or execute');},subscribe:()=>()=>{},
      hostRequests:{status:()=>({status:'available'})},geometry:{read:request=>{reads.push(request.kind);return {status:'dom_refused',diagnostic:{code:'dom.selection_missing',phase:'geometry',stamp,node:null,typeId:null,publication:'none'}};}}};
    const action={kind:'command',id:'controlled',label:{ru:'Недоступно',en:'Unavailable'},command:()=>({status:'unavailable',code:'controlled.no_command',message:{ru:'Недоступно',en:'Unavailable'}})};
    const ui=createEditorUi({editor,editorElement:element,slots,locale:'en',profile:()=>({toolbar:phase===1?[action]:[],insertions:[],blockActions:[],moves:()=>[]})});
    if('status'in ui)throw Error('Controlled presentation UI refused');
    const toolbar=slots.toolbar.querySelector('[role=toolbar]'),frames=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const inspect=()=>({hidden:toolbar.hidden,tabIndex:toolbar.tabIndex,rects:toolbar.getClientRects().length,buttons:toolbar.querySelectorAll('button').length,selectionReads:reads.filter(kind=>kind==='selection').length,left:toolbar.style.left,top:toolbar.style.top});
    try {
      const loading=inspect();releaseReady({status:'ready'});if((await ui.ready).status!=='ready')throw Error('Controlled ready refused');await frames();const empty=inspect();
      phase=1;ui.refresh();await frames();const populated={...inspect(),sameToolbar:slots.toolbar.querySelector('[role=toolbar]')===toolbar,rovingStops:toolbar.querySelectorAll('button[tabindex="0"]').length};
      phase=2;ui.refresh();await frames();const emptyAgain={...inspect(),sameToolbar:slots.toolbar.querySelector('[role=toolbar]')===toolbar};
      return {scope:'Controlled presentation-only context transitions; not native/WASM product execution evidence.',loading,empty,populated,emptyAgain};
    } finally {await ui.destroy().settled;wrapper.remove();}
  });
  records.get(page).controlledEmptyToolbar=observation;
  for(const point of [observation.loading,observation.empty,observation.emptyAgain]){expect(point.hidden).toBe(true);expect(point.tabIndex).toBe(-1);expect(point.rects).toBe(0);expect(point.buttons).toBe(0);expect(point.left).toBe('');expect(point.top).toBe('');}
  expect(observation.empty.selectionReads).toBe(0);expect(observation.populated.hidden).toBe(false);expect(observation.populated.rects).toBeGreaterThan(0);expect(observation.populated.buttons).toBe(1);expect(observation.populated.rovingStops).toBe(1);expect(observation.populated.sameToolbar).toBe(true);expect(observation.populated.selectionReads).toBeGreaterThan(0);expect(observation.emptyAgain.sameToolbar).toBe(true);expect(observation.emptyAgain.selectionReads).toBe(observation.populated.selectionReads);
});

const gutterSourcePath='contracts/mounted-e2e/v1/interaction-literals.json',gutterSourceBytes=readFileSync(gutterSourcePath);
const gutterSource=JSON.parse(gutterSourceBytes).routes.find(value=>value.routeId==='drag-pointer-move');
for(const layout of [
  {id:'centered640',width:640,leftEdge:false,beforeEditor:false,floating:true},
  {id:'left-edge260 fallback',width:260,leftEdge:true,beforeEditor:false,floating:false},
  {id:'centered640 earlier gutter slot',width:640,leftEdge:false,beforeEditor:true,floating:true},
])test(`GL01 ${layout.id}: actual gutter placement settles at1200px without resize-driven native queries`,async({page})=>{
  await page.setViewportSize({width:1200,height:848});
  records.get(page).frozen.push({path:gutterSourcePath,bytes:gutterSourceBytes.length,sha256:receiptHash(gutterSourceBytes)});
  try {
    const observation=await page.evaluate(async({layout,source})=>{
      const [{loadSdkV2,sdkBuildId},{mountEditor},{createEditorUi},{kwdjBasicRenderers},{kwdjCommand}]=await Promise.all([
        import('@klenwriter/editor-sdk'),import('@klenwriter/editor-dom'),import('@klenwriter/editor-ui'),import('@klenwriter/editor-kwdj/dom'),import('@klenwriter/editor-kwdj')]);
      const module=await loadSdkV2(),job=window.ui42.cases.find(value=>value.job.id==='V01-forward').job;
      const wrapper=document.createElement('section');wrapper.className='ui-fixture';wrapper.style.maxWidth=`${layout.width}px`;
      if(layout.leftEdge){wrapper.style.marginLeft='0';wrapper.style.marginRight='0';}
      const element=document.createElement('div');element.className='ui-fixture-editor';element.setAttribute('aria-label','Gutter placement document');
      const slots=Object.fromEntries(['toolbar','gutter','entry'].map(key=>[key,document.createElement('div')]));
      wrapper.append(slots.toolbar,...(layout.beforeEditor?[slots.gutter,element]:[element,slots.gutter]),slots.entry);document.querySelector('#ui-mounts').append(wrapper);
      const fixture=window.gutterPlacementFixture={wrapper,module,editor:null,ui:null,unsubscribe:null},counts={read:0,query:0,geometry:0},events=[],results=[],commands=[];
      const editor=fixture.editor=mountEditor({element,editor:{input:new TextEncoder().encode(source.input.utf8),options:{abi:'editor-sdk/2',build_id:sdkBuildId,profile:job.profile,admission:'validate',access:'editable',registry_json:job.registry_json,profile_options_json:job.profile_options_json},loader:()=>Promise.resolve(module)},renderers:kwdjBasicRenderers});
      if((await editor.ready).status!=='ready')throw Error('Actual gutter placement owner not ready');
      const done=async result=>result.status==='queued'?{status:'queued',response:await result.completion}:result;
      const tree=()=>{const response=editor.read({kind:'state'});if(response.status!=='ok'||response.value.kind!=='state')throw Error('Actual gutter state unavailable');const state=response.value.state,rows=[],queue=[{node:state.root,path:[]}];for(let index=0;index<queue.length;index++){if(index>=128)throw Error('Finite actual gutter tree');const next=queue[index],reply=editor.read({kind:'node',stamp:state.stamp,node:next.node});if(reply.status!=='ok'||reply.value.kind!=='node')throw Error('Actual gutter node unavailable');rows.push({path:next.path,node:reply.value.node});reply.value.node.children.forEach((node,i)=>queue.push({node,path:[...next.path,i]}));}return {state,rows};};
      const initial=tree(),roles=Object.fromEntries(Object.entries(source.rolesBefore).map(([role,path])=>[role,initial.rows.find(row=>JSON.stringify(row.path)===JSON.stringify(path)).node.id]));
      const resolve=value=>Array.isArray(value)?value.map(resolve):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([key,v])=>[key,['node','parent'].includes(key)?roles[v]??v:resolve(v)])):value;
      for(const request of [{kind:'set_selection',selection:resolve(source.selectionSetup)},{kind:'set_stored_marks',marks:null}])if((await done(editor.submit({...request,stamp:editor.capture()}))).response?.status!=='ok')throw Error('Actual gutter selection/marks setup refused');
      const bookmark=editor.selection.captureBookmark();if(bookmark.status!=='captured'||(await done(editor.selection.restoreBookmark(bookmark.bookmark,{policy:'exact',focus:true}))).response?.status!=='ok')throw Error('Actual gutter focus setup refused');
      fixture.unsubscribe=editor.subscribe(event=>{if(events.length>=64)throw Error('Finite gutter event observations');events.push(structuredClone(event));});if(typeof fixture.unsubscribe!=='function')throw Error('Actual gutter subscription refused');
      const inspect=async()=>{const data=tree(),snapshot=await done(editor.submit({kind:'snapshot',stamp:editor.capture(),max_bytes:4096}));if(snapshot.response?.status!=='ok'||snapshot.response.value.kind!=='snapshot')throw Error('Actual gutter snapshot refused');const value=snapshot.response.value;if((await done(editor.submit({kind:'release_snapshot',handle:value.handle}))).response?.status!=='ok')throw Error('Actual gutter snapshot release refused');return {...data,canonical:value.canonical_json,context:editor.context(),events:structuredClone(events),html:element.innerHTML};};
      const before=await inspect();
      // Only observe calls originating in UI; every response is delegated unchanged.
      const count=key=>{if(++counts[key]>4096)throw Error('Finite actual gutter UI call observations');};
      const observed=new Proxy(editor,{get(target,key){if(key==='geometry')return {read(request){count('geometry');return target.geometry.read(request);}};if(key==='read'||key==='query')return request=>{count(key);return target[key](request);};const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;}});
      const ui=fixture.ui=createEditorUi({editor:observed,editorElement:element,slots,locale:'en',profile:()=>({toolbar:[],insertions:[],blockActions:[],moves:()=>[],drag:{move(captured,destination){commands.push({captured,destination});return kwdjCommand({kind:'move',node:captured.source.id,parent:destination.parent,before_index:destination.before_index});}}}),onResult:result=>{if(results.length>=16)throw Error('Finite actual gutter UI results');results.push(result);}});
      if('status'in ui||(await ui.ready).status!=='ready')throw Error('Actual gutter UI not ready');
      const gutter=slots.gutter.querySelector('.kw-ui-gutter'),rect=node=>{const r=node.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};};
      const sample=()=>{const sourceGeometry=editor.geometry.read({kind:'block',stamp:editor.capture(),node:roles.B});if(sourceGeometry.status!=='measured'||!sourceGeometry.visible||!sourceGeometry.rects.length)throw Error('Actual source geometry unavailable');return {gutter:rect(gutter),slot:rect(slots.gutter),editor:rect(element),quote:rect(element.querySelector('blockquote')),source:sourceGeometry.rects[0],viewport:sourceGeometry.viewport,floating:gutter.classList.contains('kw-ui-floating'),position:getComputedStyle(gutter).position,maxWidth:getComputedStyle(gutter).maxWidth,counts:{...counts},animationFrames:ui.resources().animationFrames};};
      const first=sample();await document.fonts.ready;
      const frames=[];for(let i=0;i<24;i++){await new Promise(resolve=>requestAnimationFrame(resolve));frames.push(sample());}
      return {scope:'Actual packaged SDK2/WASM/DOM/UI; passive presentation observations, no replacement geometry or command execution.',layout,viewport:{width:innerWidth,height:innerHeight},first,frames,before,after:await inspect(),events,results,commands};
    },{layout,source:gutterSource});
    records.get(page).gutterPlacement=observation;
    expect(observation.viewport).toEqual({width:1200,height:848});
    for(const key of ['state','rows','canonical','context','events','html'])expect(observation.after[key],`placement preserves actual ${key}`).toEqual(observation.before[key]);
    expect(observation.before.canonical).toBe(gutterSource.before.utf8);expect(observation.before.state.history).toEqual({undo_entries:'0',redo_entries:'0',retained_bytes:'0'});
    expect(observation.events).toEqual([]);expect(observation.results).toEqual([]);expect(observation.commands).toEqual([]);
    const stable=observation.frames.slice(8),reference=stable[0];expect(stable).toHaveLength(16);
    for(const frame of [observation.first,...stable]){
      expect(frame.floating).toBe(layout.floating);expect(frame.position).toBe(layout.floating?'fixed':'relative');
      if(layout.floating){const expectedY=Math.max(frame.viewport.y+8,Math.min(frame.source.y,frame.viewport.y+frame.viewport.height-frame.gutter.height-8));expect(Math.abs(frame.gutter.y-expectedY)).toBeLessThanOrEqual(0.5);expect(Math.abs(frame.gutter.x+frame.gutter.width+8-frame.source.x)).toBeLessThanOrEqual(0.5);expect(frame.gutter.x).toBeGreaterThanOrEqual(frame.viewport.x+8);expect(frame.gutter.x+frame.gutter.width).toBeLessThanOrEqual(frame.source.x-7.5);expect(frame.gutter.width).toBeLessThanOrEqual(288);expect(frame.slot.height).toBe(0);}
      else {expect(frame.gutter.x).toBe(frame.slot.x);expect(frame.gutter.width).toBeLessThanOrEqual(layout.width);expect(frame.slot.height).toBeGreaterThan(0);expect(frame.source.x-288-8).toBeLessThan(frame.viewport.x+8);}
    }
    if(layout.floating){expect(reference.source.x).toBeGreaterThanOrEqual(304);expect(reference.source.x).toBeLessThan(400);}
    for(const frame of stable){for(const key of ['gutter','slot','editor','quote','source','counts'])expect(frame[key],`stable actual ${key}`).toEqual(reference[key]);expect(frame.animationFrames).toBe(0);}
  } finally {
    const cleanup=await page.evaluate(async()=>{const f=window.gutterPlacementFixture;if(!f)return null;try{try{if(f.ui&&typeof f.ui.destroy==='function')await f.ui.destroy().settled;}finally{f.unsubscribe?.();if(f.editor){const receipt=f.editor.destroy();if(receipt.sdk.status==='queued')await receipt.sdk.completion;}}return {ui:f.ui?.resources(),mounted:f.editor?.resources(),native:f.editor?.nativeResources()};}finally{f.wrapper.remove();delete window.gutterPlacementFixture;}});
    if(cleanup){records.get(page).cleanup.push({scope:'Actual standalone gutter placement owner',...cleanup});expect(cleanup.ui).toEqual({listeners:0,observers:0,animationFrames:0,subscriptions:0,hostRequests:0,continuations:0,dragGestures:0,pointerCaptures:0});expect(cleanup.mounted.selection).toEqual({bookmarks:0,restoreTickets:0,activePointers:0,animationFrames:0});expect(cleanup.mounted.hostRequests).toEqual({pending:0,focusContinuations:0});expect(cleanup.mounted.clipboard).toEqual({pending:0,continuations:0,retainedTextBytes:0});expect(cleanup.mounted.dom).toEqual({listeners:0,observers:0,continuations:0,retainedInputBytes:0,retainedRecoveryRegions:0});for(const key of ['sessions','listeners','queued_mutations','queued_bytes','pending_tickets','host_requests','task_continuations','original_input_bytes'])expect(cleanup.mounted.sdk[key],key).toBe(0);expect(cleanup.native).toEqual({sessions:0,snapshot_handles:0,snapshot_bytes:'0',protected_cursors:0});}
  }
});

for(const locale of ['ru','en'])test(`L01 ${locale}: localized labels, 32px targets and 200% layout retain visible focus`,async({page})=>{
  await page.setViewportSize({width:640,height:768});const id=await mounted(page,{case:'V01-forward',locale});
  const toolbar=root(page,id).getByRole('toolbar'),bold=control(page,id,'strong');await expect(toolbar).toHaveAccessibleName(locale==='ru'?'Форматирование текста':'Text formatting');
  await expect(bold).toHaveAccessibleName(locale==='ru'?'Полужирный':'Bold');await expect(add(page,id)).toHaveAccessibleName(locale==='ru'?'Добавить блок':'Add block');
  await page.evaluate(()=>document.documentElement.style.zoom='2');await editorFocus(page,id);await page.keyboard.press('Shift+Tab');await expect(bold).toBeFocused();
  const geometry=await root(page,id).evaluate(node=>({buttons:[...node.querySelectorAll('.kw-ui-button')].map(button=>{const style=getComputedStyle(button),r=button.getBoundingClientRect();return {width:parseFloat(style.minWidth),height:parseFloat(style.minHeight),visible:r.width>0&&r.height>0,clipped:button.scrollWidth>button.clientWidth+1};}),
    focus:(()=>{const s=getComputedStyle(document.activeElement);return {style:s.outlineStyle,width:parseFloat(s.outlineWidth)};})(),toolbar:{scroll:node.querySelector('[role=toolbar]').scrollWidth,client:node.querySelector('[role=toolbar]').clientWidth,wrap:getComputedStyle(node.querySelector('[role=toolbar]')).flexWrap}}));
  for(const button of geometry.buttons){expect(button.width).toBeGreaterThanOrEqual(32);expect(button.height).toBeGreaterThanOrEqual(32);expect(button.visible).toBe(true);expect(button.clipped).toBe(false);}
  expect(geometry.focus.style).not.toBe('none');expect(geometry.focus.width).toBeGreaterThanOrEqual(2);expect(geometry.toolbar.wrap).toBe('wrap');expect(geometry.toolbar.scroll).toBeLessThanOrEqual(geometry.toolbar.client+1);
  await call(page,'locale',id,locale==='ru'?'en':'ru');await expect(bold).toHaveAccessibleName(locale==='ru'?'Bold':'Полужирный');expect(submitted(await checkpoint(page,id,'locale and layout are presentation only'))).toHaveLength(0);
});

for(const direction of ['forward','reverse'])for(const method of ['pointer','keyboard'])test(`T01 ${direction} ${method}: mixed Strong exact native document/range, one unit and undo`,async({page})=>{
  const item=literals.get(`V01-${direction}`),id=await mounted(page,{case:item.id}),bold=control(page,id,'strong');await expect(bold).toHaveAttribute('aria-pressed','mixed');
  const before=await checkpoint(page,id,'mixed selection before action');await activate(page,id,'strong',method);await waitSubmissions(page,id,1);await expect(bold).toHaveAttribute('aria-pressed','true');
  const after=await checkpoint(page,id,'Strong actual native completion');nativeChanged(after,before,item);expect(after.state.selection).toEqual(selection(before.roles,item.expected.selection));expect(idsAt(after)).toEqual(idsAt(before));
  expect(after.focusResults.at(-1)).toEqual({status:'restored',failure:null});expect(after.insideEditor).toBe(true);await nativeUndoRedo(page,id,item,before,after);
});

test('T02: collapsed Strong twice changes only native stored marks and preserves zero undo entries',async({page})=>{
  const item=literals.get('V02-collapsed-twice'),id=await mounted(page,{case:item.id});const initial=await checkpoint(page,id,'collapsed baseline');
  for(const [index,step]of item.expected.steps.entries()){
    const before=await checkpoint(page,id,`before collapsed toggle ${index+1}`);await activate(page,id,'strong');await waitSubmissions(page,id,index+1);
    const after=await checkpoint(page,id,`native collapsed toggle ${index+1}`);expect(after.canonical).toBe(item.expected.canonical_json);expect(after.state.selection).toEqual(initial.state.selection);expect(after.state.stored_marks).toEqual(step.stored_marks);
    expect(after.state.stamp.revision).toBe(before.state.stamp.revision);expect(BigInt(after.state.stamp.selection_epoch)-BigInt(before.state.stamp.selection_epoch)).toBe(1n);expect(after.state.history.undo_entries).toBe('0');expect(after.state.history.redo_entries).toBe('0');expect(after.state.dirty).toBe(false);
    expect(documentEvents(after)).toHaveLength(0);expect(stateEvents(after).length-stateEvents(before).length).toBe(1);expect(idsAt(after)).toEqual(idsAt(initial));await expect(control(page,id,'strong')).toHaveAttribute('aria-pressed',index===0?'true':'false');
  }
});

for(const caseId of ['V03-root-gap','V07-text-caret'])test(`A01/A02 ${caseId}: Add Paragraph preserves authored target, literal IDs/caret and one command`,async({page})=>{
  const item=literals.get(caseId),id=await mounted(page,{case:caseId}),before=await checkpoint(page,id,'before Add');await add(page,id).click();const listbox=root(page,id).getByRole('listbox');await expect(listbox).toBeVisible();
  await expect(control(page,id,'paragraph')).toBeFocused();await page.keyboard.press('Enter');await waitSubmissions(page,id,1);await call(page,'bindAfter',id,item.expected.roles);
  const after=await checkpoint(page,id,'paragraph native result');nativeChanged(after,before,item);expect(after.state.selection).toEqual(selection(after.roles,item.expected.selection));
  expect(stateEvents(after).length-stateEvents(before).length).toBe(0);for(const name of item.expected.created)expect(idsAt(before)).not.toContain(after.roles[name]);
  expect(after.focusResults.at(-1)).toEqual({status:'restored',failure:null});await expect(listbox).toBeHidden();await nativeUndoRedo(page,id,item,before,after);
});

test('A03: Add Escape restores exact native range; unavailable insertion stays discoverable without a ticket',async({page})=>{
  // A caption requires KWDJ 1.1. The 1.0 host must keep this real refusal discoverable.
  const id=await mounted(page,{case:'V03-root-gap',tableWithCaption:true});await editorFocus(page,id);const before=await checkpoint(page,id,'before dismissed Add');await add(page,id).click();await page.keyboard.press('Escape');
  const after=await checkpoint(page,id,'dismissed Add');unchanged(after,before);expect(after.insideEditor).toBe(true);expect(submitted(after)).toHaveLength(0);expect(after.uiResources.hostRequests).toBe(0);
  await add(page,id).click();const table=control(page,id,'table');await expect(table).toHaveAttribute('aria-disabled','true');await table.focus();await expect(table).toBeFocused();await page.keyboard.press('Enter');
  const refused=await checkpoint(page,id,'unsupported table entry');expect(refused.canonical).toBe(before.canonical);expect(submitted(refused)).toHaveLength(0);expect(documentEvents(refused)).toHaveLength(0);
});

test('OSR-387 Add inserts a plain table by keyboard in the same 1.0 root gap', async ({ page }) => {
  const id = await mounted(page, { case: 'V03-root-gap' });
  await editorFocus(page, id);
  const before = await checkpoint(page, id, 'before adding a table');
  await add(page, id).click();
  await page.keyboard.press('End');
  const table = control(page, id, 'table');
  await expect(table).toBeFocused();
  await expect(table).toHaveAttribute('aria-disabled', 'false');
  await page.keyboard.press('Enter');
  await waitSubmissions(page, id, 1);
  const after = await checkpoint(page, id, 'plain table added between paragraphs');
  const [left, right] = JSON.parse(before.canonical).content;
  const row = type => ({ type: 'table_row', content: [0, 1].map(() => ({
    type, content: [{ type: 'paragraph', content: [] }],
  })) });
  expect(JSON.parse(after.canonical).content).toEqual([
    left, { type: 'table', content: [row('table_header'), row('table_cell')] }, right,
  ]);
  expect(documentEvents(after)).toHaveLength(1);
  expect(after.state.history.undo_entries).toBe('1');
  expect((await call(page, 'history', id, 'undo')).response.status).toBe('ok');
  expect((await checkpoint(page, id, 'undo Add table')).canonical).toBe(before.canonical);
  expect((await call(page, 'history', id, 'redo')).response.status).toBe('ok');
  expect((await checkpoint(page, id, 'redo Add table')).canonical).toBe(after.canonical);
});

for(const nativeDisabledAdd of ['first','all'])test(`OSR-212 Add focus with ${nativeDisabledAdd} native-disabled insertions`,async({page})=>{
  const id=await mounted(page,{case:'V03-root-gap',nativeDisabledAdd});
  await editorFocus(page,id);
  const before=await checkpoint(page,id,'before opening Add with a native-disabled action');
  await add(page,id).click();
  const listbox=root(page,id).getByRole('listbox');
  const unavailable=control(page,id,'unavailable-insertion');
  await expect(listbox).toBeVisible();
  await expect(unavailable).toBeDisabled();
  await expect(unavailable).toHaveAttribute('aria-disabled','true');
  await expect(unavailable).toHaveAttribute('tabindex','-1');
  if(nativeDisabledAdd==='all')await expect(listbox).toBeFocused();
  else {
    await expect(control(page,id,'paragraph')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(control(page,id,'quote')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(control(page,id,'paragraph')).toBeFocused();
  }
  await page.keyboard.press('Escape');
  await expect(listbox).toBeHidden();
  await expect(page.locator(`#${id}-editor`)).toBeFocused();
  const after=await checkpoint(page,id,'after cancelling Add');
  unchanged(after,before);
  expect(submitted(after)).toHaveLength(0);
  expect(after.uiResources.hostRequests).toBe(0);
});

for(const [caseId,choice,key]of [['V04-up','up','ArrowUp'],['V04-down','down','ArrowDown']])for(const method of ['menu','shortcut'])test(`M01 ${caseId} ${method}: exact pre-removal native destination and stable move control`,async({page})=>{
  const item=literals.get(caseId),id=await mounted(page,{case:caseId}),before=await checkpoint(page,id,'before same-parent move');await move(page,id).evaluate(node=>window.uiMoveIdentity=node);
  if(method==='menu'){await move(page,id).click();await control(page,id,choice).click();}else {await editorFocus(page,id);await page.keyboard.press('Tab');await expect(move(page,id)).toBeFocused();await page.keyboard.press(`Alt+${key}`);}
  await waitSubmissions(page,id,1);await call(page,'bindAfter',id,item.expected.roles);const after=await checkpoint(page,id,'native move result');nativeChanged(after,before,item);expect(after.state.selection).toEqual(before.state.selection);expect(idsAt(after)).toEqual(idsAt(before));
  expect(await move(page,id).evaluate(node=>node===window.uiMoveIdentity)).toBe(true);await expect(move(page,id)).toBeFocused();await expect(root(page,id).getByRole('status')).toContainText(`position ${item.expected.roles.B.at(-1)+1}`);await nativeUndoRedo(page,id,item,before,after);
});

for(const [caseId,choice]of [['N01','nest'],['N02','unnest'],['N03','unnest'],['N08','nest']])test(`M02 ${caseId}: explicit ${choice} queries real native legality and preserves exact structure`,async({page})=>{
  const item=literals.get(caseId),id=await mounted(page,{case:caseId}),before=await checkpoint(page,id,'before nesting menu');
  if(caseId==='N01'||caseId==='N02'){
    const context=root(page,id).locator('.kw-ui-context');await expect(context).toHaveText(`Block 2: Text block — Document${caseId==='N02'?' / Container':''}`);
    const contextId=await context.getAttribute('id');expect(contextId).toBeTruthy();expect((await move(page,id).getAttribute('aria-describedby')).split(' ')).toContain(contextId);
  }
  await move(page,id).click();const target=control(page,id,choice);
  if(caseId==='N01'||caseId==='N02')expect((await root(page,id).getByRole('menu').getAttribute('aria-describedby')).split(' ')).toContain(await root(page,id).locator('.kw-ui-context').getAttribute('id'));
  if(item.expected.command.response_status==='refused'){
    await expect(target).toHaveAttribute('aria-disabled','true');await target.focus();await page.keyboard.press('Enter');const after=await checkpoint(page,id,'native query refused before semantic execution');unchanged(after,before);expect(submitted(after)).toHaveLength(0);await expect(root(page,id).getByRole('status')).toContainText(item.expected.command.diagnostic.code);
  }else{
    await target.click();await waitSubmissions(page,id,1);await call(page,'bindAfter',id,rolePaths(item.roles_after));const after=await checkpoint(page,id,'native nesting result');nativeChanged(after,before,item);expect(after.state.selection).toEqual(selection(after.roles,item.expected.command.selection));expect(idsAt(after)).toEqual(idsAt(before));
    await expect(root(page,id).locator('.kw-ui-context')).toHaveText(`Block 2: Text block — Document${caseId==='N01'?' / Container':''}`);await nativeUndoRedo(page,id,item,before,after);
  }
});

test('M03: local move shortcuts leave editor/global keyboard default untouched',async({page})=>{
  const id=await mounted(page,{case:'V04-up'});await editorFocus(page,id);const before=await checkpoint(page,id,'before editor-local unrelated shortcuts');
  const observations=await page.locator(`#${id}-editor`).evaluate(node=>{const results=[];for(const init of [{key:'ArrowUp',altKey:true},{key:'f',ctrlKey:true},{key:'f',metaKey:true}]){const event=new KeyboardEvent('keydown',{...init,bubbles:true,cancelable:true});node.dispatchEvent(event);results.push({key:init.key,defaultPrevented:event.defaultPrevented});}return results;});
  expect(observations.every(value=>!value.defaultPrevented)).toBe(true);unchanged(await checkpoint(page,id,'no global capture'),before);expect(submitted(await call(page,'inspect',id))).toHaveLength(0);
});

test('H01: real Notes modal is named and traps focus; Escape restores original exact range with no transaction',async({page})=>{
  const id=await mounted(page,{case:'V06-NC011-root-title-owned-metadata'});await editorFocus(page,id);const before=await checkpoint(page,id,'before Notes dialog');await control(page,id,'title').click();
  const dialog=root(page,id).getByRole('dialog');await expect(dialog).toHaveAccessibleName('Block options');await expect(dialog.getByRole('textbox',{name:'Title'})).toBeFocused();
  await page.keyboard.press('Tab');await expect(dialog.getByRole('button',{name:'Apply',exact:true})).toBeFocused();await page.keyboard.press('Tab');await expect(dialog.getByRole('button',{name:'Cancel',exact:true})).toBeFocused();await page.keyboard.press('Tab');await expect(dialog.getByRole('textbox')).toBeFocused();
  await page.keyboard.press('Shift+Tab');await expect(dialog.getByRole('button',{name:'Cancel',exact:true})).toBeFocused();await page.keyboard.press('Tab');await expect(dialog.getByRole('textbox')).toBeFocused();await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();const after=await checkpoint(page,id,'cancelled host dialog');unchanged(after,before);expect(after.insideEditor).toBe(true);expect(after.dialog.closeReasons).toEqual(['cancelled']);expect(after.uiResources.hostRequests).toBe(0);expect(submitted(after)).toHaveLength(0);
});

for(const caseId of ['V06-NC011-root-title-owned-metadata','V06-NC013-identical-title-noop','V06-NC014-title-257-byte-refusal'])test(`P01 ${caseId}: independent Notes factory keeps actual native success/noop/refusal`,async({page})=>{
  const item=literals.get(caseId),id=await mounted(page,{case:caseId}),before=await checkpoint(page,id,'before Notes title action');await control(page,id,'title').click();const dialog=root(page,id).getByRole('dialog');await dialog.getByRole('textbox').fill(item.command.payload.title);await dialog.getByRole('button',{name:'Apply',exact:true}).click();
  await expect(dialog).toBeHidden();const after=await checkpoint(page,id,'Notes actual outcome');
  if(item.expected.kind==='refused'){
    // UI must honour the real native availability refusal before complete;
    // execution Refused is independently measured in the sealed native lane.
    unchanged(after,before);expect(submitted(after)).toHaveLength(0);expect(after.results.at(-1)).toEqual({status:'ui_refused',code:'ui.unavailable',action:'title'});await expect(root(page,id).getByRole('status')).toContainText(item.expected.code);
    // Independent observation setup follows ALL original action/outcome assertions:
    // a hidden Apply can remain the transient activeElement until UA focus fixup.
    expect(item.expected.code).toBe('notes.invalid_attribute');const refusalText=await root(page,id).getByRole('status').textContent();
    await page.locator('#ui-after').focus();await expect(page.locator('#ui-after')).toBeFocused();await rlFrames(page);
    const feedbackBefore=await checkpoint(page,id,'NC014 explicit connected external focus before feedback-refresh baseline');
    unchanged(feedbackBefore,after);expect(feedbackBefore.context).toEqual(after.context);expect(feedbackBefore.results).toEqual(after.results);expect(feedbackBefore.failures).toEqual(after.failures);expect(feedbackBefore.focusResults).toEqual(after.focusResults);expect(feedbackBefore.mode).toBe(after.mode);expect(feedbackBefore.dialog).toEqual(after.dialog);expect(submitted(feedbackBefore)).toHaveLength(0);
    expect(feedbackBefore.activeId).toBe('ui-after');expect(feedbackBefore.activeTag).toBe('BUTTON');expect(feedbackBefore.insideEditor).toBe(false);
    await expect(root(page,id).getByRole('status')).toHaveText(refusalText);await expect(root(page,id).getByRole('status')).toContainText(item.expected.code);
    // Refresh itself must preserve the complete stable inspection, including focus.
    await call(page,'refresh',id);await rlFrames(page);await expect(root(page,id).getByRole('status')).toHaveText(refusalText);
    await expect(root(page,id).getByRole('status')).toContainText(item.expected.code);const refreshed=await checkpoint(page,id,'NC014 refusal feedback survives ordinary refresh');
    unchanged(refreshed,feedbackBefore);expect(refreshed).toEqual(feedbackBefore);await expect(page.locator('#ui-after')).toBeFocused();expect(submitted(refreshed)).toHaveLength(0);
  }else if(item.expected.kind==='changed'){
    nativeChanged(after,before,item,{notes:true});expect(after.state.selection).toEqual(before.state.selection);expect(idsAt(after)).toEqual(idsAt(before));await nativeUndoRedo(page,id,item,before,after);
  }else {unchanged(after,before);expect(submitted(after)).toHaveLength(1);expect(submitted(after)[0].response.value.effect).toBe('unchanged');}
  expect(after.dialog.closeReasons).toHaveLength(1);expect(after.uiResources.hostRequests).toBe(0);
});

for(const transition of ['selection','mode','replace'])test(`H02 ${transition}: stale Notes result never dispatches, steals focus or replays`,async({page})=>{
  const id=await mounted(page,{case:'V06-NC011-root-title-owned-metadata'}),before=await checkpoint(page,id,'before stale dialog');await control(page,id,'title').click();
  if(transition==='selection')await call(page,'select',id,{anchor:{kind:'text',node:'T',offset:0,affinity:'after'},focus:{kind:'text',node:'T',offset:0,affinity:'after'}});
  else if(transition==='mode')await call(page,'mode',id,'readOnly');
  else {const source=JSON.parse(before.canonical);source.root.attrs.title='replacement';await call(page,'replace',id,source);}
  await page.locator('#ui-after').focus();const afterTransition=await checkpoint(page,id,'external transition before late host callback');
  if(transition==='selection'){
    expect(afterTransition.canonical).toBe(before.canonical);
    expect(afterTransition.state.stamp.revision).toBe(before.state.stamp.revision);
    expect(afterTransition.state.stamp.selection_epoch).not.toBe(before.state.stamp.selection_epoch);
    expect(afterTransition.state.selection).not.toEqual(before.state.selection);
  }
  await call(page,'lateAccept',id,0,{title:'late result'});
  const after=await checkpoint(page,id,'late accept ignored');unchanged(after,afterTransition);expect(submitted(after)).toHaveLength(0);await expect(page.locator('#ui-after')).toBeFocused();expect(after.uiResources.hostRequests).toBe(0);expect(after.dialog.closeReasons).toHaveLength(1);
});

for(const mode of ['readOnly','disabled'])test(`R01 ${mode}: mutation controls explain native mode and never consume an action`,async({page})=>{
  const id=await mounted(page,{case:'V01-forward'});await call(page,'mode',id,mode);await expect(control(page,id,'strong')).toHaveAttribute('aria-disabled','true');await expect(add(page,id)).toHaveAttribute('aria-disabled','true');const before=await checkpoint(page,id,'blocked mode baseline');await control(page,id,'strong').click({force:true});await add(page,id).click({force:true});
  const after=await checkpoint(page,id,'blocked controls');unchanged(after,before);expect(submitted(after)).toHaveLength(0);await expect(root(page,id).getByRole('status')).not.toBeEmpty();
  await call(page,'mode',id,'editable');await expect(control(page,id,'strong')).toHaveAttribute('aria-disabled','false');
  await expect(root(page,id).getByRole('status')).toBeEmpty();
  await control(page,id,'strong').click();await waitSubmissions(page,id,1);
});

for(const createUiBeforeReady of [false,true])test(`C01${createUiBeforeReady?'-EARLY':''}: controlled composition lock preserves provisional objects/focus; only a fresh action after terminal may submit`,async({page})=>{
  const id=await mounted(page,{case:'V02-collapsed-twice',createUiBeforeReady});await editorFocus(page,id);const before=await checkpoint(page,id,'before controlled composition');
  await page.locator(`#${id}-editor`).evaluate(node=>{window.uiCompositionChildren=[...node.childNodes];node.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:''}));});
  await expect(control(page,id,'strong')).toHaveAttribute('aria-disabled','true');await control(page,id,'strong').click({force:true});
  expect(await page.locator(`#${id}-editor`).evaluate(node=>node.contains(document.activeElement)&&node.childNodes.length===window.uiCompositionChildren.length&&[...node.childNodes].every((child,index)=>child===window.uiCompositionChildren[index]))).toBe(true);
  await page.locator(`#${id}-editor`).evaluate((node,id)=>{
    // Controlled TO01: queue own UI RAF before the owner terminal RAF in ONE JS turn.
    window.ui42.refresh(id);
    node.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:''}));
  },id);
  await expect(control(page,id,'strong')).toHaveAttribute('aria-disabled','false');const settled=await checkpoint(page,id,'unchanged controlled composition settled');expect(settled.canonical).toBe(before.canonical);expect(settled.state.stamp.revision).toBe(before.state.stamp.revision);expect(submitted(settled)).toHaveLength(0);
  await expect(root(page,id).getByRole('status')).toBeEmpty();
  await control(page,id,'strong').click();await waitSubmissions(page,id,1);expect((await checkpoint(page,id,'fresh gesture after terminal')).state.stored_marks).toEqual([{type_id:'org.klenwriter.kwdj/strong',attributes:{}}]);
});

// Append to tests/ui-controls-browser.spec.js AFTER committing the additive
// pointer contract. Reuses that file's actual SDK/WASM/CSP/resource helpers.
// Controlled lifecycle and pointer-event order; never physical/OS IME evidence.
const pg42 = JSON.parse(readFileSync('contracts/ui/v1.1/pointer-gesture-cases.json'));
const pg42Manifest = JSON.parse(readFileSync('contracts/ui/v1.1/pointer-gesture-manifest.json'));
for (const pin of pg42Manifest.files)
  expect(receiptHash(readFileSync(`contracts/ui/v1.1/${pin.path}`))).toBe(pin.sha256);
expect(receiptHash(readFileSync(pg42.geometry.path))).toBe(pg42.geometry.sha256);
const pg42Commands = async(page,id)=>(await call(page,'nativeTrace',id)).calls
  .map(row=>({request:JSON.parse(row.requestJson),response:JSON.parse(row.responseJson)}))
  .filter(row=>row.request.kind==='command');
async function pg42RejectedThenSettled(page){
  const id=await mounted(page,{geometry:'F',nativeTrace:true});await editorFocus(page,id);
  const before=await checkpoint(page,id,'PG independent F before controlled composition');
  expect(before.canonical).toBe(pg42.geometry.inputCanonical);
  const editor=page.locator(`#${id}-editor`),button=control(page,id,'strong');
  await editor.evaluate(node=>node.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:''})));
  await expect(button).toHaveAttribute('aria-disabled','true');
  const down=await button.evaluate(node=>{const event=new PointerEvent('pointerdown',{bubbles:true,cancelable:true,button:0,buttons:1,pointerId:73,pointerType:'mouse',isPrimary:true,detail:1});node.dispatchEvent(event);return {prevented:event.defaultPrevented,trusted:event.isTrusted};});
  expect(down).toEqual({prevented:true,trusted:false});
  const rejected=await checkpoint(page,id,'PG actual rejected down before terminal');unchanged(rejected,before);expect(submitted(rejected)).toHaveLength(0);
  await editor.evaluate((node,expected)=>{
    const text=node.firstElementChild?.firstElementChild?.firstChild;
    if(!text||text.nodeType!==3||text.data!==expected.textBefore)throw Error('Authored F owned text mismatch');
    node.dispatchEvent(new InputEvent('beforeinput',{bubbles:true,inputType:'insertCompositionText',data:'q',isComposing:true,cancelable:false}));
    text.data=expected.textAfter;node.ownerDocument.getSelection().setBaseAndExtent(text,2,text,2);
    node.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertCompositionText',data:'q',isComposing:true}));
    node.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'q'}));
  },pg42.controlledSettlement);
  await expect.poll(async()=>(await call(page,'inspect',id)).state.stamp.revision).toBe('1');
  await expect(button).toHaveAttribute('aria-disabled','false');
  const settled=await checkpoint(page,id,'PG source-authored q settled by actual native command');
  const expected=pg42.controlledSettlement;expect(settled.canonical).toBe(expected.canonicalAfter);
  expect(settled.state.selection).toEqual(selection(settled.roles,expected.selectionAfter));expect(idsAt(settled)).toEqual(idsAt(before));
  for(const key of ['revision','selection_epoch','history_epoch'])expect(BigInt(settled.state.stamp[key])-BigInt(before.state.stamp[key])).toBe(BigInt(expected.stampDelta[key]));
  expect(documentEvents(settled).length-documentEvents(before).length).toBe(1);expect(stateEvents(settled).length-stateEvents(before).length).toBe(0);
  expect(settled.state.history.undo_entries).toBe('1');expect(settled.state.history.redo_entries).toBe('0');expect(settled.state.stored_marks).toBe(null);expect(submitted(settled)).toHaveLength(0);
  const commands=await pg42Commands(page,id);expect(commands).toHaveLength(1);expect(commands[0].request.command.id).toBe(expected.nativeCommandId);expect(JSON.parse(commands[0].request.command.payload_json)).toEqual(expected.nativePayload);expect(commands[0].response.status).toBe('ok');
  return {id,button,before,settled};
}
async function pg42AssertStrong(page,id,settled){
  await waitSubmissions(page,id,1);const value=await checkpoint(page,id,'PG fresh independent activation');
  expect(value.canonical).toBe(pg42.controlledSettlement.canonicalAfter);expect(idsAt(value)).toEqual(idsAt(settled));
  expect(value.state.stored_marks).toEqual([{type_id:'org.klenwriter.kwdj/strong',attributes:{}}]);
  expect(value.state.stamp.revision).toBe(settled.state.stamp.revision);expect(value.state.stamp.history_epoch).toBe(settled.state.stamp.history_epoch);
  expect(value.state.stamp.selection_epoch).toBe(String(BigInt(settled.state.stamp.selection_epoch)+1n));expect(value.state.history).toEqual(settled.state.history);
  expect((await pg42Commands(page,id)).map(row=>row.request.command.id)).toEqual(['org.klenwriter.kwdj/command/insert-text','org.klenwriter.kwdj/command/toggle-mark']);
}
test('PG01 controlled rejected down cannot replay as an enabled click after actual native settlement',async({page})=>{
  const {id,button,settled}=await pg42RejectedThenSettled(page);
  await button.evaluate(node=>{for(const type of ['pointerup','click'])node.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,button:0,buttons:0,pointerId:73,pointerType:'mouse',isPrimary:true,detail:1}));});
  const after=await checkpoint(page,id,'PG same rejected gesture consumed without action');unchanged(after,settled);expect(submitted(after)).toHaveLength(0);expect(await pg42Commands(page,id)).toHaveLength(1);expect(after.activeId).toBe(settled.activeId);
  // A duplicate positive-detail click has no new admitted down either.
  await button.evaluate(node=>node.dispatchEvent(new PointerEvent('click',{bubbles:true,cancelable:true,button:0,pointerId:73,pointerType:'mouse',isPrimary:true,detail:1})));
  unchanged(await checkpoint(page,id,'PG duplicate click cannot revive consumed rejection'),settled);
  await button.click();await pg42AssertStrong(page,id,settled);
});
for(const method of ['fresh-pointer','Enter','Space','detail0'])test(`PG02-05 controlled ${method} remains a new independent activation after rejected down`,async({page})=>{
  const {id,button,settled}=await pg42RejectedThenSettled(page);
  if(method==='fresh-pointer')await button.click();
  else if(method==='detail0')await button.evaluate(node=>node.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:0})));
  else {await editorFocus(page,id);await page.keyboard.press('Shift+Tab');await expect(button).toBeFocused();await page.keyboard.press(method==='Space'?'Space':'Enter');}
  await pg42AssertStrong(page,id,settled);
});

// Draft additive fragment for tests/ui-controls-browser.spec.js after root freeze.
// Uses its existing helpers/beforeEach/afterEach; do not replace existing cases.
const pg06Path='contracts/ui/v1.1/pointer-capture-continuity-cases.json';
const pg06Bytes=readFileSync(pg06Path),pg06=JSON.parse(pg06Bytes),pg06Case=pg06.cases[0];
const pg06PayloadRows=value=>value.rows.map(({path,node:{stamp,...node}})=>({path,node}));
const pg06MutationRows=async(page,id)=>(await call(page,'nativeTrace',id)).calls
  .map(row=>({request:JSON.parse(row.requestJson),response:JSON.parse(row.responseJson)}))
  .filter(row=>['set_selection','command','history'].includes(row.request.kind));

test('PG06 controlled admitted down cannot recapture after explicit host selection invalidates its original request',async({page})=>{
  records.get(page).frozen.push({path:pg06Path,bytes:pg06Bytes.length,sha256:receiptHash(pg06Bytes)});
  const id=await mounted(page,{geometry:'F',nativeTrace:true});await editorFocus(page,id);
  const button=control(page,id,'strong'),before=await checkpoint(page,id,'PG06 independent frozen F input');
  expect(before.canonical).toBe(pg06.geometry.inputCanonical);expect(before.state.selection).toEqual(selection(before.roles,pg06.geometry.inputSelection));
  expect(before.state.stored_marks).toBe(null);expect(before.state.history.undo_entries).toBe('0');expect(before.state.history.redo_entries).toBe('0');
  expect(before.state.dirty).toBe(false);expect(before.state.saved_revision).toBe('0');expect(before.uiResources.hostRequests).toBe(0);
  await expect(button).toHaveAttribute('aria-disabled','false');
  const down=await button.evaluate(node=>{const event=new PointerEvent('pointerdown',{bubbles:true,cancelable:true,button:0,buttons:1,pointerId:83,pointerType:'mouse',isPrimary:true,detail:1});node.dispatchEvent(event);return {prevented:event.defaultPrevented,trusted:event.isTrusted};});
  expect(down).toEqual({prevented:false,trusted:false});
  const captured=await checkpoint(page,id,'PG06 actual admitted controlled down, genuine request retained');unchanged(captured,before);
  expect(captured.uiResources.hostRequests).toBe(1);expect(captured.resources.hostRequests.pending).toBe(1);
  expect(captured.resources.selection.bookmarks).toBe(1);expect(captured.resources.sdk.host_requests).toBe(1);expect(submitted(captured)).toHaveLength(0);
  const mutationsBefore=await pg06MutationRows(page,id);
  const selected=await call(page,'select',id,pg06Case.hostSelection);expect(selected.response.status).toBe('ok');
  await call(page,'refresh',id);await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const host=await checkpoint(page,id,'PG06 independently asserted host T0 selection and old request release');
  expect(host.canonical).toBe(pg06.geometry.inputCanonical);expect(host.state.selection).toEqual(selection(host.roles,pg06Case.hostSelection));
  expect(idsAt(host)).toEqual(idsAt(before));expect(pg06PayloadRows(host)).toEqual(pg06PayloadRows(before));for(const row of host.rows)expect(row.node.stamp).toEqual(host.state.stamp);
  expect(host.context).toEqual(before.context);expect(host.state.stamp.session).toBe(before.state.stamp.session);expect(host.state.stamp.generation).toBe(before.state.stamp.generation);
  for(const key of ['revision','selection_epoch','history_epoch'])expect(BigInt(host.state.stamp[key])-BigInt(before.state.stamp[key])).toBe(BigInt(pg06Case.hostSelectionExpected.stampDelta[key]));
  expect(host.state.stored_marks).toBe(null);expect(host.state.history).toEqual(before.state.history);expect(host.state.dirty).toBe(false);expect(host.state.saved_revision).toBe('0');
  expect(documentEvents(host)).toEqual(documentEvents(before));expect(stateEvents(host).length-stateEvents(before).length).toBe(1);expect(stateEvents(host).at(-1).change).toEqual(pg06Case.hostSelectionExpected.eventFlags);
  expect(host.uiResources.hostRequests).toBe(0);expect(host.resources.hostRequests.pending).toBe(0);expect(host.resources.selection.bookmarks).toBe(0);expect(host.resources.sdk.host_requests).toBe(0);expect(submitted(host)).toHaveLength(0);
  const hostMutations=await pg06MutationRows(page,id);expect(hostMutations).toHaveLength(mutationsBefore.length+1);expect(hostMutations.slice(0,-1)).toEqual(mutationsBefore);expect(hostMutations.at(-1).request.kind).toBe('set_selection');expect(hostMutations.at(-1).request.selection).toEqual(selection(host.roles,pg06Case.hostSelection));
  expect(await pg42Commands(page,id)).toHaveLength(0);
  await button.evaluate(node=>{for(const type of ['pointerup','click'])node.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,button:0,buttons:0,pointerId:83,pointerType:'mouse',isPrimary:true,detail:1}));});
  const after=await checkpoint(page,id,'PG06 same admitted-but-invalidated gesture consumed without recapture');unchanged(after,host);expect(after.context).toEqual(host.context);expect(after.activeId).toBe(host.activeId);
  expect(submitted(after)).toHaveLength(0);expect(await pg06MutationRows(page,id)).toEqual(hostMutations);expect(await pg42Commands(page,id)).toHaveLength(0);
  expect(after.uiResources.hostRequests).toBe(0);expect(after.resources.hostRequests.pending).toBe(0);expect(after.resources.selection.bookmarks).toBe(0);expect(after.resources.sdk.host_requests).toBe(0);
  // A later new pointerdown/click has independent authority at the host's T0.
  await button.click();await waitSubmissions(page,id,1);const fresh=await checkpoint(page,id,'PG06 later fresh gesture may ordinarily toggle Strong at T0');
  expect(fresh.canonical).toBe(pg06.geometry.inputCanonical);expect(fresh.state.selection).toEqual(selection(fresh.roles,pg06Case.hostSelection));expect(idsAt(fresh)).toEqual(idsAt(host));expect(pg06PayloadRows(fresh)).toEqual(pg06PayloadRows(host));
  for(const key of ['revision','selection_epoch','history_epoch'])expect(BigInt(fresh.state.stamp[key])-BigInt(host.state.stamp[key])).toBe(BigInt(pg06Case.freshGestureExpected.stampDelta[key]));
  expect(fresh.state.stored_marks).toEqual(pg06Case.freshGestureExpected.storedMarks);expect(fresh.state.history).toEqual(host.state.history);expect(fresh.state.dirty).toBe(false);expect(fresh.state.saved_revision).toBe('0');
  expect(documentEvents(fresh)).toEqual(documentEvents(host));expect(stateEvents(fresh).length-stateEvents(host).length).toBe(1);expect(submitted(fresh)).toHaveLength(1);expect(submitted(fresh)[0].response.status).toBe('ok');
  const commands=await pg42Commands(page,id);expect(commands).toHaveLength(1);expect(commands[0].request.command.id).toBe(pg06Case.freshGestureExpected.nativeCommandId);expect(JSON.parse(commands[0].request.command.payload_json)).toEqual(pg06Case.freshGestureExpected.nativePayload);expect(commands[0].response.status).toBe('ok');
});

// Additive source draft for tests/ui-controls-browser.spec.js; retain all old cases.
const rlPath='contracts/ui/v1.1/reason-layout-cases.json',rlBytes=readFileSync(rlPath),rl=JSON.parse(rlBytes);
async function rlFrames(page){await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));}
async function rlRaw(page,id){const value=await page.evaluate(id=>{
  const wrapper=document.getElementById(id),editor=document.getElementById(`${id}-editor`),toolbar=wrapper.querySelector('[role=toolbar]'),add=wrapper.querySelector('[data-editor-ui-control=add]');
  window.rlObjects??=new WeakMap();window.rlSerial??=0;const token=node=>{if(!node)return null;if(!window.rlObjects.has(node))window.rlObjects.set(node,++window.rlSerial);return window.rlObjects.get(node);};
  const rect=node=>{const r=node.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height};};
  const walker=document.createTreeWalker(editor,NodeFilter.SHOW_ALL),objects=[];for(let n=walker.currentNode;n;n=walker.nextNode()){if(objects.length>=128)throw Error('Finite frozen F objects');objects.push(token(n));}
  const ancestors=[];for(let n=editor;n;n=n.parentElement){if(ancestors.length>=64)throw Error('Finite fixture scroll ancestry');ancestors.push({object:token(n),x:n.scrollLeft,y:n.scrollTop});}
  const s=document.getSelection();return {toolbarAllocatedHeight:toolbar.offsetHeight,toolbarAllocatedWidth:toolbar.offsetWidth,toolbarSlotHeight:toolbar.parentElement.getBoundingClientRect().height,
    editorRect:rect(editor),addRect:rect(add),editorHtml:editor.outerHTML,objects,active:token(document.activeElement),selection:s?{rangeCount:s.rangeCount,anchor:token(s.anchorNode),anchorOffset:s.anchorOffset,focus:token(s.focusNode),focusOffset:s.focusOffset}:null,
    scroll:{window:[scrollX,scrollY],ancestors},buttons:[...toolbar.querySelectorAll('button')].map(n=>({object:token(n),parent:token(n.parentNode),key:n.dataset.editorUiAction,label:n.textContent})),addObject:token(add),status:wrapper.querySelector('[role=status]').textContent};
},id);const record=records.get(page);(record.reasonLayout??=[]).push({id,label:record.checkpoints.at(-1)?.label??null,value});return value;}
function rlNear(after,before){expect(Math.abs(after-before)).toBeLessThanOrEqual(rl.toleranceCssPx);}
function rlFlow(after,before){for(const key of ['toolbarAllocatedHeight','toolbarAllocatedWidth','toolbarSlotHeight'])rlNear(after[key],before[key]);for(const role of ['editorRect','addRect'])for(const key of ['x','y','width','height'])rlNear(after[role][key],before[role][key]);}
function rlBrowser(after,before,{focus=true}={}){for(const key of ['editorHtml','objects','selection','scroll','buttons','addObject'])expect(after[key],key).toEqual(before[key]);if(focus)expect(after.active).toBe(before.active);}
async function rlReason(page,button,expected){
  const ids=(await button.getAttribute('aria-describedby')).split(/\s+/),reason=page.locator(`[id="${ids[0]}"]`);expect(await reason.textContent()).toBe(expected);await expect(reason).toBeVisible();
  const paint=await reason.evaluate(node=>{const s=getComputedStyle(node),r=document.createRange();r.selectNodeContents(node);return {visibility:s.visibility,opacity:s.opacity,pointerEvents:s.pointerEvents,position:s.position,viewport:{width:innerWidth,height:innerHeight},scrollWidth:node.scrollWidth,clientWidth:node.clientWidth,scrollHeight:node.scrollHeight,clientHeight:node.clientHeight,fragments:[...r.getClientRects()].map(r=>({x:r.x,y:r.y,width:r.width,height:r.height}))};});
  expect(paint.visibility).toBe('visible');expect(Number(paint.opacity)).toBeGreaterThan(0);expect(paint.pointerEvents).toBe('none');expect(paint.scrollWidth).toBeLessThanOrEqual(paint.clientWidth+1);expect(paint.scrollHeight).toBeLessThanOrEqual(paint.clientHeight+1);expect(paint.fragments.length).toBeGreaterThan(0);
  for(const r of paint.fragments){expect(r.x).toBeGreaterThanOrEqual(-rl.toleranceCssPx);expect(r.y).toBeGreaterThanOrEqual(-rl.toleranceCssPx);expect(r.x+r.width).toBeLessThanOrEqual(paint.viewport.width+rl.toleranceCssPx);expect(r.y+r.height).toBeLessThanOrEqual(paint.viewport.height+rl.toleranceCssPx);}(records.get(page).reasonPaint??=[]).push({expected,paint});return {reason,paint};
}
for(const variant of rl.variants)test(`RL01 ${variant.locale} ${variant.layoutScale*100}%: availability reasons preserve flow and fixed Add gesture while remaining visible`,async({page})=>{
  records.get(page).frozen.push({path:rlPath,bytes:rlBytes.length,sha256:receiptHash(rlBytes)});await page.setViewportSize(variant.viewport);
  const id=await mounted(page,{geometry:'F',locale:variant.locale,nativeTrace:true});await editorFocus(page,id);if(variant.layoutScale===2)await page.evaluate(()=>{document.documentElement.style.zoom='2';});await call(page,'refresh',id);await rlFrames(page);
  const editor=page.locator(`#${id}-editor`),plus=add(page,id),before=await checkpoint(page,id,'RL01 independent F after explicit viewport/layout-scale setup'),a=await rlRaw(page,id);
  expect(before.canonical).toBe(rl.fixture.canonical);expect(before.state.selection).toEqual(selection(before.roles,rl.fixture.selection));expect(before.state.stored_marks).toBe(null);expect(before.state.history.undo_entries).toBe('0');expect(before.state.history.redo_entries).toBe('0');
  await editor.evaluate(node=>node.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:''})));await expect(plus).toHaveAttribute('aria-disabled','true');await rlFrames(page);
  const locked=await checkpoint(page,id,'RL01 unchanged native protected window; reasons may not allocate flow'),b=await rlRaw(page,id);unchanged(locked,before);expect(locked.context).toEqual(before.context);rlBrowser(b,a);rlFlow(b,a);expect(submitted(locked)).toHaveLength(0);
  const point={x:b.addRect.x+b.addRect.width/2,y:b.addRect.y+b.addRect.height/2};await page.mouse.move(point.x,point.y);await rlReason(page,plus,rl.composingReason[variant.locale]);await rlFrames(page);
  const hover=await checkpoint(page,id,'RL01 visible hovered reason is presentation only'),c=await rlRaw(page,id);unchanged(hover,before);rlBrowser(c,b);rlFlow(c,a);
  await page.evaluate(id=>{const add=document.querySelector(`#${id} [data-editor-ui-control=add]`);window.rlAdd=add;window.rlEvents=[];for(const name of ['pointerdown','pointerup','click'])document.addEventListener(name,event=>{if(window.rlEvents.length>=8)throw Error('Finite RL pointer trace');window.rlEvents.push({event:name,sameAdd:event.target===window.rlAdd,prevented:event.defaultPrevented,trusted:event.isTrusted});},{once:true});},id);
  await page.mouse.down();const down=await checkpoint(page,id,'RL01 rejected Add down retains protected native/browser input'),d=await rlRaw(page,id);unchanged(down,before);rlBrowser(d,c);rlFlow(d,a);
  await editor.evaluate(node=>node.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:''})));await expect(plus).toHaveAttribute('aria-disabled','false');await rlFrames(page);
  const settled=await checkpoint(page,id,'RL01 empty terminal: no native InsertText or other semantic work'),e=await rlRaw(page,id);unchanged(settled,before);expect(settled.context).toEqual(before.context);rlBrowser(e,d);rlFlow(e,a);
  expect(e.status).toBe('');
  expect(await page.evaluate(point=>document.elementFromPoint(point.x,point.y)===window.rlAdd,point)).toBe(true);await page.mouse.up();await rlFrames(page);
  const up=await checkpoint(page,id,'RL01 same browser-protocol coordinate remains exact Add; no replay'),f=await rlRaw(page,id);unchanged(up,before);rlBrowser(f,e);rlFlow(f,a);expect(submitted(up)).toHaveLength(0);expect(await pg42Commands(page,id)).toHaveLength(0);expect(await root(page,id).getByRole('listbox').count()).toBe(0);
  expect(f.status).toBe('');
  expect(await page.evaluate(()=>window.rlEvents.map(e=>({event:e.event,sameAdd:e.sameAdd})))).toEqual([{event:'pointerdown',sameAdd:true},{event:'pointerup',sameAdd:true},{event:'click',sameAdd:true}]);
  // Explicit noncomposing readonly/focus setup: focus priority, full description,
  // and a real floating gutter retain their own scroll bounds. No native edit.
  const modeUpdate=await call(page,'mode',id,'readOnly');expect(modeUpdate).toEqual({status:'updated',mode:'readOnly'});await rlFrames(page);
  const modeBase=await checkpoint(page,id,'RL01 explicit readonly setup at the SAME variant scale');unchanged(modeBase,before);
  const bold=control(page,id,'strong'),italic=control(page,id,'emphasis');await bold.focus();await italic.hover();await rlReason(page,bold,rl.modeReason[variant.locale]);
  const otherId=(await italic.getAttribute('aria-describedby')).split(/\s+/)[0];await expect(page.locator(`[id="${otherId}"]`)).not.toBeVisible();
  // Separate ordinary geometry setup for the fixed-gutter scrollport branch.
  // The full focused reason above was already verified at the variant's200%.
  if(variant.layoutScale===2)await page.evaluate(()=>{document.documentElement.style.zoom='1';});await page.setViewportSize({width:1800,height:1400});await call(page,'refresh',id);await rlFrames(page);
  const gutter=root(page,id).locator('.kw-ui-gutter');expect(await gutter.evaluate(n=>getComputedStyle(n).position)).toBe('fixed');expect(await gutter.evaluate(n=>getComputedStyle(n).overflowY)).toBe('auto');await move(page,id).focus();
  const focused=await rlReason(page,move(page,id),rl.modeReason[variant.locale]);expect(focused.paint.position).toBe('fixed');unchanged(await checkpoint(page,id,'RL01 visible full focus reason without native mutation'),modeBase);
});

// Additive PP01 source draft for tests/ui-controls-browser.spec.js. Reuse
// its actual mounted/cleanup/CSP and existing rlRaw/rlBrowser/rlFrames helpers.
const ppPath='contracts/ui/v1.1/pressed-placement-cases.json',ppBytes=readFileSync(ppPath),pp=JSON.parse(ppBytes);
async function ppRaw(page,id){
  const browser=await rlRaw(page,id),placement=await page.evaluate(({id,literal})=>{
    const wrapper=document.getElementById(id),editor=document.getElementById(`${id}-editor`),toolbar=wrapper.querySelector('[role=toolbar]'),title=toolbar.querySelector('[data-editor-ui-action=title]');
    let text=editor;for(const index of literal.path)text=text.childNodes[index];if(text?.nodeType!==Node.TEXT_NODE||text.data!==literal.text)throw Error('Independent NotesD0 Text endpoint mismatch');
    const range=document.createRange();range.setStart(text,literal.offset);range.collapse(true);const rect=r=>({x:r.x,y:r.y,width:r.width,height:r.height});
    return {toolbarRect:rect(toolbar.getBoundingClientRect()),titleRect:rect(title.getBoundingClientRect()),active:title.matches(':active'),left:toolbar.style.left,top:toolbar.style.top,caret:[...range.getClientRects()].map(rect),viewport:{width:innerWidth,height:innerHeight}};
  },{id,literal:pp.fixture.literalDomPoint});const result={browser,...placement};(records.get(page).pressedPlacement??=[]).push(result);return result;
}
function ppRect(after,before){for(const key of ['x','y','width','height'])expect(Math.abs(after[key]-before[key]),`pressed control ${key}`).toBeLessThanOrEqual(pp.bounds.toleranceCssPx);}
function ppFloating(value){
  const b=value.toolbarRect,t=pp.bounds.toleranceCssPx,v=value.viewport;expect(value.caret.some(c=>c.height>0)).toBe(true);const c=value.caret.find(c=>c.height>0);
  expect(b.x).toBeGreaterThanOrEqual(pp.bounds.viewportInsetCssPx-t);expect(b.y).toBeGreaterThanOrEqual(pp.bounds.viewportInsetCssPx-t);expect(b.x+b.width).toBeLessThanOrEqual(v.width-pp.bounds.viewportInsetCssPx+t);expect(b.y+b.height).toBeLessThanOrEqual(v.height-pp.bounds.viewportInsetCssPx+t);
  const gaps=[c.y-(b.y+b.height),b.y-(c.y+c.height)];expect(gaps.some(g=>g>=pp.bounds.normalToolbarGapMinCssPx-t&&g<=pp.bounds.normalToolbarGapMaxCssPx+t)).toBe(true);expect(b.x).toBeLessThanOrEqual(c.x+24+t);expect(b.x+b.width).toBeGreaterThanOrEqual(c.x-24-t);
}
async function ppNoMutation(page,id,before,traceStart){
  const now=await checkpoint(page,id,'PP01 exact unchanged Notes native state and no host action');unchanged(now,before);expect(now.context).toEqual(before.context);expect(idsAt(now)).toEqual(idsAt(before));expect(submitted(now)).toHaveLength(0);expect(now.dialog.hidden).toBe(true);expect(now.dialog.openCount).toBe(0);expect(now.dialog.closeReasons).toEqual([]);expect(now.uiResources.hostRequests).toBe(0);expect(now.resources.hostRequests.pending).toBe(0);
  const trace=await call(page,'nativeTrace',id);expect(trace.overflow).toBe(false);expect(trace.calls.slice(traceStart).map(c=>JSON.parse(c.requestJson)).filter(c=>['command','set_selection','history'].includes(c.kind))).toEqual([]);return now;
}
test('PP01 controlled NotesD0 held Title keeps its exact fallback point through empty terminal, then resumes geometry without replay',async({page})=>{
  records.get(page).frozen.push({path:ppPath,bytes:ppBytes.length,sha256:receiptHash(ppBytes)});await page.setViewportSize(pp.fixture.viewport);
  const id=await mounted(page,{case:pp.fixture.id,locale:pp.fixture.locale,nativeTrace:true});await editorFocus(page,id);await root(page,id).evaluate((node,className)=>node.classList.add(className),pp.fixture.externalSetupClassBeforeBaseline);await call(page,'refresh',id);await rlFrames(page);
  const editor=page.locator(`#${id}-editor`),title=control(page,id,'title'),before=await checkpoint(page,id,'PP01 independent real NotesD0 baseline');expect(before.canonical).toBe(pp.fixture.canonical);expect(before.state.selection).toEqual(selection(before.roles,pp.fixture.selection));expect(before.context.profile.profile_id).toBe('org.example.notes');
  const baseline=await ppRaw(page,id);ppFloating(baseline);expect(baseline.active).toBe(false);const traceStart=(await call(page,'nativeTrace',id)).calls.length;
  await editor.evaluate(node=>node.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:''})));await expect(title).toHaveAttribute('aria-disabled','true');await rlFrames(page);
  const fallback=await ppRaw(page,id);expect(fallback.left).toBe('');expect(fallback.top).toBe('');expect(Math.max(Math.abs(fallback.titleRect.x-baseline.titleRect.x),Math.abs(fallback.titleRect.y-baseline.titleRect.y))).toBeGreaterThan(pp.bounds.toleranceCssPx);rlBrowser(fallback.browser,baseline.browser);await ppNoMutation(page,id,before,traceStart);
  const point={x:fallback.titleRect.x+fallback.titleRect.width/2,y:fallback.titleRect.y+fallback.titleRect.height/2};
  await title.evaluate(node=>{window.ppTitle=node;window.ppEvents=[];for(const name of ['pointerdown','pointerup','click'])document.addEventListener(name,event=>{if(window.ppEvents.length>=8)throw Error('Finite PP pointer observation');window.ppEvents.push({event:name,sameTitle:event.target===window.ppTitle,prevented:event.defaultPrevented,trusted:event.isTrusted});},{once:true});});
  await page.mouse.move(point.x,point.y);await page.mouse.down();const down=await ppRaw(page,id);expect(down.active).toBe(true);ppRect(down.titleRect,fallback.titleRect);rlBrowser(down.browser,fallback.browser);await ppNoMutation(page,id,before,traceStart);
  await editor.evaluate(node=>node.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:''})));await expect(title).toHaveAttribute('aria-disabled','false');await rlFrames(page);
  const held=await ppRaw(page,id);expect(held.active).toBe(true);await ppNoMutation(page,id,before,traceStart);rlBrowser(held.browser,down.browser);ppRect(held.titleRect,down.titleRect);expect(await page.evaluate(point=>document.elementFromPoint(point.x,point.y)===window.ppTitle,point)).toBe(true);
  await page.mouse.up();await rlFrames(page);const released=await ppRaw(page,id);expect(released.active).toBe(false);await ppNoMutation(page,id,before,traceStart);rlBrowser(released.browser,baseline.browser);ppFloating(released);ppRect(released.toolbarRect,baseline.toolbarRect);ppRect(released.titleRect,baseline.titleRect);
  const events=await page.evaluate(()=>window.ppEvents);(records.get(page).pressedPointerEvents??=[]).push(events);expect(events.map(e=>({event:e.event,sameTitle:e.sameTitle}))).toEqual([{event:'pointerdown',sameTitle:true},{event:'pointerup',sameTitle:true},{event:'click',sameTitle:true}]);expect(events[0].prevented).toBe(true);
});

test.describe('OSR-212 existing table toolbar', () => {
  const json = path => JSON.parse(readFileSync(new URL(path,import.meta.url),'utf8'));
  const corpus = ['positive','mixed'].flatMap(name=>json(`../contracts/kwdj/v1/fixtures/${name}.json`).fixtures).flatMap(doc=>doc.cases);
  const rows = json('./fixtures/osr-205-table-rows.json').cases;
  const columns = json('./fixtures/osr-206-table-columns.json').cases;
  const alignFixture = json('./fixtures/osr-285-table-cell-align.json');
  const source = name => corpus.find(item=>item.name===name).kwdj;
  const ids = ['insert-row-above','insert-row-below','delete-row','insert-column-left','insert-column-right','delete-column','set-table-cell-align'];
  const names = ['Add row above','Add row below','Delete current row','Add column left','Add column right','Delete current column','Center cell content'];
  const action = (page,id,index) => control(page,id,ids[index]);
  const mount = async (page,document,cell) => {
    const point={kind:'text',node:'TARGET',offset:0,affinity:'after'};
    const id=await mounted(page,{source:document,sourceRoles:{ROOT:[],TABLE:[0],ROW:cell.slice(0,2),CELL:cell,TARGET:[...cell,0,0]},
      selection:{anchor:point,focus:point},nativeTrace:true});
    await editorFocus(page,id);
    return id;
  };
  const commands = async (page,id) => {
    const traffic=await call(page,'nativeTrace',id);
    expect(traffic.overflow).toBe(false);
    return traffic.calls.map(call=>JSON.parse(call.requestJson)).filter(request=>request.kind==='command');
  };
  const expectCommand = (request,actionId,payload,stamp) => {
    expect(request.stamp).toEqual(stamp);
    expect(request.command.id).toBe('org.klenwriter.kwdj/command/'+actionId);
    expect(JSON.parse(request.command.payload_json)).toEqual(payload);
  };

  for (const [index,fixture,cell] of [
    [0,rows.find(row=>row.id==='above_first_body_row'),[0,1,0]],
    [1,rows.find(row=>row.id==='below_completed_rowspan'),[0,2,0]],
    [2,rows.find(row=>row.id==='delete_row_that_owns_a_colspan'),[0,0,0]],
    [3,columns.find(row=>row.id==='left_keeps_header_roles'),[0,0,0]],
    [4,columns.find(row=>row.id==='right_of_effective_grid'),[0,1,1]],
    [5,columns.find(row=>row.id==='delete_second_unit_column'),[0,1,1]],
  ]) test(names[index]+' executes exactly the retained '+fixture.id+' fixture',async({page})=>{
    const original=source(fixture.source);
    const id=await mount(page,original,cell);
    const before=await checkpoint(page,id,'stamped table target');
    if(index===1) {
      // B2 is its row's first authored cell but owns effective column 1.
      await expect(action(page,id,4)).toBeEnabled();
      await root(page,id).getByText('A',{exact:true}).hover({timeout:3000});
    }
    const button=action(page,id,index);
    await expect(button).toBeVisible({timeout:3000});
    await expect(button).toHaveAccessibleName(names[index]);
    await expect(button).toBeEnabled();
    await button.click();
    await waitSubmissions(page,id,1);
    const after=await checkpoint(page,id,'exact native action result');
    expect((await commands(page,id))).toHaveLength(1);
    expectCommand((await commands(page,id))[0],ids[index],{
      kind:fixture.command,...(index<3?{row:before.roles.ROW}:{table:before.roles.TABLE,column:fixture.column}),
    },before.state.stamp);
    const expected={...original,content:[{...original.content[0],content:fixture.expected_rows}]};
    expect(after.canonical).toBe(canonicalizeRaw(JSON.stringify(expected)));
    expect(after.state.stamp.revision).toBe('1');
    expect(after.state.history.undo_entries).toBe('1');
    expect(documentEvents(after)).toHaveLength(1);
  });

  test('one alignment control cycles center, right and left through the exact native target',async({page})=>{
    const fixture=alignFixture.cases.find(item=>item.id==='ordinary-center');
    const id=await mount(page,JSON.parse(alignFixture.source),fixture.cellPath);
    const toolbar=root(page,id).getByRole('toolbar');
    for(const [index,name] of names.entries()) await expect(action(page,id,index)).toHaveAccessibleName(name);
    await expect(toolbar.locator('button')).toHaveCount(9);
    await expect(toolbar.getByRole('button',{name:/merge|split|move.*cell/i})).toHaveCount(0);
    expect((await new AxeBuilder({page}).include('#'+id).analyze()).violations).toEqual([]);

    for(const [offset,align,name] of [[0,'center','Center cell content'],[1,'right','Align cell content right'],[2,'left','Align cell content left']]){
      const before=await checkpoint(page,id,'before table alignment '+align);
      const button=action(page,id,6);
      await expect(button).toHaveAccessibleName(name);
      await expect(button).toBeEnabled();
      if(offset===1){await button.focus();await page.keyboard.press('Enter');}
      else await button.click();
      await waitSubmissions(page,id,offset+1);
      const after=await checkpoint(page,id,'after table alignment '+align);
      const expected=JSON.parse(fixture.expected);
      expected.content[0].content[1].content[1].attrs.align=align;
      expect(after.canonical).toBe(canonicalizeRaw(JSON.stringify(expected)));
      expect(after.state.selection).toEqual(before.state.selection);
      expect(after.state.stamp.revision).toBe(String(offset+1));
      expect(after.state.history.undo_entries).toBe(String(offset+1));
      expect(documentEvents(after)).toHaveLength(offset+1);
      const calls=await commands(page,id);
      expect(calls).toHaveLength(offset+1);
      expectCommand(calls[offset],ids[6],{kind:'set_table_cell_align',align},before.state.stamp);
    }
    await call(page,'locale',id,'ru');
    await expect(action(page,id,0)).toHaveAccessibleName('Добавить строку выше');
    await expect(action(page,id,6)).toHaveAccessibleName('Выровнять ячейку по центру');
  });

  test('native span refusal uses real disabled state and roving skips the disabled controls',async({page})=>{
    const id=await mount(page,source('valid_effective_grid'),[0,1,0]);
    const before=await checkpoint(page,id,'DOC-012 bottom-left owning slot');
    const disabled=action(page,id,4),left=action(page,id,3);
    await expect(disabled).toBeDisabled();
    await expect(disabled).toHaveAttribute('disabled','');
    await expect(disabled).toHaveAttribute('aria-disabled','true');
    await expect(disabled).toHaveAttribute('tabindex','-1');
    const reason=await disabled.getAttribute('aria-describedby');
    await expect(root(page,id).locator('#'+reason)).toContainText('kwdj.table_not_rectangular');
    const box=await disabled.boundingBox();
    await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
    await left.focus();
    await page.keyboard.press('ArrowRight');
    await expect(action(page,id,6)).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(left).toBeFocused();
    expect(await commands(page,id)).toEqual([]);
    unchanged(await checkpoint(page,id,'disabled click and roving preserved native state'),before);
    expect((await new AxeBuilder({page}).include('#'+id).analyze()).violations).toEqual([]);
    const gap={kind:'child',parent:'ROOT',index:1,affinity:'after'};
    expect((await call(page,'select',id,{anchor:gap,focus:gap},{focus:true})).response.status).toBe('ok');
    await expect(disabled).toHaveCount(0);
    await expect(root(page,id).getByRole('toolbar').locator('button')).toHaveCount(2);
  });
});

test.describe('OSR-207 table exits to existing block chrome', () => {
  const retained = JSON.parse(readFileSync(new URL('../contracts/kwdj/v1/fixtures/positive.json',import.meta.url),'utf8'))
    .fixtures.find(row=>row.id==='DOC-011').cases.find(row=>row.name==='table_spans_alignment').kwdj;
  const sourceRoles={ROOT:[],AB:[0,0,0,0,0],B1:[0,1,1,0,0],B2:[0,2,0,0,0]};
  const collapsed = point => ({anchor:point,focus:point});
  const textPosition = (node,offset) => ({kind:'text',node,offset,affinity:'after'});

  for (const { edge, node, offset, keys, index } of [
    {edge:'first',node:'AB',offset:0,keys:['Shift+Tab'],index:0},
    {edge:'last',node:'B1',offset:2,keys:['Tab','Tab'],index:1},
  ]) test(`${edge} Tab focuses Add and preserves the adjacent insertion bookmark`, async ({page}) => {
    const id=await mounted(page,{source:retained,sourceRoles,selection:collapsed(textPosition(node,offset))});
    await editorFocus(page,id);
    const before=await checkpoint(page,id,'original table');
    for (const key of keys) await page.keyboard.press(key);
    await expect(add(page,id)).toBeFocused();
    const gap=await checkpoint(page,id,'table exit to Add');
    expect(gap.state.selection).toEqual(collapsed({kind:'child',parent:before.roles.ROOT,index,affinity:'after'}));
    expect(gap.canonical).toBe(before.canonical);
    expect(gap.state.stamp.revision).toBe(before.state.stamp.revision);
    expect(gap.state.history).toEqual(before.state.history);
    expect(gap.state.dirty).toBe(before.state.dirty);
    expect(documentEvents(gap)).toEqual([]);
    await expect(root(page,id).getByRole('status')).toHaveText('');
    await page.keyboard.press('Enter');
    await expect(control(page,id,'paragraph')).toBeFocused();
    await page.keyboard.press('Enter');
    await waitSubmissions(page,id,1);
    const inserted=await checkpoint(page,id,'Add used the adjoining table bookmark');
    const content=[...retained.content];
    content.splice(index,0,{type:'paragraph',content:[]});
    expect(JSON.parse(inserted.canonical)).toEqual({...retained,content});
    expect(documentEvents(inserted)).toHaveLength(1);
  });

  test('last-row ArrowDown focuses the adjacent atom action', async ({page}) => {
    const source={...retained,content:[...retained.content,{type:'scene_break'}]};
    const id=await mounted(page,{source,sourceRoles:{...sourceRoles,ATOM:[1]},selection:collapsed(textPosition('B2',2))});
    await editorFocus(page,id);
    const before=await checkpoint(page,id,'table and next scene break');
    await page.keyboard.press('ArrowDown');
    await expect(move(page,id)).toBeFocused({timeout:3000});
    const after=await checkpoint(page,id,'table exit to atom action');
    expect(after.state.selection).toEqual(collapsed({kind:'edge',node:before.roles.ATOM,side:'before'}));
    expect(after.canonical).toBe(before.canonical);
    expect(after.state.stamp.revision).toBe(before.state.stamp.revision);
    expect(documentEvents(after)).toEqual([]);
    await expect(root(page,id).getByRole('status')).toHaveText('');
  });
});

const tableRefusalFixture = JSON.parse(readFileSync(new URL('./fixtures/osr-213-table-refusals.json', import.meta.url)));
const tableCases = JSON.parse(readFileSync(new URL('../contracts/kwdj/v1/fixtures/positive.json', import.meta.url)))
  .fixtures.flatMap(f => f.cases);
const tableRefusalSource = tableCases.find(row => row.name === tableRefusalFixture.source).kwdj;

test.describe('OSR-213 mounted table cell refusal', () => {
  test.skip(({browserName}) => browserName === 'firefox', 'OSR-213 requires Chromium and WebKit');
  const caret = {kind:'text',node:'Body',offset:1,affinity:'after'};
  const setup = {source:tableRefusalSource, sourceRoles:tableRefusalFixture.roles, selection:{anchor:caret,focus:caret}};
  test('default mount omits unavailable cell operations', async ({page}) => {
    const id = await mounted(page, setup);
    await expect(control(page,id,'table-request')).toHaveCount(0);
    await expect(root(page,id).locator('[data-editor-ui-action="merge-cells"],[data-editor-ui-action="split-cell"],[data-editor-ui-action="move-cell"]')).toHaveCount(0);
  });
  for(const scenario of ['rectangle','hovered cell','hovered cell in another table'])test(`DOC-010 block Move refuses a ${scenario}`,async({page})=>{
    const source=structuredClone(tableCases.find(row=>row.name==='rectangular_table').kwdj);
    const double=scenario==='hovered cell in another table';
    if(double)source.content.push(structuredClone(source.content[0]));
    const sourceRoles={First:[0,1,0],Second:[0,1,1],Text:[0,1,0,0,0],...(double?{OtherFirst:[1,1,0]}:{})};
    const textPoint={kind:'text',node:'Text',offset:0,affinity:'after'};
    const selection=scenario==='hovered cell'?{anchor:textPoint,focus:textPoint}
      :{anchor:{kind:'edge',node:'First',side:'before'},focus:{kind:'edge',node:'Second',side:'after'}};
    const id=await mounted(page,{source,sourceRoles,selection,nativeTrace:true});
    await editorFocus(page,id);
    const before=await checkpoint(page,id,'DOC-010 before its block menu');
    const cells=page.locator(`#${id}-editor td`);
    if(scenario!=='rectangle'){
      const box=await cells.nth(double?2:0).boundingBox();
      const target=before.roles[double?'OtherFirst':'First'];
      let picked=null;
      for(const [x,y] of [[.5,.95],[.5,.85],[.95,.5],[.05,.8],[.5,.75],[.5,.4]]){
        const point={x:box.x+box.width*x,y:box.y+box.height*y};
        await page.mouse.move(point.x,point.y);
        const hit=await call(page,'geometryRead',id,{kind:'block_at_point',...point});
        if(hit.target?.node===target){picked=hit.target.node;break;}
      }
      expect(picked).toBe(target);
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    }
    await move(page,id).click();
    const option=control(page,id,scenario==='rectangle'?'up':'down');
    await expect(option).toHaveAttribute('aria-disabled','true');
    await option.focus();
    await expect(option).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(root(page,id).getByRole('status')).toHaveText('Moving table cells is unavailable.');
    expect(await cells.allTextContents()).toEqual(double?['1','2','1','2']:['1','2']);
    const after=await checkpoint(page,id,'blocked move preserves the selected table');
    unchanged(after,before);
    expect(submitted(after)).toHaveLength(0);
  });
  for (const locale of ['en','ru']) for (const operation of tableRefusalFixture.operations) {
    test(`${operation.name} ${locale} announces refused query without moving table focus`, async ({page}) => {
      const id = await mounted(page, {...setup,locale,nativeTrace:true,tableRefusal:operation});
      const host = page.locator(`#${id}-editor`);
      const controlButton = control(page,id,'table-request');
      await editorFocus(page,id);
      await expect(controlButton).toHaveAttribute('aria-disabled','true');
      const before = await checkpoint(page,id,'original table state');
      const actualCaret = () => host.evaluate(element => {
        const selection = element.ownerDocument.getSelection();
        return {
          focused:element.ownerDocument.activeElement === element,
          cell:selection.anchorNode?.parentElement?.closest('td')?.textContent ?? null,
          anchor:selection.anchorOffset,focus:selection.focusOffset,collapsed:selection.isCollapsed,
        };
      });
      const initialCaret = {focused:true,cell:'B1',anchor:1,focus:1,collapsed:true};
      expect(await actualCaret()).toEqual(initialCaret);
      await controlButton.evaluate(button => {
        button.closest('.ui-fixture').addEventListener('pointerdown', event => {
          button.tableAttempt = {trusted:event.isTrusted, prevented:event.defaultPrevented};
        }, {once:true});
      });
      await controlButton.click({force:true});
      expect(await controlButton.evaluate(button => button.tableAttempt)).toEqual({trusted:true,prevented:true});
      const reason = `${tableRefusalFixture.status[locale]} (${tableRefusalFixture.diagnostic})`;
      const status = root(page,id).getByRole('status');
      await expect(status).toHaveText(reason, {timeout:2000});
      await expect(status).toHaveAttribute('aria-live','polite');
      await expect(host).toBeFocused();
      expect(await actualCaret()).toEqual(initialCaret);
      const after = await checkpoint(page,id,'refusal leaves native and DOM state exact');
      unchanged(after,before);
      expect(submitted(after)).toHaveLength(0);
      const {calls,overflow} = await call(page,'nativeTrace',id);
      expect(overflow).toBe(false);
      const requests = calls.map(entry => [JSON.parse(entry.requestJson), JSON.parse(entry.responseJson)])
        .filter(([request]) => request.command?.id === `org.klenwriter.kwdj/command/${operation.name}`);
      expect(requests.length).toBeGreaterThan(0);
      for (const [request,response] of requests) {
        expect(request.kind).toBe('query_command');
        expect(response).toMatchObject({status:'ok',value:{available:false,effect:null,
          diagnostic:{code:tableRefusalFixture.diagnostic,path:'/command',may_have_committed:false}}});
      }
      await expect(host.locator('th[colspan="2"]')).toHaveText('AB');
      await expect(host.locator('td[rowspan="2"]')).toHaveText('A');
    });
  }
});
