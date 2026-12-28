// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import type { CommandDto, DeepReadonly, EditorControllerV2, HostMediaIdentity, HostReferenceIdentity, HostRequest, HostServiceReply, SessionContextV2, StampDto, Submission } from '@klenwriter/editor-sdk';
import { fields, ownConfiguration } from './ownership.js';
import { domRefusal, isDomRefusal } from './refusal.js';
import type { ExactBookmark, ResultFocusPermit, SelectionOwner } from './selection.js';
import type { DomRefusal, HostFocus, MountEditorOptions, MountedHostCapture, MountedHostRequest, MountedHostRequests, MountedHostServiceOptions, MountedHostServiceOutcome, MountedHostServiceStart, MountedMutation, SelectionBookmark, SelectionReadFailure } from './types.js';
import type { DomView } from './view.js';

const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
type CommandRequest=Extract<MountedMutation,{kind:'command'}>;
type VerifiedIdentity = {kind:'media';assetId:string} | {kind:'reference';entityId:string};
type Failure=DomRefusal|SelectionReadFailure;
export interface HostDispatch { readonly result:Submission|Failure; readonly permit:ResultFocusPermit|null }
interface Configuration {
  element():HTMLElement|null;
  view():DomView|null;
  controller():EditorControllerV2|null;
  capture():DeepReadonly<StampDto>|null;
  context():DeepReadonly<SessionContextV2>|null;
  selection:SelectionOwner;
  guard():DomRefusal|null;
  report(failure:DomRefusal):DomRefusal;
  mediaIdentityAuthority?():MountEditorOptions['authorizeMediaIdentity'];
  referenceIdentityAuthority?():MountEditorOptions['authorizeReferenceIdentity'];
  dispatch(request:CommandRequest,handle:HostRequest,validate:()=>Failure|null,refusalTarget?:ExactBookmark,verifiedIdentity?:VerifiedIdentity):HostDispatch;
}
interface Entry {
  readonly request:MountedHostRequest;
  readonly serial:bigint;
  readonly epoch:object;
  bookmark:SelectionBookmark|null;
  sdk:HostRequest|null;
  scope:HTMLElement|null;
  retireService:(()=>void)|null;
}
type ServiceFailure = 'cancelled'|'unavailable'|'failed';
interface ServiceReceiver<Value> {
  receive: ((reply: HostServiceReply<Value>|null) => void)|null;
  cancel: (() => boolean)|null;
  current: (() => boolean)|null;
}
const hostOwners = new WeakMap<MountedHostRequests, HostRequestOwner>();

function observeService<Value>(result: Promise<HostServiceReply<Value>>, receiver: ServiceReceiver<Value>): void {
  void Promise.resolve(result).then(
    reply => receiver.receive?.(reply),
    () => receiver.receive?.(null),
  );
}

function startedService<Value>(completion: Promise<MountedHostServiceOutcome>, receiver: ServiceReceiver<Value>): MountedHostServiceStart {
  return Object.freeze({status:'started' as const, completion, cancel:() => receiver.cancel?.() ?? false});
}

function currentService<Value>(receiver: ServiceReceiver<Value>): () => boolean {
  return () => receiver.current?.() ?? false;
}

/** Run host work against the mount's existing one-use selection capability. */
export function runMountedHostService<Request, Value>(
  requests: MountedHostRequests,
  options: MountedHostServiceOptions<Request, Value>,
): MountedHostServiceStart {
  const owner = hostOwners.get(requests);
  return owner ? owner.runService(options) : domRefusal('dom.invalid_options','host_request',null);
}

/** Complete the media command with mount-authorized facts under the original request. */
export function runMountedMediaHostService<Request, Value extends HostMediaIdentity>(
  requests: MountedHostRequests,
  options: MountedHostServiceOptions<Request, Value>,
): MountedHostServiceStart {
  const owner = hostOwners.get(requests);
  return owner ? owner.runService(options, 'media') : domRefusal('dom.invalid_options','host_request',null);
}

