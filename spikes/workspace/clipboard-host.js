// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Controlled source/platform actions; actual packaged mounted SDK2 and sealed WASM.
import {createEditor,createCommand,loadSdkV2,sdkBuildId} from '@klenwriter/editor-sdk';
import {mountEditor} from '@klenwriter/editor-dom';
import {createKwdjRenderers,kwdjBasicRenderers} from '@klenwriter/editor-kwdj/dom';
import {kwdjClipboardCodec,decodeClipboard} from '@klenwriter/editor-kwdj/clipboard';

const [module,packet,...corpus]=await Promise.all([loadSdkV2(),fetch('/extensions-packet.json').then(r=>r.json()),
  ...['positive','negative'].map(name=>fetch(`/clipboard-contract/${name}.json`).then(r=>{if(!r.ok)throw Error('Missing clipboard corpus');return r.json();}))]);
const records=new Map(), encoder=new TextEncoder();let serial=0;
const policy=Object.freeze({allow_origin_relative:true,allowed_schemes:Object.freeze(['http','https'])});
const clone=v=>v===undefined?undefined:JSON.parse(JSON.stringify(v));
const check=(yes,message)=>{if(!yes)throw Error(message);};
const record=id=>{const value=records.get(id);check(value,'Unknown clipboard mount');return value;};
const settle=async value=>value?.status==='queued'?{status:'queued',response:await value.completion}:value;
const p=text=>({type:'paragraph',content:text===''?[]:[{type:'text',text}]});
const doc=(content,mode='prose')=>({schema:'klenwriter.document',schema_version:1,profile:mode,content});
const binding={profile_id:'org.klenwriter.kwdj',profile_version:'1.0.0',codec_id:'org.klenwriter.kwdj/json',wire_version:1};
const label='CONTROLLED DataTransfer-like string source / trusted host writer; no OS clipboard delivery or installed-input claim';
const observedPlatformWrites=new WeakSet();
function activation(){try{const a=navigator.userActivation;return a?{isActive:a.isActive,hasBeenActive:a.hasBeenActive}:null;}catch{return null;}}
function platformError(error){const read=(key,limit)=>{try{const value=error?.[key];return typeof value==='string'?{value:value.slice(0,limit),truncated:value.length>limit}:null;}catch{return null;}};return{type:typeof error,name:read('name',128),message:read('message',1024)};}
function observePlatformWrite(r){
  const observation=r.platformWrites={format:'osr47-platform-write-observation/1',timeOrigin:performance.timeOrigin,installation:'unavailable',calls:[],overflow:false,restore:null};
  try{
    const clipboard=navigator.clipboard,original=clipboard?.write;
    observation.capabilities={secureContext:isSecureContext,clipboardWrite:typeof original,clipboardItem:typeof ClipboardItem,blob:typeof Blob};
    if(typeof original!=='function')return;
    if(observedPlatformWrites.has(original)){observation.installation='overlapping_observer';return;}
    const descriptor=Object.getOwnPropertyDescriptor(clipboard,'write'),then=Promise.prototype.then;
    function observedWrite(...args){
      let entry=null;
      try{if(observation.calls.length<16){entry={sequence:observation.calls.length+1,receiverIsCapturedClipboard:this===clipboard,argumentCount:args.length,itemCount:Array.isArray(args[0])?args[0].length:null,userActivation:activation(),startedAt:performance.now(),outcome:'pending'};observation.calls.push(entry);}else observation.overflow=true;}catch{observation.overflow=true;}
      const finish=(outcome,error)=>{if(entry)try{entry.outcome=outcome;entry.finishedAt=performance.now();if(error!==undefined)entry.error=platformError(error);}catch{observation.overflow=true;}};
      let result;
      try{result=Reflect.apply(original,this,args);}
      catch(error){finish('synchronous_throw',error);throw error;}
      if(entry)try{
        Reflect.apply(then,result,[()=>finish('fulfilled'),error=>finish('rejected',error)]);
      }catch(error){entry.observationError=platformError(error);}
      return result; // The default writer receives the exact original result, never an observer Promise.
    }
    Object.defineProperty(clipboard,'write',{value:observedWrite,writable:true,configurable:true,enumerable:descriptor?.enumerable??false});
    observedPlatformWrites.add(observedWrite);observation.installation='installed';
    r.observers.push(()=>{try{if(Object.getOwnPropertyDescriptor(clipboard,'write')?.value!==observedWrite){observation.restore='foreign_descriptor';return;}if(descriptor)Object.defineProperty(clipboard,'write',descriptor);else if(!Reflect.deleteProperty(clipboard,'write'))throw Error('Original inherited method restoration failed');observation.restore='restored';}catch(error){observation.restore='failed';observation.restoreError=platformError(error);}});
  }catch(error){observation.installation='failed';observation.installationError=platformError(error);}
}
function options(){return{abi:'editor-sdk/2',build_id:sdkBuildId,profile:packet.kwdjProfile,admission:'validate',access:'editable',registry_json:packet.kwdjRegistryJson,profile_options_json:JSON.stringify({identities:{media:[],references:[]},limits:null})};}
function state(r){const response=r.editor.read({kind:'state'});check(response.status==='ok'&&response.value.kind==='state','Native state refused');return response.value.state;}
function rows(r){const current=state(r),result=[];let count=0;
  const visit=(id,path)=>{check(++count<=8192,'Fixture native read bound');const read=r.editor.read({kind:'node',stamp:current.stamp,node:id});check(read.status==='ok'&&read.value.kind==='node','Native node read refused');result.push({path,node:clone(read.value.node)});read.value.node.children.forEach((child,index)=>visit(child,[...path,index]));};
  visit(current.root,[]);return{state:clone(current),rows:result};}
