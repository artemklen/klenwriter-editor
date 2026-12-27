// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/** Optional concrete clipboard codec. Native read/query/dispatch/freshness remain with the mounted owner. */
import {createCommand} from '@klenwriter/editor-sdk';
import type {ClipboardCodec,ClipboardDecodeOutcome} from '@klenwriter/editor-dom';
import {decodeAtTarget} from './clipboard-decode.js';
import {encodeClipboardFragment,verseLineProjection} from './clipboard-html.js';
import type {ClipboardProfileBinding,ClipboardUrlPolicy,KwdjClipboardOptions} from './clipboard-types.js';
export {decodeClipboard,isSafeClipboardUrl,clipboardDecodeLimits} from './clipboard-decode.js';
export type * from './clipboard-types.js';
const CONTEXT='org.klenwriter.kwdj/clipboard-context/1',FRAGMENT='org.klenwriter.kwdj/clipboard-fragment/1';
const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const closed=(v:unknown,names:readonly string[]):v is Record<string,unknown>=>object(v)&&Object.keys(v).length===names.length&&names.every(k=>Object.hasOwn(v,k));
const refuse=(code='clipboard.invalid_input'):ClipboardDecodeOutcome=>Object.freeze({status:'refused',diagnostics:Object.freeze([code])});
function profile(value:unknown):ClipboardProfileBinding|null {
  if(!object(value)||!object(value.profile))return null;const p=value.profile;
  if(p.profile_id!=='org.klenwriter.kwdj'||(p.profile_version!=='1.0.0'&&p.profile_version!=='1.1.0')||p.codec_id!=='org.klenwriter.kwdj/json'||p.wire_version!==1)return null;
  return Object.freeze({profile_id:p.profile_id,profile_version:p.profile_version,codec_id:p.codec_id,wire_version:p.wire_version});
}
function ownPolicy(value:ClipboardUrlPolicy):ClipboardUrlPolicy {
  // Closed configuration is validated without importing the lazy parser or invoking host callbacks.
  if(!object(value)||Object.keys(value).some(k=>!['allow_origin_relative','allowed_schemes','allowed_origins'].includes(k))
    ||typeof value.allow_origin_relative!=='boolean'||!Array.isArray(value.allowed_schemes)||value.allowed_schemes.length>2
    ||value.allowed_schemes.some(s=>s!=='http'&&s!=='https')||new Set(value.allowed_schemes).size!==value.allowed_schemes.length)throw TypeError('clipboard.invalid_url_policy');
  if(value.allowed_origins!==undefined){if(!Array.isArray(value.allowed_origins)||value.allowed_origins.length>32)throw TypeError('clipboard.invalid_url_policy');
    for(const origin of value.allowed_origins){if(typeof origin!=='string'||origin.length>2048)throw TypeError('clipboard.invalid_url_policy');const u=new URL(origin);if(u.origin!==origin||!['http:','https:'].includes(u.protocol))throw TypeError('clipboard.invalid_url_policy');}}
  return Object.freeze({allow_origin_relative:value.allow_origin_relative,allowed_schemes:Object.freeze([...value.allowed_schemes]),
    ...(value.allowed_origins===undefined?{}:{allowed_origins:Object.freeze([...value.allowed_origins])})});
}
function readContext(native: Readonly<{formatId:string; json:string}>) {
  if (native.formatId !== CONTEXT || typeof native.json !== 'string' || native.json.length > 4096) return null;
  const context: unknown = JSON.parse(native.json);
  if (!closed(context,['mode','insertion_context','allowed_fragment_kinds']) || !['prose','poetry'].includes(context.mode as string)
    || !['root','prose_block','verse'].includes(context.insertion_context as string) || !Array.isArray(context.allowed_fragment_kinds)
    || !context.allowed_fragment_kinds.length || context.allowed_fragment_kinds.length > 3
    || context.allowed_fragment_kinds.some(k => k !== 'inline' && k !== 'blocks')
    || new Set(context.allowed_fragment_kinds).size !== context.allowed_fragment_kinds.length) return null;
  return context as {mode:'prose'|'poetry';insertion_context:'root'|'prose_block'|'verse';allowed_fragment_kinds:('inline'|'blocks')[]};
}
export function kwdjClipboardCodec(urlPolicy:ClipboardUrlPolicy, options:KwdjClipboardOptions = {}):ClipboardCodec {
  const policy=ownPolicy(urlPolicy);
  if (!object(options) || Reflect.ownKeys(options).some(key => key !== 'confirmVerseLineCopy')) throw TypeError('clipboard.invalid_options');
  const field = Object.getOwnPropertyDescriptor(options,'confirmVerseLineCopy');
  if (field && (!('value' in field) || field.value !== undefined && typeof field.value !== 'function')) throw TypeError('clipboard.invalid_options');
  const confirm: KwdjClipboardOptions['confirmVerseLineCopy'] = field?.value;
  const confirmPlainCopy: ClipboardCodec['confirmPlainCopy'] = ({action,fragment,nativeContext,sessionContext,text}) => {
    try {
      if (!confirm || action !== 'copy' || fragment.formatId !== FRAGMENT) return false;
      const binding = profile(sessionContext), context = readContext(nativeContext);
      if (!binding || context?.mode !== 'poetry' || context.insertion_context !== 'verse'
        || !context.allowed_fragment_kinds.includes('inline')) return false;
      const line = verseLineProjection(fragment.json,binding,text);
      if (!line) return false;
      const decision = confirm(Object.freeze({format:'text/plain' as const, hasMarks:line.hasMarks,
        omits:Object.freeze(['verse_line','indent','marks'] as const)}));
      // A JavaScript host may accidentally return a promise. Never wait for
      // it in a clipboard event or accept its eventual value as permission.
      if (typeof decision !== 'boolean') void Promise.resolve(decision).catch(() => {});
      return decision === true;
    } catch { return false; }
  };
  return Object.freeze({contextFormat:CONTEXT,fragmentFormat:FRAGMENT,
    ...(confirm ? {confirmPlainCopy} : {}),
    async decode({capture,nativeContext,sessionContext}:Parameters<ClipboardCodec['decode']>[0]):Promise<ClipboardDecodeOutcome>{
      try {
        const binding=profile(sessionContext);
        if (!binding) return refuse('clipboard.invalid_context');
        const context = readContext(nativeContext);
        if (!context) return refuse('clipboard.invalid_context');
        if(capture.format!=='clipboard-capture/1'||capture.metadata.status!=='complete')return refuse();
        if(capture.metadata.internalFragment!=='not_observed')return refuse('clipboard.unsupported_semantics');
        if(capture.status==='refused')return refuse(capture.reason==='no_selected_format'?'clipboard.empty_payload':'clipboard.invalid_input');
        const result=await decodeAtTarget({source_profile:binding,mode:context.mode,insertion_context:context.insertion_context,media:capture.metadata.media,
          plain:{status:capture.representations['text/plain'].status,text:capture.representations['text/plain'].text},
          html:{status:capture.representations['text/html'].status,text:capture.representations['text/html'].text},url_policy:policy},
          context.allowed_fragment_kinds);
        if(result.status==='refused')return result;
        // Plain text within one verse line has no authored line header.
        // Insert it inline so the destination's existing indent survives.
        let {fragment} = result;
        const [verse] = fragment.content;
        const line = verse?.content?.[0];
        if (fragment.mode === 'poetry' && context.insertion_context === 'verse'
          && context.allowed_fragment_kinds.includes('inline')
          && fragment.content.length === 1 && verse.type === 'verse' && verse.content?.length === 1
          && line?.type === 'verse_line' && !line.attrs && line.content?.length === 1
          && line.content[0].type === 'text' && !line.content[0].marks) {
          fragment = { ...fragment, kind: 'inline', content: line.content };
        }
        if(!context.allowed_fragment_kinds.includes(fragment.kind))return refuse('clipboard.invalid_context');
        const fragment_json=JSON.stringify(fragment);if(fragment_json.length>2097152)return refuse();
        const command=Object.freeze(createCommand('org.klenwriter.kwdj/command/insert-fragment',{kind:'insert_fragment',fragment_json}));
        return Object.freeze({status:'candidate',command,diagnostics:result.diagnostics});
      }catch{return refuse();}
    },
    encode({fragment,sessionContext,action,text}:Parameters<NonNullable<ClipboardCodec['encode']>>[0]){
      try{const binding=profile(sessionContext);if(!binding||fragment.formatId!==FRAGMENT)return Object.freeze({status:'refused' as const});
        const result = encodeClipboardFragment(fragment.json,binding,policy,action === 'copy' ? text : undefined);
        return result === null ? Object.freeze({status:'refused' as const}) : Object.freeze({status:'encoded' as const,...result});
      }catch{return Object.freeze({status:'refused' as const});}
    },
  });
}
