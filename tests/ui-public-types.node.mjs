// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createKwdjUiProfile, kwdjMoves, kwdjSlashCandidates, kwdjSlashCandidatesV2 } from '@klenwriter/editor-kwdj';
import { actionIcons } from '../packages/ui/dist/action-icons.js';

test('OSR-393 snapshot only bounded local fragments and same-origin sprite data', () => {
  const doc = { URL: 'https://books.example:8080/chapter/1', baseURI: 'https://assets.example/' };
  const input = Object.assign(Object.create(null), {
    strong: '/static/icons/lucide.svg#bold', 'set-table-cell-align': '/static/icons/editor-table.svg#align-text',
    move: '#arrow', 'org.klenwriter.kwdj/slash/verse': '#ink', add: null,
  });
  let called = false;
  Object.defineProperty(input, 'drag', { enumerable: true, get() { called = true; } });
  const invalid = [
    'https://outside.example/x.svg#y', '//outside.example/x.svg#y', '/a/../b.svg#y', '/%2e%2e/b.svg#y',
    '/a.svg?x#y', '/a.svg#y\n', '/a\\b.svg#x', 'data:image/svg+xml,x#y', '<svg>', '#', '#' + 'x'.repeat(512),
    { href: '#ink' }, () => { called = true; },
  ];
  invalid.forEach((ref, i) => { input['invalid' + i] = ref; });
  const result = actionIcons(input, doc);
  input.move = null;
  assert.equal(called, false);
  assert.deepEqual([...result], [
    ['strong', 'https://books.example:8080/static/icons/lucide.svg#bold'],
    ['set-table-cell-align', 'https://books.example:8080/static/icons/editor-table.svg#align-text'],
    ['move', '#arrow'], ['org.klenwriter.kwdj/slash/verse', '#ink'],
  ]);
  assert.equal(actionIcons(Object.create(input), doc).size, 0);
  assert.equal(actionIcons(Object.fromEntries(Array.from({ length: 257 }, (_, i) => [i, '#x'])), doc).size, 0);
  assert.equal(actionIcons(new Proxy({}, { ownKeys() { throw Error('refused'); } }), doc).size, 0);
});

test('OSR-362 paragraph layout is explicit and keeps the default toolbar within its bound',()=>{
  const ids=['align-default','align-left','align-center','align-right','align-justify','first-line-indent'];
  const stamp={session:'s',generation:'1',revision:'0',selection_epoch:'1',history_epoch:'0'};
  const editor={selection:{tableCell:()=>({table:'t',row:'r',column:0,stamp})}};
  const tableIds=['insert-row-above','insert-row-below','delete-row','insert-column-left','insert-column-right','delete-column','set-table-cell-align'];
  const context={state:{stamp},catalog:tableIds.map(name=>'org.klenwriter.kwdj/command/'+name)};
  const profile=createKwdjUiProfile(editor);
  const standard=profile.toolbar;
  assert.equal(standard.length,24);
  assert(!standard.some(action=>ids.includes(action.id)));
  const inCell=profile=>[...profile.toolbar,...profile.contextualToolbar(context)].map(row=>row.id);
  assert.equal(inCell(profile).length,31);
  const withIndent=createKwdjUiProfile(editor,{toolbar:[...inCell(profile),'first-line-indent']});
  assert.equal(new Set(inCell(withIndent)).size,32);
  assert.deepEqual(inCell(withIndent).slice(-7),tableIds);
  const optIn=createKwdjUiProfile({},{toolbar:[...ids].reverse()}).toolbar;
  assert.deepEqual(optIn.map(row=>row.id),ids);
  const id='org.klenwriter.kwdj/command/transform-block';
  for (const row of optIn) {
    assert.equal(row.kind,'toggle');
    assert.equal(row.command({catalog:[]}).status,'unavailable');
    const command=row.command({catalog:[id]});
    assert.equal(command.id,id);
    assert.deepEqual(JSON.parse(command.payload_json),row.id==='first-line-indent'
      ? {kind:'toggle_first_line_indent'} : {kind:'set_paragraph_align',align:row.id==='align-default'?null:row.id.slice(6)});
  }
});