function role(r,path){const found=rows(r).rows.find(row=>JSON.stringify(row.path)===JSON.stringify(path));check(found,'Literal native role path missing');return found.node.id;}
function point(r,position){if(position.kind==='text')return{kind:'text',node:role(r,position.path),offset:position.offset,affinity:position.affinity??'after'};return{kind:'child',parent:role(r,position.path),index:position.index,affinity:position.affinity??'after'};}
function at(r,path){let node=r.element;for(const index of path){check(Number.isSafeInteger(index)&&index>=0,'Invalid literal DOM path');node=node.childNodes[index];check(node,'Missing literal DOM path');}return node;}
function path(r,node){const value=[];while(node&&node!==r.element&&value.length<128){const parent=node.parentNode;if(!parent)return null;value.unshift([...parent.childNodes].indexOf(node));node=parent;}return node===r.element?value:null;}
function raw(r) {
  const selection = getSelection();
  // The page can also contain another editor or a selected saved original.
  // Only observe one directed range wholly owned by this editor.
  if (!r.element || selection?.rangeCount !== 1
      || !r.element.contains(selection.anchorNode) || !r.element.contains(selection.focusNode)
      || !r.element.contains(selection.getRangeAt(0).commonAncestorContainer)) return null;
  const end = (node, offset) => ({ path: path(r, node), offset, nodeType: node.nodeType,
    text: node.nodeType === Node.TEXT_NODE ? node.data : null });
  return { inside: true, anchor: end(selection.anchorNode, selection.anchorOffset),
    focus: end(selection.focusNode, selection.focusOffset), rangeText: selection.toString() };
}
function source(r,payload){let data=Object.freeze({...payload});const types=Object.keys(data);check(types.length<=4,'Closed fixture source bound');const calls=[];let active=true;
  const value={types,items:types.map(type=>({kind:'string',type})),files:{length:0},getData(format){calls.push(format);check(active,'Late source string read after synchronous event/API return');return data[format]??'';}};
  r.sources.push({label,calls,types,retire(){active=false;data=null;}});return value;}
