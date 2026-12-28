// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

for (const [module, moduleResolution] of [['NodeNext', 'NodeNext'], ['ESNext', 'Bundler']]) {
  test('OSR-421 readonly renderer profiles open in Vanilla, DOM and SDK under ' + moduleResolution, () => {
    // Resolve installed workspace packages through their public export maps.
    const directory = mkdtempSync(resolve('node_modules/.renderer-profile-'));
    try {
      writeFileSync(join(directory, 'fixture.mts'), `
import { mount, mountKwdj, type VanillaMountInput, type VanillaMountOptions } from '@klenwriter/editor';
import { mountEditor, type MountEditorInput, type MountEditorOptions } from '@klenwriter/editor-dom';
import { createKwdjTypingRenderers } from '@klenwriter/editor-kwdj/dom';
import { createEditor, EditorController, type CreateEditorInputV2, type CreateEditorOptionsV2, type OpenOptionsV2 } from '@klenwriter/editor-sdk';
const renderers = createKwdjTypingRenderers();
const { profile, buildId } = renderers.definition.binding;
declare const element: HTMLElement, input: Uint8Array, registry_json: string, profile_options_json: string;
const options = {
  abi: 'editor-sdk/2', build_id: buildId, profile, admission: 'validate', access: 'editable',
  registry_json, profile_options_json,
} satisfies CreateEditorInputV2['options'];
mount({ element, renderers, editor: { input, options } } satisfies VanillaMountInput);
mountKwdj({ element, renderers, editor: { input, options } } satisfies VanillaMountInput);
mountEditor({ element, renderers, editor: { input, options } } satisfies MountEditorInput);
createEditor({ input, options }).context();
declare const wire: OpenOptionsV2;
function forward(c: CreateEditorOptionsV2): OpenOptionsV2 { return c.options; }
declare const dom: MountEditorOptions, vanilla: VanillaMountOptions;
forward(dom.editor).profile.extensions.push({ id: 'example', version: '1.0.0' });
forward(vanilla.editor);
// Wrappers can also derive their types from the last call signature.
declare const oldDom: Parameters<typeof mountEditor>[0], oldVanilla: Parameters<typeof mount>[0];
forward(oldDom.editor);
forward(oldVanilla.editor);
declare const full: Parameters<typeof mountKwdj>[0];
forward(full.editor);
declare const sdk: Parameters<typeof createEditor>[0], ctor: ConstructorParameters<typeof EditorController>[0];
const legacyDto: OpenOptionsV2 | import('@klenwriter/editor-sdk').OpenOptions = sdk.options;
const legacyConstructor: typeof legacyDto = ctor.options;
wire.profile.extensions.push({ id: 'example', version: '1.0.0' });
createEditor({ input, options: wire }).context();
// @ts-expect-error The renderer's profile remains immutable.
profile.extensions.push({ id: 'example', version: '1.0.0' });
// @ts-expect-error The generated wire DTO still requires a mutable extension array.
const mutable: OpenOptionsV2 = options;
// @ts-expect-error Extension versions must be strings.
const wrongExtension: CreateEditorInputV2['options'] = { ...options, profile: { ...profile, extensions: [{ id: 'example', version: 1 }] } };
// @ts-expect-error No coercion of wire_version.
const wrongProfile: CreateEditorInputV2['options'] = { ...options, profile: { ...profile, wire_version: '1' } };
// @ts-expect-error Opening requires an explicit extension list.
const missing: CreateEditorInputV2['options'] = { ...options, profile: { profile_id: 'example', profile_version: '1', codec_id: 'example', wire_version: 1 } };
`);
      writeFileSync(join(directory, 'tsconfig.json'), JSON.stringify({
        compilerOptions: { target: 'ES2022', module, moduleResolution, strict: true, exactOptionalPropertyTypes: true, noEmit: true, skipLibCheck: false },
        files: ['fixture.mts'],
      }));
      const result = spawnSync(resolve('node_modules/.bin/tsc'), ['--project', directory, '--pretty', 'false'], { encoding: 'utf8' });
      assert.equal(result.status, 0, result.stdout + result.stderr);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  });
}

test('generated V2 declarations stay separate and narrow controller requests without widening legacy options', () => {
  const directory = mkdtempSync(join(tmpdir(), 'editor-sdk-v2-types-'));
  try {
    const sdk = resolve('packages/sdk/dist/index.js').replaceAll('\\', '/');
    const dom = resolve('packages/dom/dist/index.js').replaceAll('\\', '/');
    const kwdj = resolve('packages/kwdj/dist/index.js').replaceAll('\\', '/');
    const kwdjDom = resolve('packages/kwdj/dist/dom.js').replaceAll('\\', '/');
    const source = `import { createEditor, loadSdkV2 } from ${JSON.stringify(sdk)};
import type { CreateEditorOptions, OpenOptions, OpenOptionsV2, SessionContextV2, BridgeRequest, StampDto, LoadedSdkV1, LoadedSdkV2, HostMediaPickerRequest, HostServices, KwdjMediaIntentV2 } from ${JSON.stringify(sdk)};
import { runMountedHostService } from ${JSON.stringify(dom)};
import type { MountedHostRequests } from ${JSON.stringify(dom)};
import { kwdjCommand, type KwdjVerseIndentIntentV2, type KwdjTableCaptionIntentV2, type KwdjTableInsertIntentV2, type KwdjIntentDto } from ${JSON.stringify(kwdj)};
import { runKwdjLinkDialog, runKwdjMediaPicker, runKwdjReferencePicker } from ${JSON.stringify(kwdjDom)};
const reference:import(${JSON.stringify(kwdj)}).KwdjReferenceLinkIntentV2={kind:'set_reference_link',reference_entity_id:'11111111-1111-4111-8111-111111111111'};
kwdjCommand(reference);
// @ts-expect-error A reference does not carry a host label or URL.
kwdjCommand({...reference,href:'/profile'});
// @ts-expect-error SDK1 retains its original link authoring shape.
const legacyReference:KwdjIntentDto=reference;
const indent:KwdjVerseIndentIntentV2={kind:'increase_verse_indent'};
const layout:import(${JSON.stringify(kwdj)}).KwdjParagraphLayoutIntentV2={kind:'set_paragraph_align',align:'justify'};
kwdjCommand(layout);
kwdjCommand({kind:'set_paragraph_align',align:null});
kwdjCommand({kind:'set_first_line_indent',enabled:false});
kwdjCommand({kind:'toggle_first_line_indent'});
// @ts-expect-error Default alignment must be explicit.
kwdjCommand({kind:'set_paragraph_align'});
// @ts-expect-error Paragraph alignment accepts four directions or null.
kwdjCommand({kind:'set_paragraph_align',align:'full'});
// @ts-expect-error A verse indent step is not a first-line boolean.
kwdjCommand({kind:'set_first_line_indent',enabled:1});
// @ts-expect-error A toggle takes no arguments.
kwdjCommand({kind:'toggle_first_line_indent',enabled:true});
// @ts-expect-error SDK1 retains the original transform contract.
const legacyLayout:KwdjIntentDto=layout;
declare const slash:import(${JSON.stringify(kwdj)}).KwdjAcceptSlashIntentV2;
const verse:import(${JSON.stringify(kwdj)}).KwdjVerseInsertIntentV2={kind:'insert_block',target:{kind:'verse'}};
kwdjCommand(verse);
kwdjCommand(slash);
// @ts-expect-error A new verse is distinct from the SDK1 poetry transform.
const oldVerse:KwdjIntentDto=verse;
// @ts-expect-error Slash tables use the empty template.
kwdjCommand({...slash,target:{kind:'table',headers:['A','B']}});
// @ts-expect-error Other literary kinds are read-only.
kwdjCommand({...slash,target:{kind:'literary_block',literary_kind:'letter'}});
// @ts-expect-error No arbitrary children are accepted on a new verse.
kwdjCommand({...verse,target:{kind:'verse',content:[]}});
kwdjCommand(indent);
kwdjCommand({kind:'decrease_verse_indent'});
// @ts-expect-error The direction fixes the step size.
kwdjCommand({kind:'increase_verse_indent',step:2});
// @ts-expect-error SDK1 retains its original command union.
const legacyIndent:KwdjIntentDto=indent;
void legacyIndent;
kwdjCommand({kind:'insert_block',target:{kind:'disclosure',locale:'en'}});
kwdjCommand({kind:'insert_block',target:{kind:'spoiler',locale:'ru'}});
// @ts-expect-error Host UI locales are closed.
kwdjCommand({kind:'insert_block',target:{kind:'spoiler',locale:'zz'}});
const table:KwdjTableInsertIntentV2={kind:'insert_block',target:{kind:'table',headers:['Key','Value'],caption:'Lookup'}};
kwdjCommand(table);
// A 1.5 host can derive a narrow insertion type from the command parameter.
type TableInsertion = Extract<Parameters<typeof kwdjCommand>[0], {kind:'insert_block',target:{kind:'table'}}>;
const derivedTable: TableInsertion = table;
kwdjCommand(derivedTable);
kwdjCommand({kind:'insert_block',target:{kind:'table'}});
// @ts-expect-error The template always has two columns.
kwdjCommand({kind:'insert_block',target:{kind:'table',headers:['Only one']}});
// @ts-expect-error Header contents are plain strings.
kwdjCommand({kind:'insert_block',target:{kind:'table',headers:['Key',{type:'text',text:'Value'}]}});
// @ts-expect-error The table command cannot carry an arbitrary clipboard fragment.
kwdjCommand({kind:'insert_block',target:{kind:'table',fragment_json:'{}'}});
const caption:KwdjTableCaptionIntentV2={kind:'set_table_caption',node:'table',caption:''};
kwdjCommand(caption);
kwdjCommand({...caption,caption:null});
// @ts-expect-error Removing a caption requires explicit null.
kwdjCommand({kind:'set_table_caption',node:'table'});
// @ts-expect-error Caption values are limited to strings and null.
kwdjCommand({...caption,caption:42});
// @ts-expect-error SDK1 keeps its closed set of intents.
const legacyCaption:KwdjIntentDto=caption;
void legacyCaption;
interface LegacyHostOptions extends CreateEditorOptions { hostLabel:string }
const profile={profile_id:'org.example.notes',profile_version:'1.0.0',codec_id:'org.example.notes/json',wire_version:1,extensions:[]};
const options:OpenOptionsV2={abi:'editor-sdk/2',build_id:'sha256:fixture',profile,admission:'validate',access:'editable',registry_json:'{"bound":18446744073709551615}',profile_options_json:'{"root_blocks":[],"limits":null}'};
const context:SessionContextV2={build_id:options.build_id,profile,registry_digest:'a'.repeat(64),capability_digest:'b'.repeat(64)};
const stamp:StampDto={session:'opaque',generation:'1',revision:'18446744073709551615',selection_epoch:'0',history_epoch:'0'};
const request:BridgeRequest={kind:'command',stamp,command:{id:'org.example.notes/command/set-title',payload_json:'{"title":"Я 😀"}'},history_hint:{kind:'isolated'}};
declare const module:LoadedSdkV2;
const editor=createEditor({input:new Uint8Array(),options,loader:async()=>module});
editor.submit(request);editor.context();editor.query({kind:'query_history',stamp,direction:'undo'});
// @ts-expect-error V2 common dispatcher has no profile-specific identity facts operation.
editor.submit({kind:'update_facts',stamp,identities:{media:[],references:[]}});
// @ts-expect-error Raw registry bytes must remain an opaque JSON string, never a JS numeric object.
const parsedRegistry:OpenOptionsV2={...options,registry_json:{bound:9007199254740992}};
// @ts-expect-error V2 requires explicit raw profile options.
const missing:OpenOptionsV2={abi:'editor-sdk/2',build_id:'x',profile,admission:'validate',access:'editable',registry_json:'{}'};
// @ts-expect-error Digests are exact strings, not rounded counters.
const badContext:SessionContextV2={...context,registry_digest:123};
// @ts-expect-error V2 does not silently widen legacy closed OpenOptions.
const widenedLegacy:OpenOptions={abi:'editor-sdk/1',build_id:'x',profile,admission:'validate',access:'editable',identities:{media:[],references:[]},limits:null,registry_json:'{}'};
// @ts-expect-error This operation is absent from authoritative common BridgeRequest.
const facts:BridgeRequest={kind:'update_facts',stamp,identities:{media:[],references:[]}};
declare const legacy:LoadedSdkV1;
// @ts-expect-error An injected V1-only loader is not a V2 capability.
createEditor({input:new Uint8Array(),options,loader:async()=>legacy});
// @ts-expect-error Precompiled modules have no verifiable original sealed bytes.
loadSdkV2({wasm:{} as WebAssembly.Module});
const services:HostServices={
  async pickMedia(request,{signal}) {
    if(signal.aborted)return {status:'cancelled'};
    return {status:'ok',value:{assetId:request.kind==='replace'?request.assetId:'opaque-media'}};
  },
  async mediaMetadata({assetId}) {return {status:'ok',value:{assetId,alt:'Example'}};},
  async editLink(request) {
    return request.kind==='edit'
      ? {status:'ok',value:{kind:'remove'}}
      : {status:'ok',value:{kind:'set',link:{href:'/example'}}};
  },
  async lookupReference({entityId}) {return {status:'ok',value:{entityId,label:'Example'}};},
  async pickReference({kind},{signal}) {
    return signal.aborted || kind !== 'create' ? {status:'cancelled'} : {status:'ok',value:{entityId:reference.reference_entity_id}};
  },
};
declare const mounted:MountedHostRequests;
const held = mounted.capture();
if (held.status === 'captured') mounted.status(held.request);
// @ts-expect-error Only a mounted request can be checked.
mounted.status({});
const run=runMountedHostService(mounted,{
  request:{kind:'create'},service:services.editLink!,
  command(choice){return choice.kind==='set'?{id:'set',payload_json:JSON.stringify(choice.link)}:{id:'remove',payload_json:'{}'};},
});
if(run.status==='started'){run.cancel();void run.completion;}
const media=runKwdjMediaPicker(mounted,{
  target:{kind:'replace',node:'old-node',assetId:'old-asset'},
  services:{...services,async mediaMetadata({assetId}){return {status:'ok',value:{assetId,decorative:true}};}},
});
if(media.status==='started'){media.cancel();void media.completion;}
const link=runKwdjLinkDialog(mounted,{request:{kind:'edit',current:{href:'/guide'}},services});
const picker=runKwdjReferencePicker(mounted,{services});
if(picker.status==='started'){picker.cancel();void picker.completion;}
// @ts-expect-error A URL or display label cannot authorize a reference.
runKwdjReferencePicker(mounted,{services:{async pickReference(){return {status:'ok',value:{href:'/entity'}};}}});
if(link.status==='started'){link.cancel();void link.completion;}
// @ts-expect-error A link edit must carry the existing value for the dialog.
runKwdjLinkDialog(mounted,{request:{kind:'edit'},services});
// @ts-expect-error A mounted replacement needs the original node token.
runKwdjMediaPicker(mounted,{target:{kind:'replace',assetId:'old-asset'},services});
// @ts-expect-error The closed native decorative branch cannot also carry alt text.
const invalidAccessibility:KwdjMediaIntentV2={kind:'insert_media',media_asset_id:'asset',accessibility:{kind:'decorative',alt:'Example'}};
void invalidAccessibility;
// @ts-expect-error A replacement identifies the original asset.
const noAsset:HostMediaPickerRequest={kind:'replace'};
// @ts-expect-error Reference lookup is by an existing identity, with no create flow.
void services.lookupReference!({kind:'create'},{signal:new AbortController().signal});
// @ts-expect-error Link requests require edit data or a create action.
void services.editLink!({kind:'edit'},{signal:new AbortController().signal});
void noAsset;
void [parsedRegistry,missing,badContext,widenedLegacy,facts];
`;
    writeFileSync(join(directory, 'fixture.mts'), source);
    writeFileSync(join(directory, 'tsconfig.json'), JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext', strict: true, noEmit: true, skipLibCheck: false }, files: ['fixture.mts'] }));
    const result = spawnSync(resolve('node_modules/.bin/tsc'), ['--project', join(directory, 'tsconfig.json'), '--pretty', 'false'], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