test('OSR-357 paired Add and slash metadata, current ranges and explicit opt-outs',()=>{
  const profile=createKwdjUiProfile({});
  const context={catalog:['insert-block','accept-slash'].map(name=>'org.klenwriter.kwdj/command/'+name)};
  const point=offset=>({kind:'text',node:'current',offset,affinity:'after'});
  const query={range:{anchor:point(3),focus:point(5)},literal:'/h'};
  const copy=JSON.parse(readFileSync('contracts/slash/v1/strings.json','utf8')).choices;
  assert.equal(profile.drag,undefined);
  assert.deepEqual(profile.slash.choices.map(c=>c.id),kwdjSlashCandidatesV2.map(c=>c.id));
  assert.deepEqual(kwdjSlashCandidatesV2.slice(0,copy.length),kwdjSlashCandidates);
  copy.push(
    {id:'table',label:{ru:'Таблица',en:'Table'},keywords:{ru:['ячейки'],en:['cells']}},
    {id:'verse',label:{ru:'Стих',en:'Verse'},keywords:{ru:['поэзия','строфа'],en:['poetry','stanza']}},
    {id:'author-note',label:{ru:'Примечание автора',en:'Author note'},keywords:{ru:['заметка','выноска'],en:['callout','note']}},
    {id:'warning',label:{ru:'Предупреждение',en:'Warning'},keywords:{ru:['внимание'],en:['alert']}},
    {id:'content-warning',label:{ru:'О содержании',en:'Content warning'},keywords:{ru:['предупреждение'],en:['sensitive']}},
  );
  assert.deepEqual(profile.insertions.map(c=>c.id),copy.map(c=>c.id));
  for(const {id,label,keywords} of copy) {
    const add=profile.insertions.find(c=>c.id===id);
    const key='org.klenwriter.kwdj/slash/'+id;
    const slash=profile.slash.choices.find(c=>c.id===key);
    const {target}=kwdjSlashCandidatesV2.find(c=>c.id===key);
    assert.deepEqual(add.label,label);
    assert.deepEqual(slash.label,label);
    assert.deepEqual(slash.keywords,keywords);
    assert.deepEqual(add.command(context),slash.command(context,null));
    assert.deepEqual(JSON.parse(add.command(context).payload_json),{kind:'insert_block',target});
    assert.deepEqual(JSON.parse(slash.command(context,query).payload_json),{kind:'accept_slash',target,...query});
    assert.equal(slash.command({catalog:[]},query).status,'unavailable');
  }
  const empty = createKwdjUiProfile({},{toolbar:[],insertions:[],moves:[]});
  assert.equal(createKwdjUiProfile({},{moves:[],drag:true}).drag,undefined);
  assert.equal(createKwdjUiProfile({},{moves:['up','down'],drag:true}).drag,undefined);
  assert.equal(empty.slash,undefined);
  assert.deepEqual(empty.contextualToolbar({}),[]);
  assert.deepEqual(empty.toolbar,[]);
  const plain = createKwdjUiProfile({},{insertions:['paragraph'],slash:false,drag:true});
  assert.equal(plain.slash,undefined);
  assert.deepEqual(plain.insertions.map(c=>c.id),['paragraph']);
  const destination={parent:'root',before_index:2};
  for(const type of ['table_header','table_cell']) {
    const typeId='org.klenwriter.kwdj/'+type;
    assert.equal(plain.drag.move({source:{typeId}},destination).code,'kwdj.table_cell_operation_unsupported');
  }
  assert.deepEqual(JSON.parse(plain.drag.move({source:{typeId:'org.klenwriter.kwdj/paragraph',id:'p'}},
    destination).payload_json),{kind:'move',node:'p',...destination});
});

test('OSR-357 move candidates use the capture stamp, respect native refusal and never guess a stale destination',()=>{
  const stamp={session:'s',generation:'2',revision:'5',selection_epoch:'8',history_epoch:'13'};
  const node={id:'p',parent:'r',type_id:'org.klenwriter.kwdj/paragraph',primitive:'text_block'};
  const root={id:'r',parent:null,children:['a','p','z']};
  const block={node,ancestors:[root]};
  const captured={block,state:{stamp},catalog:['org.klenwriter.kwdj/command/move']};
  const calls=[];
  const editor={
    read(req){assert.deepEqual(req,{kind:'node',node:'a',stamp});return {status:'dom_refused',diagnostic:{code:'dom.stale_selection'}};},
    query(req){
      assert.equal(req.stamp,stamp);
      const payload=JSON.parse(req.command.payload_json);
      calls.push(payload);
      return {status:'ok',value:payload.before_index===0?{kind:'availability',available:true,effect:'changed'}:
        {kind:'availability',available:false,diagnostic:{code:'kwdj.resource_limit_exceeded'}}};
    },
  };
  const [up,down,nest,unnest]=kwdjMoves(editor,captured);
  assert.deepEqual(calls,[0,3].map(before_index=>({kind:'move',node:'p',parent:'r',before_index})));
  assert.deepEqual(JSON.parse(up.command.payload_json),calls[0]);
  assert.equal(down.command.code,'kwdj.resource_limit_exceeded');
  assert.match(down.command.message.en,/depth/);
  assert.equal(nest.command.code,'dom.stale_selection');
  assert.match(nest.command.message.en,/changed/);
  const busy=()=>({status:'dom_refused',diagnostic:{code:'dom.busy'}});
  const refused=kwdjMoves({read:busy,query:busy},captured,['up','nest']);
  for(const choice of refused) {
    assert.equal(choice.command.code,'dom.busy');
    assert.match(choice.command.message.en,/busy/);
    assert.match(choice.command.message.ru,/dom\.busy/);
  }
  assert.equal(unnest.command.code,'kwdj.move_root');
  assert.deepEqual(kwdjMoves({},captured,[]),[]);
});