export async function mount(config={}){
  check(!config.recoveryLabel || config.writer !== 'platform', 'Platform capture cannot be combined with recovery');
  const id=`clipboard-mount-${++serial}`,r={id,headless:!!config.headless,writes:[],writePending:[],writer:config.writer??'resolve',events:[],failures:[],pasteResults:[],copyResults:[],sources:[],hostTransfers:[],deferred:null,disposed:false,operation:null,throwResult:!!config.throwResult,platform:config.writer==='platform',capturedInputs:[],trustedEvents:[],observers:[]};
  const codec = kwdjClipboardCodec(policy, config.verseCopy ? {
    confirmVerseLineCopy(info) {
      r.confirmations.push(info);
      if (config.verseCopy === 'blur') r.element.blur();
      return config.verseCopy !== 'deny';
    },
  } : undefined);
  r.codec = codec;
  r.confirmations = [];
  r.recoverySignals = [];
  const configured=Object.freeze({...codec,async decode(input){if(r.platform){check(r.capturedInputs.length<16,'Installed capture observation bound');r.capturedInputs.push(clone(input.capture));}let result=await codec.decode(input);
    if(config.decode==='foreign-profile'&&result.status==='candidate'){const intent=JSON.parse(result.command.payload_json),f=JSON.parse(intent.fragment_json);f.source_profile.profile_id='org.example.notes';result={...result,command:createCommand(result.command.id,{kind:'insert_fragment',fragment_json:JSON.stringify(f)})};}
    if(config.decode==='deferred-once' && !r.didDefer) {
      r.didDefer = true;
      return new Promise(resolve => { r.deferred = {resolve, result}; });
    }
    if(config.decode==='deferred')return new Promise(resolve=>{r.deferred={resolve,result};});return result;}});
  const renderers = config.captionRegistry ? createKwdjRenderers({profileVersion:'1.1.0'}) : kwdjBasicRenderers;
  const shared={input:encoder.encode(typeof config.source==='string'?config.source:JSON.stringify(config.source??doc([p('abc'),p('def')]))),options:options(),loader:()=>module};
  if (config.captionRegistry) {
    shared.options.profile = renderers.definition.binding.profile;
    shared.options.registry_json = config.captionRegistry;
  }
  if(r.headless){r.editor=createEditor(shared);r.ready=await r.editor.ready;check(r.ready.status==='ok','Headless SDK admission failed');}
  else{const element=document.createElement('div');element.id=id;element.className='clipboard-example';element.setAttribute('aria-label','Clipboard editor '+serial);document.querySelector('#clipboard-mounts').append(element);r.element=element;
    const write=payload=>{r.writes.push({payload:clone(payload),label,time:performance.now()});if(r.writer==='reject')return Promise.reject(Error('Controlled writer refusal'));if(r.writer==='pending')return new Promise((resolve,reject)=>r.writePending.push({resolve,reject}));return Promise.resolve();};
    if (config.recoveryLabel) {
      const { createPasteRecovery } = await import('/clipboard-recovery.mjs');
      r.recovery = createPasteRecovery(document.querySelector('#clipboard-recovery'), config.recoveryLabel);
    }
    if(r.platform)observePlatformWrite(r);
    r.editor=mountEditor({element,editor:shared,renderers,onRefusal:failure=>r.failures.push(clone(failure)),clipboard:{codec:configured,...(r.platform?{}:{write,writeText:text=>write({text})}),
      onPasteResult:outcome=>{
        if (outcome.recovery === 'pending') r.pendingRecovery = outcome;
        r.recovery?.onPasteResult(outcome);
        r.pasteResults.push(clone(outcome));
        if (!r.recovery) document.querySelector('#clipboard-status').textContent=outcome.status==='refused'?'Paste refused; inspect explicit raw-retention receipt.':'Paste '+outcome.status+'.';
        if(r.throwResult)throw Error('Controlled observer throw');
      },
      onPasteRecoveryReady:outcome=>{
        const {pending, retainedRecoveries, retiredParsers} = r.editor.resources().clipboard;
        r.recoverySignals.push({same: outcome === r.pendingRecovery, pending, retainedRecoveries, retiredParsers});
        r.pendingRecovery = null;
        r.recovery?.onPasteRecoveryReady(outcome);
      },onResult:outcome=>r.copyResults.push(clone(outcome))}});
    r.recovery?.bind(r.editor);
    r.ready=await r.editor.ready;check(r.ready.status==='ready','Mounted provider admission failed');
    if(r.platform)for(const name of ['paste','copy','cut','keydown','keyup','beforeinput']){const observe=event=>{check(r.trustedEvents.length<512,'Installed event observation bound');r.trustedEvents.push({type:name,isTrusted:event.isTrusted,inputType:event.inputType??null,key:event.key??null,code:event.code??null,time:performance.now(),userActivation:activation()});};element.addEventListener(name,observe,true);r.observers.push(()=>element.removeEventListener(name,observe,true));}
  }
  records.set(id,r);r.editor.subscribe(event=>r.events.push(clone(event)));return{id,ready:clone(r.ready),label:r.platform?'ACTUAL platform writer and trusted-input observations; key delivery and native effect require separate receipts':label,headless:r.headless};
}
export async function select(id,selection,dom){const r=record(id);check(!r.headless,'Use selectHeadless for profile stage');r.element.focus({preventScroll:true});
  const native={anchor:point(r,selection.anchor),focus:point(r,selection.focus)};
  const changed=await settle(r.editor.submit({kind:'set_selection',stamp:r.editor.capture(),selection:native}));check(changed.response?.status==='ok','Literal native selection refused');
  check(dom,'Independent literal DOM endpoints required');const anchor=at(r,dom.anchor.path),focus=at(r,dom.focus.path);getSelection().setBaseAndExtent(anchor,dom.anchor.offset,focus,dom.focus.offset);
  const bookmark=r.editor.selection.captureBookmark();check(bookmark.status==='captured','Native/actual DOM selection mismatch');r.editor.selection.releaseBookmark(bookmark.bookmark);
  check(JSON.stringify(state(r).selection)===JSON.stringify(native),'Actual native selection differs');return{native:clone(native),raw:raw(r),label:'Declared native role coordinates and independent literal actual DOM endpoints; no hit-test retry'};
}
export async function selectHeadless(id,selection){const r=record(id);const native={anchor:point(r,selection.anchor),focus:point(r,selection.focus)};const result=await settle(r.editor.submit({kind:'set_selection',stamp:r.editor.capture(),selection:native}));check(result.response?.status==='ok','Headless native selection refused');return clone(native);}
export async function snapshot(id){const r=record(id),result=await settle(r.editor.submit({kind:'snapshot',stamp:r.editor.capture(),max_bytes:2097152}));check(result.response?.status==='ok'&&result.response.value.kind==='snapshot','Native snapshot refused');const value=result.response.value;const release=await settle(r.editor.submit({kind:'release_snapshot',handle:value.handle}));check(release.response?.status==='ok','Native snapshot release refused');return value.canonical_json;}
export async function inspect(id){const r=record(id),value=rows(r);const selection=value.state.selection;const projection=selection?r.editor.read({kind:'selection_text',stamp:value.state.stamp,max_bytes:1048576}):null;
  return{...value,confirmations:clone(r.confirmations),canonical:await snapshot(id),projection:clone(projection),context:clone(r.editor.context()),resources:clone(r.editor.resources()),native:clone(r.editor.nativeResources()),raw:raw(r),events:clone(r.events),writes:clone(r.writes),failures:clone(r.failures),pasteResults:clone(r.pasteResults),sourceReads:r.sources.map(s=>({label:s.label,calls:s.calls.slice(),types:s.types})),dom:r.element?.innerHTML??null,...(r.platform?{capturedInputs:clone(r.capturedInputs),trustedEvents:clone(r.trustedEvents),copyResults:clone(r.copyResults),platformWrites:clone(r.platformWrites)}:{})};}