/** Authorize one reference choice for the original selected range. */
export function runMountedReferenceHostService<Request, Value extends HostReferenceIdentity>(
  requests: MountedHostRequests,
  options: MountedHostServiceOptions<Request, Value>,
): MountedHostServiceStart {
  const owner = hostOwners.get(requests);
  return owner ? owner.runService(options, 'reference') : domRefusal('dom.invalid_options','host_request',null);
}

function queuedFocus(submission:Extract<Submission,{status:'queued'}>,counts:{focusContinuations:number},failure:DomRefusal):Promise<HostFocus>{
  counts.focusContinuations++;
  return submission.completion.then(response=>Object.freeze({status:'not_restored' as const,failure:response.status==='ok'?failure:{status:'sdk_failure' as const,response}}),()=>Object.freeze({status:'not_restored' as const,failure})).finally(()=>{counts.focusContinuations--;});
}

/** Identity capabilities around the existing SDK request, never another queue. */
export class HostRequestOwner {
  readonly api:MountedHostRequests;
  #configuration:Configuration|null;
  #live=new Map<MountedHostRequest,Entry>();
  #retired=new WeakSet<MountedHostRequest>();
  #active=new Set<Entry>();
  #epoch:object={};
  // Pending original promises retain this numeric cell, not a mount or DOM scope.
  #counts={focusContinuations:0};
  constructor(configuration:Configuration){
    this.#configuration=configuration;
    this.api=Object.freeze({status:(request?:MountedHostRequest)=>this.status(request),capture:(options?:{readonly focusScope?:HTMLElement})=>this.capture(options),
      complete:(request:MountedHostRequest,command:CommandDto,options?:{readonly focus?:'native_result'|'none'})=>this.complete(request,command,options),
      cancel:(request:MountedHostRequest,options?:{readonly focus?:boolean})=>this.cancel(request,options),release:(request:MountedHostRequest)=>this.release(request)});
    hostOwners.set(this.api,this);
  }
  resources():Readonly<{pending:number;focusContinuations:number}>{return Object.freeze({pending:this.#live.size,focusContinuations:this.#counts.focusContinuations});}
  #failure(code:DomRefusal['diagnostic']['code'],publication:DomRefusal['diagnostic']['publication']='none'):DomRefusal {
    return domRefusal(code,'host_request',this.#configuration?.capture() ?? null,null,null,publication);
  }
  #phase(failure:DomRefusal):DomRefusal{return Object.freeze({...failure,diagnostic:Object.freeze({...failure.diagnostic,phase:'host_request' as const})});}
  #report(failure:DomRefusal):DomRefusal{return this.#configuration?.report(this.#phase(failure)) ?? this.#phase(failure);}
  #dispose(entry:Entry):void {
    const retireService = entry.retireService;
    entry.retireService = null;
    const c=this.#configuration;
    if(entry.sdk)c?.controller()?.releaseHostRequest(entry.sdk);
    if(entry.bookmark)c?.selection.releaseBookmark(entry.bookmark);
    entry.sdk=null;entry.bookmark=null;entry.scope=null;
    retireService?.();
  }
  /** Called synchronously by the independent selection invalidation hook. */
  intentChanged():void {this.#retireLive();}
  #retireLive():void {
    for(const [request,entry] of this.#live){this.#retired.add(request);this.#dispose(entry);}
    this.#live.clear();
  }
  /** Mode/replace/recovery/destroy also revoke claimed prospective focus. */
  retire():void {
    this.#epoch={};this.#retireLive();
    for(const entry of this.#active)this.#dispose(entry);
  }
  #sweep():void {
    const c=this.#configuration;if(!c)return;
    const stamp=c.capture(),context=c.context(),serial=c.selection.intent();
    for(const [request,entry] of this.#live){
      if(!c.selection.intentAvailable() || entry.serial!==serial || !same(request.stamp,stamp) || !same(request.context,context)){
        this.#live.delete(request);this.#retired.add(request);this.#dispose(entry);
      }
    }
  }
  publication():void {this.#sweep();}
  status(request?:MountedHostRequest):ReturnType<MountedHostRequests['status']>{
    this.#sweep();const c=this.#configuration;
    if(!c)return this.#failure('dom.disposed');
    if(request!==undefined && !this.#live.has(request))return this.#failure(this.#retired.has(request)?'dom.stale_host_request':'dom.invalid_host_request');
    const failure=c.guard();if(failure)return this.#phase(failure);
    const stamp=c.capture(),context=c.context();
    return stamp && context?Object.freeze({status:'available' as const,stamp,context}):this.#failure('dom.not_ready');
  }
  #validScope(scope:unknown,host:HTMLElement):scope is HTMLElement {
    const win=host.ownerDocument.defaultView;
    return !!win && scope instanceof win.HTMLElement && scope.ownerDocument===host.ownerDocument && scope.isConnected && !host.contains(scope) && !scope.contains(host);
  }
  capture(options:{readonly focusScope?:HTMLElement}={}):MountedHostCapture {
    const available=this.status();if(isDomRefusal(available))return this.#report(available);
    const c=this.#configuration!;let scope:HTMLElement|null=null;
    try{
      const values=fields(options),host=c.element();
      if(Object.keys(values).some(key=>key!=='focusScope') || !host)throw new TypeError();
      if(values.focusScope!==undefined){if(!this.#validScope(values.focusScope,host))throw new TypeError();scope=values.focusScope;}
    }catch{return this.#report(this.#failure('dom.invalid_options'));}
    if(this.#live.size>=64)return this.#report(this.#failure('dom.selection_limit'));
    const captured=c.selection.captureBookmark();if(captured.status!=='captured')return isDomRefusal(captured)?this.#phase(captured):captured;
    let sdk:HostRequest|null=null,retained=false;
    try{
      const exact=c.selection.validateExact(captured.bookmark);
      if('status' in exact)return isDomRefusal(exact)?this.#report(exact):exact;
      const raw=c.selection.ownsFocus()?c.view()?.readSelection():undefined;
      if(isDomRefusal(raw))return this.#report(raw);
      if(raw!==undefined && !same(raw,exact.selection))return this.#report(this.#failure('dom.selection_unsynchronized'));
      const controller=c.controller();if(!controller)return this.#report(this.#failure('dom.disposed'));
      const request=controller.captureHostRequest();
      if(request.status!=='captured')return {status:'sdk_failure',response:request.response};
      sdk=request.request;
      const checked=c.selection.validateExact(captured.bookmark),guard=c.guard();
      if(guard)return this.#report(guard);
      if('status' in checked)return isDomRefusal(checked)?this.#report(checked):checked;
      if(this.#configuration!==c || !same(available.stamp,checked.stamp) || !same(available.context,checked.context) || !same(sdk.stamp,checked.stamp) || scope && (!c.element() || !this.#validScope(scope,c.element()!)))return this.#report(this.#failure('dom.stale_host_request'));
      const descriptor=Object.freeze({stamp:checked.stamp,context:checked.context,__mountedHostRequest:Symbol('mounted-host-request')}) as MountedHostRequest;
      this.#live.set(descriptor,{request:descriptor,serial:checked.serial,epoch:this.#epoch,bookmark:captured.bookmark,sdk,scope,retireService:null});retained=true;
      return Object.freeze({status:'captured',request:descriptor});
    }finally{if(!retained){if(sdk)c.controller()?.releaseHostRequest(sdk);c.selection.releaseBookmark(captured.bookmark);}}
  }
  #claim(request:MountedHostRequest):Entry|DomRefusal {
    const entry=this.#live.get(request);
    if(!entry)return this.#failure(request && typeof request==='object' && this.#retired.has(request)?'dom.stale_host_request':'dom.invalid_host_request');
    // Consume identity before option/command inspection, callbacks or any read.
    this.#live.delete(request);this.#active.add(entry);return entry;
  }
  #exact(entry:Entry):ExactBookmark|Failure {
    const c=this.#configuration;
    if(!c || entry.epoch!==this.#epoch || !entry.bookmark || !entry.sdk)return this.#failure('dom.stale_host_request');
    const guard=c.guard();if(guard)return this.#phase(guard);
    const exact=c.selection.validateExact(entry.bookmark);if('status' in exact)return isDomRefusal(exact)?this.#phase(exact):exact;
    if(exact.serial!==entry.serial || !same(entry.request.stamp,exact.stamp) || !same(entry.request.context,exact.context) || !same(entry.sdk.stamp,exact.stamp))return this.#failure('dom.stale_host_request');
    return exact;
  }
  #focus(entry:Entry,result:Submission,permit:ResultFocusPermit|null,restoreRefusalFocus:boolean):HostFocus {
    if(result.status!=='completed' || result.response.status==='fatal' || result.response.status==='refused' && (!restoreRefusalFocus || !permit))return Object.freeze({status:'not_restored',failure:result.status==='completed'?{status:'sdk_failure' as const,response:result.response}:this.#failure('dom.stale_host_request')});
    const publication=result.response.status==='ok' && result.response.value.kind==='mutation' && result.response.value.effect!=='unchanged'?'alreadyPublished':'none';
    return this.#applyFocus(entry,permit,publication);
  }
  #applyFocus(entry:Entry,permit:ResultFocusPermit|null,publication:DomRefusal['diagnostic']['publication']):HostFocus {
    const c=this.#configuration,scope=entry.scope;
    if(!c || !scope || !permit || entry.epoch!==this.#epoch || !c.element() || !this.#validScope(scope,c.element()!))return Object.freeze({status:'not_restored',failure:this.#failure('dom.stale_host_request',publication)});
    const failure=c.selection.focusResult(permit,scope,()=>this.#configuration===c && entry.epoch===this.#epoch && entry.scope===scope && !!c.element() && this.#validScope(scope,c.element()!) && !c.guard());
    return failure?Object.freeze({status:'not_restored',failure:isDomRefusal(failure)?this.#phase(failure):failure}):Object.freeze({status:'restored',failure:null});
  }
  complete(request:MountedHostRequest,command:CommandDto,options:{readonly focus?:'native_result'|'none'}={}):ReturnType<MountedHostRequests['complete']>{
    return this.#complete(request,command,options,false);
  }
  #complete(request:MountedHostRequest,command:CommandDto,options:{readonly focus?:'native_result'|'none'},restoreRefusalFocus:boolean,verifiedIdentity?:VerifiedIdentity):ReturnType<MountedHostRequests['complete']>{
    const entry=this.#claim(request);if(isDomRefusal(entry))return this.#report(entry);
    try{
      let owned:CommandDto,focus:'native_result'|'none';
      try{
        const values=fields(options);
        if(Object.keys(values).some(key=>key!=='focus') || values.focus!==undefined && values.focus!=='native_result' && values.focus!=='none')throw new TypeError();
        focus=values.focus as typeof focus ?? 'native_result';owned=ownConfiguration(command);
        const data=fields(owned);if(Object.keys(data).length!==2 || typeof data.id!=='string' || typeof data.payload_json!=='string')throw new TypeError();
      }catch{return this.#report(this.#failure('dom.invalid_options'));}
      const checked=this.#exact(entry);if('status' in checked)return isDomRefusal(checked)?this.#report(checked):checked;
      const c=this.#configuration!,handle=entry.sdk!;
      const refusalTarget=restoreRefusalFocus && focus==='native_result'?checked:undefined;
      const dispatched=c.dispatch({kind:'command',stamp:checked.stamp as StampDto,command:owned,history_hint:{kind:'isolated'}},handle,()=>{const exact=this.#exact(entry);return 'status' in exact?exact:null;},refusalTarget,verifiedIdentity);
      if(isDomRefusal(dispatched.result)){
        if(refusalTarget && dispatched.result.diagnostic.publication==='none' && this.#ownsServiceFocus(entry) && this.#currentServiceTarget(entry)){
          this.#applyFocus(entry,c.selection.bookmarkFocusPermit(entry.bookmark!),'none');
        }
        return dispatched.result;
      }
      if(dispatched.result.status==='sdk_failure')return dispatched.result;
      const submission=dispatched.result;let completion:Promise<HostFocus>;
      if(focus==='none')completion=Promise.resolve(Object.freeze({status:'not_requested',failure:null}));
      else if(submission.status==='completed')completion=Promise.resolve(this.#focus(entry,submission,dispatched.permit,!!refusalTarget));
      else{
        completion=queuedFocus(submission,this.#counts,this.#failure('dom.stale_host_request'));
      }
      return Object.freeze({status:'submitted',submission,focus:completion});
    }finally{this.#active.delete(entry);this.#dispose(entry);}
  }
  cancel(request:MountedHostRequest,options:{readonly focus?:boolean}={}):ReturnType<MountedHostRequests['cancel']>{
    const entry=this.#claim(request);if(isDomRefusal(entry))return this.#report(entry);
    try{
      let focus:boolean;
      try{const values=fields(options);if(Object.keys(values).some(key=>key!=='focus') || values.focus!==undefined && typeof values.focus!=='boolean')throw new TypeError();focus=values.focus as boolean ?? true;}
      catch{return this.#report(this.#failure('dom.invalid_options'));}
      const exact=this.#exact(entry);if('status' in exact)return isDomRefusal(exact)?this.#report(exact):exact;
      const c=this.#configuration!,bookmark=entry.bookmark!;
      if(entry.sdk)c.controller()?.releaseHostRequest(entry.sdk);entry.sdk=null;
      const restore=c.selection.restoreBookmark(bookmark,{policy:'exact',focus});
      return Object.freeze({status:'cancelled',restore});
    }finally{this.#active.delete(entry);this.#dispose(entry);}
  }
  release(request:MountedHostRequest):boolean {
    this.#sweep();const entry=this.#live.get(request);if(!entry)return false;
    this.#live.delete(request);this.#active.add(entry);
    try{const valid=!('status' in this.#exact(entry));if(!valid)this.#retired.add(request);return valid;}
    finally{this.#active.delete(entry);this.#dispose(entry);}
  }

  #ownsServiceFocus(entry: Entry): boolean {
    const host = this.#configuration?.element(), scope = entry.scope;
    if (!host || !scope || !this.#validScope(scope,host) || !host.ownerDocument.hasFocus()) return false;
    const active = host.ownerDocument.activeElement;
    return !!active && scope.contains(active);
  }

  #currentServiceTarget(entry: Entry): boolean {
    const target = this.#exact(entry), configuration = this.#configuration;
    if ('status' in target || !configuration) return false;
    // An owned DOM range can already have changed when selectionchange has
    // not yet delivered the new native selection epoch.
    return !configuration.selection.ownsFocus()
      || same(configuration.view()?.readSelection(),target.selection);
  }

  runService<Request, Value>(options: MountedHostServiceOptions<Request, Value>, identity?: 'media' | 'reference'): MountedHostServiceStart {
    if (!this.#configuration) return this.#failure('dom.disposed');
    let owned: MountedHostServiceOptions<Request, Value>;
    try {
      const data = fields(options);
      if (Object.keys(data).some(key => !['request','service','command','focusScope','restoreRefusalFocus'].includes(key))
        || typeof data.service !== 'function' || typeof data.command !== 'function'
        || data.restoreRefusalFocus !== undefined && typeof data.restoreRefusalFocus !== 'boolean') throw new TypeError();
      owned = {...data,request:ownConfiguration(data.request)} as unknown as MountedHostServiceOptions<Request, Value>;
    } catch { return this.#report(this.#failure('dom.invalid_options')); }

    const {request:input,service,command,focusScope,restoreRefusalFocus=false} = owned;
    const captured = this.capture(focusScope === undefined ? {} : {focusScope});
    if (captured.status !== 'captured') return captured;
    const request = captured.request, entry = this.#live.get(request)!;
    const abort = new AbortController(), context = Object.freeze({signal:abort.signal});
    const receiver: ServiceReceiver<Value> = {receive:null,cancel:null,current:null};
    let settle!: (outcome: MountedHostServiceOutcome) => void;
    const completion = new Promise<MountedHostServiceOutcome>(resolve => { settle = resolve; });
    const finish = (outcome: MountedHostServiceOutcome, abortWork: boolean) => {
      if (!abortWork) { settle(outcome); return; }
      // Native retirement is synchronous. Invoke host abort listeners after
      // the current publication or destruction has released its authority.
      queueMicrotask(() => { abort.abort(); settle(outcome); });
    };
    const detach = () => {
      if (!receiver.receive) return false;
      receiver.receive = null; receiver.cancel = null; receiver.current = null; entry.retireService = null;
      return true;
    };
    const cancel = (status: ServiceFailure): boolean => {
      if (!receiver.receive) return false;
      try {
        if (!this.#currentServiceTarget(entry)) { this.release(request); return true; }
        const focus = this.#ownsServiceFocus(entry);
        if (!detach()) return false;
        if (!focus) {
          finish(this.release(request) ? {status,restore:null} : {status:'retired'},true);
          return true;
        }
        const result = this.cancel(request,{focus:true});
        finish(result.status === 'cancelled' ? {status,restore:result.restore} : result,true);
      } catch {
        if (detach()) this.release(request);
        finish({status:'failed',restore:null},true);
      }
      return true;
    };
    receiver.cancel = () => cancel('cancelled');
    receiver.current = () => this.#live.get(request) === entry && this.#currentServiceTarget(entry);
    receiver.receive = reply => {
      let next: CommandDto;
      let verifiedIdentity: VerifiedIdentity | undefined;
      try {
        if (!this.#currentServiceTarget(entry)) { this.release(request); return; }
        if (reply === null) { cancel('failed'); return; }
        const data = fields(reply);
        if (Object.keys(data).length === 1 && (data.status === 'cancelled' || data.status === 'unavailable')) {
          cancel(data.status);
          return;
        }
        if (Object.keys(data).length !== 2 || data.status !== 'ok' || !Object.hasOwn(data,'value')) {
          cancel('failed');
          return;
        }
        const value = ownConfiguration(data.value as Value);
        next = ownConfiguration(command(value));
        if (!this.#currentServiceTarget(entry)) { this.release(request); return; }
        const authorizeReferenceIdentity = identity === 'reference' ? this.#configuration?.referenceIdentityAuthority?.() : undefined;
        const authorizeMediaIdentity = identity === 'media' ? this.#configuration?.mediaIdentityAuthority?.() : undefined;
        if (authorizeMediaIdentity) {
          const { assetId } = fields(value);
          if (typeof assetId !== 'string' || !assetId || assetId.length > 64) { cancel('failed'); return; }
          const authorized = authorizeMediaIdentity(Object.freeze({ assetId }), context);
          if (!receiver.current?.()) { this.release(request); return; }
          if (authorized !== true) { cancel('unavailable'); return; }
          verifiedIdentity = { kind:'media', assetId };
        } else if (authorizeReferenceIdentity) {
          const { entityId } = fields(value);
          if (typeof entityId !== 'string' || entityId.length !== 36) { cancel('failed'); return; }
          const authorized = authorizeReferenceIdentity(Object.freeze({ entityId }), context);
          if (!receiver.current?.()) { this.release(request); return; }
          if (authorized !== true) { cancel('unavailable'); return; }
          verifiedIdentity = { kind:'reference', entityId };
        }
      } catch { cancel('failed'); return; }
      if (!detach()) return;
      try { finish(this.#complete(request,next,{focus:focusScope === undefined ? 'none' : 'native_result'},restoreRefusalFocus,verifiedIdentity),false); }
      catch { finish({status:'failed',restore:null},true); }
    };
    entry.retireService = () => {
      if (detach()) finish({status:'retired'},true);
    };
    const started = startedService(completion,receiver);
    try { observeService(service(input,context,currentService(receiver)),receiver); }
    catch { receiver.receive?.(null); }
    return started;
  }

  destroy():void {this.retire();this.#configuration=null;}
}