test('actual additive DOM/UI declarations satisfy the pre-candidate public contract',()=>{
  const directory=mkdtempSync(join(tmpdir(),'editor-ui-types-'));
  try{
    writeFileSync(join(directory,'package.json'),'{"type":"module"}\n');
    const source=`
import type * as ActualUi from ${JSON.stringify(resolve('packages/ui/dist/index.js'))};
import { createKwdjUiProfile, kwdjMoves, type KwdjUiProfileOptions } from ${JSON.stringify(resolve('packages/kwdj/dist/index.js'))};
import type * as ExpectedUi from ${JSON.stringify(resolve('contracts/ui/v1/ui-api.js'))};
import type * as ActualDom from ${JSON.stringify(resolve('packages/dom/dist/index.js'))};
import type * as ExpectedDom from ${JSON.stringify(resolve('contracts/ui/v1/mounted-api-additions.js'))};
type Assert<T extends true> = T;
type Compatible<A,B> = A extends B ? true : false;
type AuthorTools = Pick<Parameters<typeof ActualUi.createEditorUi>[0], 'focusMode' | 'typewriter' | 'find' | 'outline'>;
const toggles: AuthorTools = {focusMode:true,typewriter:true,find:true,outline:true};
const icons: ActualUi.UiActionIcons = {strong:'/static/icons/lucide.svg#bold', add:'#plus', up:null};
const decorated: Pick<Parameters<typeof ActualUi.createEditorUi>[0], 'icons'> = {icons};
type AddPolicy = Pick<Parameters<typeof ActualUi.createEditorUi>[0], 'addFallback'>;
const append: AddPolicy = {addFallback:'document-end'};
const placement: ActualUi.UiPanelPlacement = {toolbar:'flow'};
const layout: Pick<Parameters<typeof ActualUi.createEditorUi>[0], 'placement'> = {placement};
// @ts-expect-error An arbitrary CSS position is not a panel policy.
const sticky: ActualUi.UiPanelPlacement = {gutter:'sticky'};
// @ts-expect-error Add and its menu do not use toolbar placement.
const extra: ActualUi.UiPanelPlacement = {entry:'flow'};
// @ts-expect-error No implicit activation by a generic boolean flag.
const ambiguous: AddPolicy = {addFallback:true};
// @ts-expect-error Icon values are references, never HTML.
const markup: ActualUi.UiActionIcons = {strong:'<svg></svg>'};
// @ts-expect-error No live node or callback receives control ownership.
const callback: ActualUi.UiActionIcons = {add:() => document.createElement('button')};
const shell: ActualUi.UiFindOptions = {
  viewport: () => ({ top: 56, bottom: window.innerHeight }), preservePositionOnOpen: true, closeOnInput: true,
};
const chapter: AuthorTools = {find:shell};
// @ts-expect-error A viewport must provide numeric edges.
const badViewport: AuthorTools = {find:{viewport:()=>({top:'56px'})}};
// @ts-expect-error Host options are explicit.
const typo: AuthorTools = {find:{closeOnInpt:true}};
const presets: AuthorTools = {focusMode:{enabled:false}, typewriter:{enabled:true}};
type UI = Assert<Compatible<ActualUi.EditorUi,ExpectedUi.EditorUi>>;
// Independent declarations intentionally have distinct nominal unique-symbol
// brands. Check descriptors/signatures without equating authority identities.
type HostAction = Assert<Compatible<Omit<ActualUi.UiHostAction,'__uiHostAction'>,Omit<ExpectedUi.UiHostAction,'__uiHostAction'>>>;
type BlockMenu = Parameters<typeof ActualUi.defineUiHostAction<'remove'>>[0]['open'];
const legacy: BlockMenu = ({context, signal, accept, cancel}) => () => cancel();
const menu: BlockMenu = (connection: ActualUi.UiHostConnection<'remove'>) => {
  const bounds = connection.trigger?.bounds();
  if (bounds) {
    const position = bounds.bottom + bounds.left;
    // @ts-expect-error Each rectangle is a read-only snapshot.
    bounds.top = 1;
  }
  // @ts-expect-error The trigger is not an editor element.
  connection.trigger?.focus();
  // @ts-expect-error Host result values keep the action's declared type.
  connection.accept('unknown');
  return () => {};
};
type HostDescriptor = Assert<Compatible<Omit<ActualDom.MountedHostRequest,'__mountedHostRequest'>,Omit<ExpectedDom.MountedHostRequest,'__mountedHostRequest'>>>;
type HostKeys = Assert<Compatible<keyof ActualDom.MountedHostRequests,keyof ExpectedDom.MountedHostRequests>>;
type CompleteResult = Assert<Compatible<ReturnType<ActualDom.MountedHostRequests['complete']>,ReturnType<ExpectedDom.MountedHostRequests['complete']>>>;
type CompleteCommand = Assert<Compatible<Parameters<ActualDom.MountedHostRequests['complete']>[1],Parameters<ExpectedDom.MountedHostRequests['complete']>[1]>>;
type CaptureOptions = Assert<Compatible<Parameters<ActualDom.MountedHostRequests['capture']>,Parameters<ExpectedDom.MountedHostRequests['capture']>>>;
type Geometry = Assert<Compatible<ActualDom.MountedGeometry,ExpectedDom.MountedGeometry>>;
declare const ui:ActualUi.EditorUi;
declare const editor:ActualDom.MountedEditor;
const full:ActualUi.UiProfile = createKwdjUiProfile(editor);
const layoutProfile:ActualUi.UiProfile = createKwdjUiProfile(editor,{toolbar:['align-default','align-left','align-center','align-right','align-justify','first-line-indent']});
const compact:KwdjUiProfileOptions = {
  toolbar:['strong','heading6','insert-row-above'], insertions:['paragraph'], moves:['nest','unnest'], drag:true,
};
const provider:Parameters<typeof ActualUi.createEditorUi>[0]['profile'] = () => createKwdjUiProfile(editor,compact);
const own:ActualUi.UiProfile = {...full,moves:ctx => kwdjMoves(editor,ctx)};
// @ts-expect-error No guessed fallback for a misspelled toolbar ID.
createKwdjUiProfile(editor,{toolbar:['heding2']});
// @ts-expect-error The slash catalog does not own media pickers.
createKwdjUiProfile(editor,{insertions:['image']});
// @ts-expect-error Galleries also require the host.
createKwdjUiProfile(editor,{insertions:['gallery']});
createKwdjUiProfile(editor,{insertions:['table','verse','author-note','warning','content-warning']});
// @ts-expect-error Block creation is separate from transformation.
createKwdjUiProfile(editor,{toolbar:['verse']});
// @ts-expect-error Only the four Move directions are allowed.
createKwdjUiProfile(editor,{moves:['indent']});
editor.geometry.read({kind:'selection',stamp:editor.capture()!});
editor.hostRequests.capture();
// @ts-expect-error A copied descriptor cannot fabricate mounted authority.
editor.hostRequests.release({stamp:editor.capture()!,context:editor.context()!});
ui.setLocale('ru');ui.refresh();
// @ts-expect-error Locale is closed.
ui.setLocale('xx');
// @ts-expect-error UI does not expose a raw native session.
ui.session.call('{}');
// @ts-expect-error Arbitrary HTML is not a command API.
ui.insertHtml('<p>fake</p>');
// @ts-expect-error Geometry returns data, never a DOM action capability.
editor.geometry.read({kind:'block',node:'n',stamp:editor.capture()!}).element.focus();
`;
    const program=join(directory,'consumer.ts');writeFileSync(program,source);
    for(const flags of [[],['--exactOptionalPropertyTypes']]) {
      const result=spawnSync(process.execPath,['node_modules/typescript/bin/tsc','--ignoreConfig','--noEmit','--strict',...flags,'--target','ES2022','--module','NodeNext','--moduleResolution','NodeNext',program],{encoding:'utf8'});
      assert.equal(result.status,0,result.stdout+result.stderr);
    }
  }finally{rmSync(directory,{recursive:true,force:true});}
});