export async function paste(id,payload){const r=record(id),pending=r.editor.clipboard.paste(source(r,payload));r.sources.at(-1).retire();return clone(await pending);}
export function startPaste(id,payload){const r=record(id);check(!r.operation,'One fixture operation');r.operation=r.editor.clipboard.paste(source(r,payload));r.sources.at(-1).retire();return asyncState(id);}
export function dispatchPaste(id,payload,outside=false){const r=record(id),event=new Event('paste',{bubbles:true,cancelable:true}),index=r.pasteResults.length;
  Object.defineProperty(event,'clipboardData',{value:source(r,payload)});const target=outside?document.querySelector('#clipboard-outside'):r.element;if(outside)target.focus();target.dispatchEvent(event);r.sources.at(-1).retire();
  return{index,defaultPrevented:event.defaultPrevented,isTrusted:event.isTrusted,scope:'CONTROLLED synthetic paste event; no trusted OS clipboard provenance'};}
export function pasteOutcome(id,index){return clone(record(id).pasteResults[index]??null);}
export function asyncState(id){const r=record(id);return{deferred:!!r.deferred,writers:r.writePending.length,pasteResults:r.pasteResults.length,recoverySignals:clone(r.recoverySignals),reads:r.sources.map(s=>s.calls.slice()),resources:clone(r.editor.resources())};}
export async function replace(id, value) {
  return clone(await settle(await record(id).editor.replace(encoder.encode(JSON.stringify(value)))));
}
export function resolveDecode(id){const r=record(id),deferred=r.deferred;check(deferred,'No deferred decoder');r.deferred=null;deferred.resolve(deferred.result);}
export async function finish(id){const r=record(id);check(r.operation,'No operation');const result=await r.operation;r.operation=null;return clone(result);}
export function startCopy(id,action){const r=record(id);check(['copy','cut'].includes(action)&&!r.operation,'Closed copy/cut fixture');r.operation=r.editor.clipboard[action]();return asyncState(id);}
export function settleWriter(id,ok=true){const r=record(id),pending=r.writePending.shift();check(pending,'No pending controlled writer');if(ok)pending.resolve();else pending.reject(Error('Controlled writer refusal'));}
export async function copy(id,action='copy'){check(['copy','cut'].includes(action),'Closed copy action');return clone(await record(id).editor.clipboard[action]());}
export function takeRecovery(id){const r=record(id),value=r.editor.clipboard.takeRecovery();if(value)r.hostTransfers.push(value);return clone(value);}
export async function history(id,direction){check(['undo','redo'].includes(direction),'Closed history action');const r=record(id);return clone(await settle(r.editor.submit({kind:'history',stamp:r.editor.capture(),direction})));}
function retire(r) {
  if (!r.destroyReceipt) {
    r.destroyReceipt = r.editor.destroy();
    void r.recovery?.retire(r.destroyReceipt.clipboardRecovery);
  }
  return r.destroyReceipt;
}
export function destroy(id){const r=record(id);retire(r);return{status:r.destroyReceipt.status,transferStatus:r.destroyReceipt.clipboardRecovery?.status??null,resources:clone(r.editor.resources())};}
export async function dispose(id){const r=record(id);if(r.disposed)return r.disposeReadback;
  if(r.deferred)resolveDecode(id);while(r.writePending.length)settleWriter(id,false);if(r.operation){await r.operation;r.operation=null;}
  if(!r.headless && !r.recovery)r.editor.clipboard.releaseRecovery();
  const receipt=retire(r);
  const sdk=r.headless?receipt:receipt.sdk;if(sdk?.status==='queued')await sdk.completion;
  const transfer=receipt.clipboardRecovery;const recovery=transfer?.status==='pending'?await transfer.completion:transfer?.recovery??null;if(recovery && !r.recovery)r.hostTransfers.push(recovery);
  for(const remove of r.observers.splice(0))remove();r.capturedInputs.length=0;
  r.disposed=true;r.element?.remove();r.disposeReadback={id,resources:clone(r.editor.resources()),native:JSON.parse(module.resourceCounts()),clipboardTransfer:r.recovery ? null : clone(recovery),hostTransferredInputs:r.hostTransfers.length,fixtureObservers:r.observers.length,...(r.platform?{platformWrites:clone(r.platformWrites)}:{})};return r.disposeReadback;
}
export async function allDisposed(){const readbacks=[];for(const id of records.keys())readbacks.push(await dispose(id));return{readbacks,native:JSON.parse(module.resourceCounts())};}
export function metadata(){return{buildId:sdkBuildId,manifest:clone(module.manifest),scope:label,browserSupport:{chromium:'required measurement',webkit:'required measurement',firefox:'experimental behavior; evidence integrity required'},policy};}
export async function parser(source){check(typeof source==='string'&&source.length<=524289,'Closed parser measurement source bound');const before=document.querySelector('#clipboard-mounts').innerHTML;const {parseClipboardHtml}=await import('/packages/kwdj/clipboard-parser.js');const result=parseClipboardHtml(source);return{result,domBefore:before,domAfter:document.querySelector('#clipboard-mounts').innerHTML,attack:window.__clipboardUnexpectedExecution??0,parserUrl:'/packages/kwdj/clipboard-parser.js',scope:'Actual delivered bundled parser; inert data only, no live DOM insertion'};}
export async function corpusStage(fixtureId){const fixture=corpus.flatMap(group=>group.fixtures).find(f=>f.id===fixtureId);check(fixture&&/^DOC-0(?:2[89]|3[0-4])$/.test(fixtureId),'Closed corpus stage');const c=fixture.cases[0],input=c.input;
  const seed=input.profile==='poetry'?doc([{type:'verse',content:[{type:'verse_line',content:[]}]}],'poetry'):doc([p('')]);const mounted=await mount({source:seed,headless:true});const r=record(mounted.id);
  const selection=input.profile==='poetry'?{anchor:{kind:'child',path:[0,0],index:0},focus:{kind:'child',path:[0,0],index:0}}:{anchor:{kind:'child',path:[],index:0},focus:{kind:'child',path:[],index:1}};await selectHeadless(r.id,selection);
  const before=await inspect(r.id);const native=r.editor.read({kind:'clipboard_context',stamp:r.editor.capture()});check(native.status==='ok'&&native.value.kind==='clipboard_context','Native corpus insertion context refused');const context=JSON.parse(native.value.context_json);
  const decoded=await decodeClipboard({source_profile:binding,mode:context.mode,insertion_context:context.insertion_context,media:input.clipboard_items.some(k=>['image','file','blob'].includes(k))?'present':'not_observed',plain:{status:input.kind==='clipboard_plain'||input.plain_fallback!==undefined?'complete_local':'unavailable',text:input.kind==='clipboard_plain'?input.value:input.plain_fallback??null},html:{status:input.kind==='clipboard_html'?'complete_local':'unavailable',text:input.kind==='clipboard_html'?input.value:null},url_policy:policy});
  let applied=null,after=before,undone=null,reopened=null;
  if(decoded.status==='candidate'){applied=await settle(r.editor.submit({kind:'command',stamp:r.editor.capture(),command:createCommand('org.klenwriter.kwdj/command/insert-fragment',{kind:'insert_fragment',fragment_json:JSON.stringify(decoded.fragment)}),history_hint:{kind:'isolated'}}));after=await inspect(r.id);
    const saved=after.canonical;const fresh=await mount({headless:true,source:saved});reopened=await inspect(fresh.id);await dispose(fresh.id);await history(r.id,'undo');undone=await inspect(r.id);}
  return{fixtureId,id:r.id,sourceInput:clone(input),nativeContext:clone(native.value),decoded:clone(decoded),applied:clone(applied),before,after,undone,reopened,
    stages:{conversion:'actual packaged TS clipboard decoder',nativeProfile:decoded.status==='candidate'?'actual packaged SDK2/sealed WASM command':'not_dispatched_conversion_refusal',mountedPresentation:['DOC-029','DOC-030'].includes(fixtureId)?'not_attempted_basic_provider_excludes_verse_or_table':'not_attempted_headless_corpus_stage',OSClipboard:'not_observed_controlled_strings_only'}};
}
export function prepareInstalled(nonce){check(typeof nonce==='string'&&/^[a-f0-9]{32}$/.test(nonce),'Closed installed fixture nonce');check(location.href==='http://127.0.0.1:4174/clipboard','Exact installed fixture URL');document.title='KlenWriter Clipboard native '+nonce;return{title:document.title,url:location.href,scope:'Installed foreground fixture, no scripted native edit or clipboard write',metadata:metadata()};}
window.clipboardHost={prepareInstalled,metadata,mount,select,selectHeadless,inspect,snapshot,paste,startPaste,dispatchPaste,pasteOutcome,asyncState,resolveDecode,finish,startCopy,settleWriter,copy,takeRecovery,replace,history,destroy,dispose,allDisposed,parser,corpusStage};
if (location.search === '?recovery') await mount({ recoveryLabel: 'Chapter 1' });
window.clipboardHostReady=true;

// OSR-67 uses the same delivered imports and public mounted API. These bounded
// observations do not replace the older clipboard scenarios or their assertions.
const failureRecords=new Map();
function failureRecord(id){const r=failureRecords.get(id);check(r,'Unknown failure-state mount');return r;}
const hostAttributes=element=>Object.fromEntries([...element.attributes].map(a=>[a.name,a.value]).sort(([a],[b])=>a.localeCompare(b)));
function failureTree(element){
  let count=0;const identities=[];
  const visit=(node,path)=>{
    check(++count<=128,'Finite failure DOM observation');
    if(node.nodeType===Node.TEXT_NODE)return {text:node.data};
    check(node.nodeType===Node.ELEMENT_NODE,'Unexpected non-element failure DOM node');
    const attributes={};
    for(const attribute of node.attributes){
      if(attribute.name==='id'||attribute.name==='data-editor-node')continue;
      if(attribute.name!=='class')attributes[attribute.name]=attribute.value;
    }
    if(node.hasAttribute('data-editor-node'))identities.push({path,id:node.id,marker:node.getAttribute('data-editor-node')});
    return {tag:node.tagName.toLowerCase(),attributes,classes:[...node.classList],children:[...node.childNodes].map((child,index)=>visit(child,[...path,index]))};
  };
  return {tree:[...element.childNodes].map((node,index)=>visit(node,[index])),identities,attributes:hostAttributes(element),rawHTML:element.innerHTML};
}
function failureRecovery(packet){return packet?{originalInput:packet.originalInput?Array.from(packet.originalInput):null,region:packet.region?.kind??null}:null;}
export async function failureMount(input,configuration){
  check(typeof input==='string'&&input.length<=2097152,'Finite failure mount input');
  const controlled=configuration!==undefined;
  if(controlled)check(configuration?.controlledLoad===true&&configuration.loadTimeoutMs===30
    &&Object.keys(configuration).length===2,'Frozen mounted loading configuration');
  const id=`failure-mount-${++serial}`,element=document.createElement('div');
  element.id=id;element.className='clipboard-example';element.setAttribute('aria-label','Failure-state editor');
  document.querySelector('#clipboard-mounts').append(element);
  const r={id,element,initialAttributes:hostAttributes(element),events:[],failures:[],recoveries:[],sources:[],audit:{queries:0,commands:0,calls:0,constructors:0,loaders:0},paste:null,disposed:false,receipt:null,heldLoader:null,loadCompletion:null,readySettlements:0};
  // A transparent public-loader wrapper records actual native calls. Replies,
  // request bytes, receiver and exceptions pass through without substitution.
  const ObservedSession=class extends module.Session{
    constructor(input,optionsJson){check(++r.audit.constructors<=4,'Finite failure Session-constructor observation');super(input,optionsJson);}
    call(json){
      check(++r.audit.calls<=4096,'Finite failure native-call observation');
      const request=JSON.parse(json);
      if(request.kind==='query_command')r.audit.queries++;
      if(request.kind==='command')r.audit.commands++;
      return super.call(json);
    }
  };
  const observed=Object.freeze({manifest:module.manifest,Session:ObservedSession,resourceCounts:module.resourceCounts});
  const loader=()=>{
    check(++r.audit.loaders===1,'One finite mounted loading attempt');
    return controlled?new Promise((resolve,reject)=>{r.heldLoader={resolve,reject,observed};}):Promise.resolve(observed);
  };
  r.editor=mountEditor({element,editor:{input:encoder.encode(input),options:options(),loader,
    ...(controlled?{loadTimeoutMs:configuration.loadTimeoutMs}:{})},renderers:kwdjBasicRenderers,
    onRefusal:value=>{check(r.failures.length<32,'Finite refusal observation');r.failures.push(clone(value));},
    onRecovery:packet=>{check(r.recoveries.length<2,'Finite recovery notification');r.recoveries.push(failureRecovery(packet));if(packet.originalInput?.length)packet.originalInput[0]^=255;},
    clipboard:{codec:kwdjClipboardCodec(policy)}});
  failureRecords.set(id,r);
  const initial=controlled?{lifecycle:r.editor.lifecycle,contenteditable:element.getAttribute('contenteditable'),resources:clone(r.editor.resources())}:null;
  void r.editor.ready.then(()=>{r.readySettlements++;});
  r.ready=await r.editor.ready;
  if(r.ready.status==='ready'){
    const subscription=r.editor.subscribe(event=>{check(r.events.length<32,'Finite publication observation');r.events.push(clone(event));});
    check(typeof subscription==='function','Actual failure-state subscription');
  }
  const original=r.editor.originalInput(),originalBytes=original?Array.from(original):null;
  if(original?.length)original[0]^=255;
  const originalCopyIndependent=original?JSON.stringify(Array.from(r.editor.originalInput()))===JSON.stringify(originalBytes):null;
  return {id,ready:{status:r.ready.status,response:clone(r.ready.response),recovery:failureRecovery(r.ready.recovery)},originalInput:originalBytes,originalCopyIndependent,
    ...(controlled?{initial,readySettlements:r.readySettlements,audit:clone(r.audit)}:{})};
}
export async function failureInspect(id){
  const r=failureRecord(id),dom=failureTree(r.element),nodes=[r.element,...r.element.querySelectorAll('*')];
  if(!r.previousDomNodes)r.previousDomNodes=nodes;
  const identityIntact=nodes.length===r.previousDomNodes.length&&nodes.every((node,index)=>node===r.previousDomNodes[index]);
  r.previousDomNodes=nodes;
  let native=null;
  if(r.editor.lifecycle==='ready'){
    const value=rows(r),result=await settle(r.editor.submit({kind:'snapshot',stamp:r.editor.capture(),max_bytes:2097152}));
    check(result.response?.status==='ok'&&result.response.value.kind==='snapshot','Actual failure-state snapshot');
    const snapshot=result.response.value;
    const released=await settle(r.editor.submit({kind:'release_snapshot',handle:snapshot.handle}));
    check(released.response?.status==='ok','Actual failure-state snapshot release');
    native={...value,canonical:snapshot.canonical_json,context:clone(r.editor.context())};
  }
  return {id,lifecycle:r.editor.lifecycle,contenteditable:r.element.getAttribute('contenteditable'),native:clone(native),dom,identityIntact,events:clone(r.events),failures:clone(r.failures),audit:clone(r.audit),readySettlements:r.readySettlements,loadCompletion:clone(r.loadCompletion),resources:clone(r.editor.resources()),nativeResources:clone(r.editor.nativeResources()),sourceReads:r.sources.map(s=>({types:s.types,calls:s.calls.slice()})),originalInput:r.editor.originalInput()?Array.from(r.editor.originalInput()):null};
}
export async function failureReleaseHeldLoader(id,completion){
  const r=failureRecord(id);check(!r.disposed&&r.heldLoader&&['resolve','reject'].includes(completion),'One frozen late loader completion');
  const held=r.heldLoader;r.heldLoader=null;r.loadCompletion={completion,released:true};
  if(completion==='resolve')held.resolve(held.observed);else held.reject(Error('Controlled late mounted loader rejection'));
  await Promise.resolve();await Promise.resolve();
  return failureInspect(id);
}
export async function failureSelect(id,selection){
  const r=failureRecord(id);check(r.ready.status==='ready','Ready failure-state editor');
  check(selection.anchor.kind==='child'&&selection.focus.kind==='child'&&selection.anchor.path.length===0&&selection.focus.path.length===0,'Frozen whole-root selection');
  r.element.focus({preventScroll:true});
  const native={anchor:point(r,selection.anchor),focus:point(r,selection.focus)};
  const result=await settle(r.editor.submit({kind:'set_selection',stamp:r.editor.capture(),selection:native}));
  check(result.response?.status==='ok','Actual whole-root selection');
  getSelection().setBaseAndExtent(r.element,selection.anchor.index,r.element,selection.focus.index);
  const bookmark=r.editor.selection.captureBookmark();check(bookmark.status==='captured','Independent root DOM endpoints');r.editor.selection.releaseBookmark(bookmark.bookmark);
  check(JSON.stringify(state(r).selection)===JSON.stringify(native),'Actual root selection matches frozen roles');
  return {native:clone(native),dom:{anchor:selection.anchor.index,focus:selection.focus.index}};
}
export async function failurePaste(id,payload,types){
  const r=failureRecord(id);check(r.paste===null&&Array.isArray(types)&&types.length<=2,'Exactly one finite paste');
  const ordered=Object.fromEntries(types.map(type=>{check(['text/plain','text/html'].includes(type)&&typeof payload[type]==='string','Closed selected MIME');return[type,payload[type]];}));
  const pending=r.editor.clipboard.paste(source(r,ordered));r.sources.at(-1).retire();
  r.paste=clone(await pending);return r.paste;
}
export function failureTakeRecovery(id){return clone(failureRecord(id).editor.clipboard.takeRecovery());}
export async function failureDispose(id){
  const r=failureRecord(id);if(r.disposed)return r.cleanup;
  const receipt=r.editor.destroy();r.receipt=receipt;
  if(r.heldLoader){const held=r.heldLoader;r.heldLoader=null;held.reject(Error('Controlled mounted loader disposed'));}
  const completion=receipt.sdk.status==='queued'?await receipt.sdk.completion:receipt.sdk.response;
  const transfer=receipt.clipboardRecovery;
  const clipboardRecovery=transfer?.status==='pending'?await transfer.completion:transfer?.recovery??null;
  const repeated=r.editor.destroy();
  r.cleanup={id,receipt:{status:receipt.status,sdk:{status:receipt.sdk.status,response:clone(completion)},recovery:failureRecovery(receipt.recovery),callbackFailure:clone(receipt.callbackFailure),clipboardRecovery:clone(clipboardRecovery)},sameReceipt:repeated===receipt,recoveries:clone(r.recoveries),audit:clone(r.audit),readySettlements:r.readySettlements,resources:clone(r.editor.resources()),native:JSON.parse(module.resourceCounts()),initialAttributes:r.initialAttributes,restoredAttributes:hostAttributes(r.element)};
  r.disposed=true;r.element.remove();
  // Keep only the data receipt. Live DOM/editor/source references are released;
  // retained evidence/recovery copies belong to the observing host.
  r.previousDomNodes=null;r.element=null;r.editor=null;r.ready=null;r.receipt=null;r.paste=null;
  r.sources.length=0;r.events.length=0;r.failures.length=0;r.recoveries.length=0;r.initialAttributes=null;
  r.cleanup.fixtureResources={editorReferences:Number(r.editor!==null),elementReferences:Number(r.element!==null),domIdentityReferences:r.previousDomNodes?.length??0,sourceSlots:r.sources.length,readyReferences:Number(r.ready!==null),receiptReferences:Number(r.receipt!==null),heldLoaders:Number(r.heldLoader!==null)};
  return clone(r.cleanup);
}
export async function failureAllDisposed(){const readbacks=[];for(const id of failureRecords.keys())readbacks.push(await failureDispose(id));return {readbacks,native:JSON.parse(module.resourceCounts())};}
Object.assign(window.clipboardHost,{failureMount,failureInspect,failureSelect,failurePaste,failureTakeRecovery,failureDispose,failureAllDisposed,failureReleaseHeldLoader});
