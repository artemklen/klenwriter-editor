// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Pure codec/serialization controls, not native admission or platform clipboard evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import {kwdjClipboardCodec} from '../packages/kwdj/dist/clipboard.js';
import {serializeClipboardHtml} from '../packages/kwdj/dist/clipboard-html.js';
import {captureClipboard} from '../packages/dom/dist/clipboard-capture.js';
import {createKwdjRenderers,createKwdjTypingRenderers} from '@klenwriter/editor-kwdj/dom';
const binding={profile_id:'org.klenwriter.kwdj',profile_version:'1.0.0',codec_id:'org.klenwriter.kwdj/json',wire_version:1};
const sessionContext={build_id:'test-only-no-native-build',profile:{...binding,extensions:[]},registry_digest:'0'.repeat(64),capability_digest:'1'.repeat(64)};
const policy={allow_origin_relative:true,allowed_schemes:['https']};
const codec=()=>kwdjClipboardCodec(structuredClone(policy));
const context=(kinds=['inline','blocks'],where='prose_block')=>({formatId:'org.klenwriter.kwdj/clipboard-context/1',json:JSON.stringify({mode:'prose',insertion_context:where,allowed_fragment_kinds:kinds})});
const capture=(plain,html)=>captureClipboard({types:[...(plain===null?[]:['text/plain']),...(html===null?[]:['text/html'])],items:[],files:{length:0},getData:type=>type==='text/plain'?plain:html});
const fragment=(content,extra={})=>({format_id:'org.klenwriter.kwdj/clipboard-fragment/1',source_profile:binding,mode:'prose',kind:'blocks',content,open_start:false,open_end:false,...extra});
const encoded=(c,value)=>c.encode({fragment:{formatId:c.fragmentFormat,json:JSON.stringify(value)},text:'independent plain',sessionContext});
const t=text=>({type:'text',text}),p=(...content)=>({type:'paragraph',content});
test('CCOD01 genuine selected data and explicit native context create only one untrusted insert-fragment command',async()=>{
  const c=codec(),r=await c.decode({capture:capture('a\nb',null),nativeContext:context(),sessionContext});
  assert.equal(r.status,'candidate');assert.equal(r.command.id,'org.klenwriter.kwdj/command/insert-fragment');assert.deepEqual(r.diagnostics,[]);
  const payload=JSON.parse(r.command.payload_json);assert.deepEqual(Object.keys(payload).sort(),['fragment_json','kind']);assert.equal(payload.kind,'insert_fragment');
  assert.deepEqual(JSON.parse(payload.fragment_json),fragment([t('a'),{type:'hard_break'},t('b')],{kind:'inline'}));
  assert.equal(Object.isFrozen(c),true);assert.equal(Object.isFrozen(r.command),true);
});
test('CCOD02 closed native context and allowed kinds gate decoding before a command exists',async()=>{
  const c=codec();for(const nativeContext of[context([]),context(['blocks']),{formatId:'foreign',json:context().json},
    {formatId:c.contextFormat,json:JSON.stringify({mode:'prose',insertion_context:'prose_block',allowed_fragment_kinds:['inline'],extra:'no'})},
    {formatId:c.contextFormat,json:'x'.repeat(4097)}]){
    const r=await c.decode({capture:capture('inline',null),nativeContext,sessionContext});assert.deepEqual(r,{status:'refused',diagnostics:['clipboard.invalid_context']});
  }
});
test('CCOD03 the factory owns its explicit tightening policy instead of retaining caller arrays',async()=>{
  const own={allow_origin_relative:true,allowed_schemes:['https'],allowed_origins:['https://example.test']},c=kwdjClipboardCodec(own);
  own.allow_origin_relative=false;own.allowed_schemes.length=0;own.allowed_origins[0]='https://foreign.test';
  const r=await c.decode({capture:capture(null,'<p><a href="/safe">label</a></p>'),nativeContext:context(['blocks'],'root'),sessionContext});assert.equal(r.status,'candidate');
  assert.equal(JSON.parse(JSON.parse(r.command.payload_json).fragment_json).content[0].content[0].marks[0].attrs.href,'/safe');
  assert.throws(()=>kwdjClipboardCodec({allow_origin_relative:true,allowed_schemes:['javascript']}));
});
test('CCOD04 serialization escapes text and link attributes including CR without raw source HTML or metadata',()=>{
  const value=fragment([p({type:'text',text:'<&\r"\'😀',marks:[{type:'link',attrs:{href:'/safe?q=1&b=2',title:'"<hint>\r'}}]})]);
  assert.deepEqual(encoded(codec(),value),{status:'encoded',html:'<p><a href="/safe?q=1&amp;b=2" title="&quot;&lt;hint&gt;&#13;">&lt;&amp;&#13;&quot;&#39;😀</a></p>'});
});
test('CCOD05 rich marks hardbreak links and cross-block paragraphs roundtrip as semantic candidate data',async()=>{
  const c=codec(),value=fragment([p({type:'text',text:'strong',marks:[{type:'strong'}]},{type:'hard_break'},t('e\u0301')),p({type:'text',text:'link',marks:[{type:'link',attrs:{href:'/safe',title:'title'}}]})]);
  const e=encoded(c,value);assert.equal(e.status,'encoded');
  const r=await c.decode({capture:capture('independent',e.html),nativeContext:context(['blocks'],'root'),sessionContext});assert.equal(r.status,'candidate');
  assert.deepEqual(JSON.parse(JSON.parse(r.command.payload_json).fragment_json),value);
});
test('CCOD06 unsupported canonical semantics refuse instead of flattening or emitting media/editor authority',()=>{
  for(const value of[
    fragment([{type:'code_block',content:[t('code')]}]),fragment([{type:'media_image',attrs:{media_asset_id:'00000000-0000-4000-8000-000000000001',align:'center'}}]),
    fragment([{type:'verse',content:[{type:'verse_line',content:[t('line')]}]}],{mode:'poetry'}),
    fragment([{type:'paragraph',attrs:{align:'right'},content:[t('aligned')]}]),
    fragment([p({type:'text',text:'token',marks:[{type:'text_color',attrs:{token:'accent'}}]})]),
    fragment([p({type:'text',text:'reference',marks:[{type:'reference_link',attrs:{reference_entity_id:'00000000-0000-4000-8000-000000000001'}}]})]),
  ])assert.deepEqual(encoded(codec(),value),{status:'refused'});
});
test('CCOD07 encoder checks profile envelope grammar and URL safety without assuming a native fragment is trusted',()=>{
  for(const value of[
    fragment([p(t('x'))],{source_profile:{...binding,profile_id:'foreign'}}),fragment([p(t('x'))],{extra:'metadata'}),
    fragment([p(t('x'))],{kind:'inline',open_start:true}),fragment([{type:'text',text:'wrong root'}]),
    fragment([p({type:'text',text:'x',marks:[{type:'link',attrs:{href:'javascript:alert(1)'}}]})]),
    fragment([p({type:'text',text:'\u0000'})]),fragment([p(t('poetry-invalid'))],{mode:'poetry'}),fragment([{type:'table',content:[]}]),fragment([p({type:'text',text:'\ud800'})]),
  ])assert.equal(serializeClipboardHtml(JSON.stringify(value),binding,policy),null);
  const c=codec();assert.deepEqual(c.encode({fragment:{formatId:'foreign',json:JSON.stringify(fragment([p(t('x'))]))},text:'x',sessionContext}),{status:'refused'});
  assert.equal(serializeClipboardHtml('['.repeat(100)+'0'+']'.repeat(100),binding,policy),null);
});
test('CCOD08 declared media internal unsupported capture and wrong session never turn into a candidate',async()=>{
  const c=codec(),internal=captureClipboard({types:['text/plain','application/vnd.klenwriter.editor.fragment+json'],items:[],files:{length:0},getData(){throw Error('must not read');}});
  assert.deepEqual(await c.decode({capture:internal,nativeContext:context(),sessionContext}),{status:'refused',diagnostics:['clipboard.unsupported_semantics']});
  const media=captureClipboard({types:['text/plain','Files'],items:[],files:{length:1},getData(){return'x';}});
  assert.deepEqual(await c.decode({capture:media,nativeContext:context(),sessionContext}),{status:'refused',diagnostics:['clipboard.media_item_forbidden']});
  assert.deepEqual(await c.decode({capture:capture('x',null),nativeContext:context(),sessionContext:{...sessionContext,profile:{...binding,profile_id:'foreign'}}}),{status:'refused',diagnostics:['clipboard.invalid_context']});
});
test('CCOD09 open heading edges refuse instead of becoming closed blocks while a closed heading stays rich',()=>{
  const heading={type:'heading',attrs:{level:2},content:[t('X')]};
  for(const edges of[{open_start:true},{open_end:true},{open_start:true,open_end:true}])
    assert.deepEqual(encoded(codec(),fragment([heading],edges)),{status:'refused'});
  assert.deepEqual(encoded(codec(),fragment([heading])),{status:'encoded',html:'<h2>X</h2>'});
});
test('OSR-416 one native poetry paragraph admits exactly one literal plain line', async () => {
  const c = codec();
  const decode = (plain,html = null,kinds = ['inline']) => c.decode({
    capture:capture(plain,html),sessionContext,
    nativeContext:{formatId:c.contextFormat,json:JSON.stringify({
      mode:'poetry',insertion_context:'prose_block',allowed_fragment_kinds:kinds,
    })},
  });
  for (const value of ['X','  <br>*[x]*\t😀\u2009',' ']) {
    const result = await decode(value);
    assert.equal(result.status,'candidate');
    assert.deepEqual(result.diagnostics,[]);
    assert.deepEqual(JSON.parse(JSON.parse(result.command.payload_json).fragment_json),
      fragment([t(value)],{mode:'poetry',kind:'inline'}));
  }
  for (const args of [
    ['X',null,['blocks']], ['X',null,['inline','blocks']], ['X',null,['blocks','inline']],
    ['X','<b>X</b>'], [null,'<p>X</p>'], ['X',''], [''], ['x\0y'], ['\ud800'],
    ['\n\nX'], ['X\r'], ['X\nY'], ['X\r\nY'], ['X\u2029Y'], ['X\u2028Y'], ['X\u0085Y'],
    ['X'.repeat(524289)],
  ]) assert.equal((await decode(...args)).status,'refused');
});

test('OSR-414 the writer protects browser-sensitive whitespace without exporting CSS', async () => {
  const c = codec();
  for (const [text,html] of [
    [' ', '<pre><span> </span></pre>'],
    ['\t', '<pre><span>\t</span></pre>'],
    ['\t\u2009 ', '<pre><span>\t\u2009 </span></pre>'],
    ['\ufeff', '&#65279;'],
    ['\ufeffabc', '&#65279;abc'],
    ['\u2009', '\u2009'],
    ['\u00a0', '\u00a0'],
  ]) {
    const value = fragment([t(text)],{kind:'inline'});
    assert.deepEqual(encoded(c,value),{status:'encoded',html});
    const pasted = await c.decode({capture:capture(null,html),nativeContext:context(),sessionContext});
    assert.equal(pasted.status,'candidate');
    assert.deepEqual(JSON.parse(JSON.parse(pasted.command.payload_json).fragment_json),value);
  }
  const bold = {...t('\t'),marks:[{type:'strong'}]};
  assert.deepEqual(encoded(c,fragment([bold],{kind:'inline'})),{status:'encoded',html:'<pre><span><strong>\t</strong></span></pre>'});
  assert.deepEqual(encoded(c,fragment([p(bold)])),{status:'encoded',html:'<p><strong>\t</strong></p>'});
});

test('OSR-414 extra HTML for whitespace must fit the representation limit before writing', () => {
  const c = codec();
  for (const [prefix,extra] of [[' ', '<pre><span></span></pre>'.length], ['\ufeff','&#65279;'.length-1]]) {
    const exact = prefix + (prefix === ' ' ? ' ' : 'a').repeat(524288-extra-1);
    const encode = text => encoded(c,fragment([t(text)],{kind:'inline'}));
    assert.equal(encode(exact).html.length,524288);
    assert.deepEqual(encode(exact+exact.at(-1)),{status:'refused'});
  }
});

test('OSR-414 a protected space selection counts marks and both wrapper nodes before cut', async () => {
  const c = codec();
  const spaces = Array.from({length:4096},(_,i) => ({...t(' '),marks:[{type:i%2 ? 'strong' : 'emphasis'}]}));
  const cut = content => c.encode({
    action:'cut',text:' '.repeat(content.length),sessionContext,
    fragment:{formatId:c.fragmentFormat,json:JSON.stringify(fragment(content,{kind:'inline'}))},
  });
  const exact = spaces.slice(1);
  const result = cut(exact);
  assert.equal(result.status,'encoded');
  const restored = await c.decode({capture:capture(null,result.html),nativeContext:context(),sessionContext});
  assert.equal(restored.status,'candidate');
  assert.deepEqual(JSON.parse(JSON.parse(restored.command.payload_json).fragment_json).content,exact);
  assert.equal(cut(spaces).status,'refused');
});

test('OSR-408 rich copy drops only clipped edges around one paragraph', () => {
  const c = codec();
  const edges = {open_start:true,open_end:true};
  const encode = (blocks, text, action = 'copy', flags = edges) => c.encode({
    fragment:{formatId:c.fragmentFormat,json:JSON.stringify(fragment(blocks,flags))},
    action, text, sessionContext,
  });
  const line = p({type:'hard_break'},t(' x '),{type:'hard_break'});
  for (const [blocks, text] of [
    [[p(),line], '\n\n x \n'],
    [[line,p()], '\n x \n\n'],
    [[p(),line,p()], '\n\n x \n\n'],
  ]) {
    assert.deepEqual(encode(blocks,text), {status:'encoded',html:'<p><br> x <br></p>',copyText:'\n x \n'});
  }
  const x = p(t('x'));
  const full = {status:'encoded',html:'<p></p><p>x</p><p></p>'};
  assert.deepEqual(encode([p(),x,p()],'\nx\n','cut'),full);
  const empty = '<p><span></span></p>';
  assert.deepEqual(encode([p(),x,p()],'\nx\n','copy',{}),{status:'encoded',html:empty+'<p>x</p>'+empty});
  assert.deepEqual(encode([p(),x,p()],'x'),full);
  assert.deepEqual(encode([p(),p()],'\n'),{status:'encoded',html:'<p></p><p></p>'});
  assert.deepEqual(encode([p(),p(),p()],'\n\n'),{status:'encoded',html:'<p></p><p></p><p></p>'});
  assert.deepEqual(encode([p(),x,p(),x,p()],'\nx\n\nx\n'),{status:'encoded',html:'<p></p><p>x</p><p></p><p>x</p><p></p>'});
  assert.deepEqual(encode([{...p(),attrs:{align:'right'}},x],'\nx'),{status:'refused'});
});

test('a complete scene break has a closed HTML clipboard representation', async () => {
  const c = codec();
  const value = fragment([{type:'scene_break'}]);
  const written = encoded(c, value);
  assert.deepEqual(written, {status:'encoded',html:'<hr>'});
  for (const where of ['root', 'prose_block']) {
    const decoded = await c.decode({capture:capture('', written.html), nativeContext:context(['blocks'],where), sessionContext});
    assert.equal(decoded.status, 'candidate');
    assert.deepEqual(decoded.diagnostics, []);
    assert.deepEqual(JSON.parse(JSON.parse(decoded.command.payload_json).fragment_json), value);
  }
  assert.deepEqual(encoded(c, fragment([{type:'scene_break',attrs:{align:'center'}}])), {status:'refused'});
  assert.deepEqual(encoded(c, fragment([{type:'scene_break'}], {kind:'inline'})), {status:'refused'});
});

test('plain text pasted into the caption profile carries its negotiated 1.1.0 binding', async () => {
  const next = { ...sessionContext, profile: { ...sessionContext.profile, profile_version: '1.1.0' } };
  const result = await codec().decode({ capture: capture('Island', null), nativeContext: context(), sessionContext: next });
  assert.equal(result.status, 'candidate');
  const fragment = JSON.parse(JSON.parse(result.command.payload_json).fragment_json);
  assert.deepEqual(fragment.source_profile, { ...binding, profile_version: '1.1.0' });
});

const captionBinding = { ...binding, profile_version:'1.1.0' };
const row = { type:'table_row', content:[{type:'table_cell', content:[p(t('A'))]}] };
const tableFragment = attrs => fragment([
  {type:'table', ...(attrs === undefined ? {} : {attrs}), content:[row]},
], {source_profile:captionBinding});

test('table caption HTML escapes text and distinguishes absent, empty and verbatim captions', async () => {
  const next = { ...sessionContext, profile: captionBinding };
  for (const [attrs, markup] of [
    [undefined, ''],
    [{caption:''}, '<caption></caption>'],
    [{caption:'  <A> & "Я"\r\n😀  '}, '<caption>  &lt;A&gt; &amp; &quot;Я&quot;&#13;\n😀  </caption>'],
  ]) {
    const value = tableFragment(attrs);
    const html = serializeClipboardHtml(JSON.stringify(value), captionBinding, policy);
    assert.equal(html, `<table>${markup}<tr><td><p>A</p></td></tr></table>`);
    const result = await codec().decode({capture:capture(null,html), nativeContext:context(['blocks'],'root'), sessionContext:next});
    assert.equal(result.status, 'candidate');
    assert.deepEqual(result.diagnostics, []);
    assert.deepEqual(JSON.parse(JSON.parse(result.command.payload_json).fragment_json), value);
  }
});

test('caption conversion refuses malformed fields, repeated or rich captions and the legacy profile', async () => {
  for (const attrs of [{}, {caption:null}, {caption:7}, {caption:'A',extra:'B'}, {caption:'\u0000'}]) {
    assert.equal(serializeClipboardHtml(JSON.stringify(tableFragment(attrs)), captionBinding, policy), null);
  }
  assert.deepEqual(encoded(codec(), {...tableFragment({caption:'A'}), source_profile:binding}), {status:'refused'});
  for (const [profile, markup] of [
    [binding, '<caption>A</caption>'],
    [captionBinding, '<caption></caption><caption>B</caption>'],
    [captionBinding, '<caption><strong>A</strong></caption>'],
    [captionBinding, '<caption extra="B">A</caption>'],
    [captionBinding, '<tr><td>A</td></tr><caption>B</caption>'],
  ]) {
    const html = `<table>${markup}<tr><td>A</td></tr></table>`;
    const result = await codec().decode({capture:capture(null,html), nativeContext:context(['blocks'],'root'),
      sessionContext:{...sessionContext,profile}});
    assert.deepEqual(result, {status:'refused',diagnostics:['clipboard.unsupported_semantics']});
  }
});

test('mounted clipboard admits a captioned table only in its matching renderer profile', () => {
  const request = value => ({kind:'command', command:{id:'org.klenwriter.kwdj/command/insert-fragment',
    payload_json:JSON.stringify({kind:'insert_fragment',fragment_json:JSON.stringify(value)})}});
  for (const factory of [createKwdjRenderers, createKwdjTypingRenderers]) {
    const legacy = factory().definition.commandGate;
    const modern = factory({profileVersion:'1.1.0'}).definition.commandGate;
    const value = tableFragment({caption:''});
    assert.equal(legacy(request(value)).status, 'dom_refused');
    assert.equal(modern(request(value)), null);
    for (const invalid of [tableFragment(), tableFragment({caption:1}), {...value,source_profile:binding},
      {...value,open_start:true}, {...value,content:[row]}, {...value,content:[...value.content,p()]}]) {
      assert.equal(modern(request(invalid)).status, 'dom_refused');
    }
  }
});

test('OSR-415 opt-in needs exact inline verse context and a matching text-only projection', () => {
  const seen = [];
  const options = {confirmVerseLineCopy: info => { seen.push(info); return true; }};
  const c = kwdjClipboardCodec(policy,options);
  options.confirmVerseLineCopy = () => false;
  const verse = (extra={}) => ({formatId:c.contextFormat,json:JSON.stringify({
    mode:'poetry',insertion_context:'verse',allowed_fragment_kinds:['inline','blocks'],...extra,
  })});
  const line = (extra={}) => ({formatId:c.fragmentFormat,json:JSON.stringify(fragment([
    t('  Лес'),{...t('Шумит'),marks:[{type:'emphasis'}]},
  ],{mode:'poetry',kind:'inline',...extra}))});
  const input = {action:'copy',nativeContext:verse(),fragment:line(),text:'  ЛесШумит',sessionContext};
  assert.equal(codec().confirmPlainCopy,undefined);
  assert.deepEqual(c.encode(input),{status:'refused'});
  assert.equal(c.confirmPlainCopy(input),true);
  assert.deepEqual(seen,[{format:'text/plain',omits:['verse_line','indent','marks'],hasMarks:true}]);
  assert.ok(Object.isFrozen(seen[0]) && Object.isFrozen(seen[0].omits));
  for (const extra of [
    {action:'cut'}, {text:'ЛесШумит'}, {sessionContext:{}}, {fragment:{...line(),formatId:'foreign'}},
    {nativeContext:context()}, {nativeContext:verse({insertion_context:'prose_block'})},
    {nativeContext:verse({allowed_fragment_kinds:['blocks']})}, {nativeContext:verse({extra:true})},
    {nativeContext:{...verse(),formatId:'foreign'}}, {fragment:{...line(),json:'{'}},
    ...[{open_start:true},{open_end:true},{kind:'blocks'},{mode:'prose'},{source_profile:{}},
      {format_id:'foreign'},{privateId:42},{content:[{...t(input.text),id:'private'}]},
      {content:[{...t(input.text),marks:[{type:'reference_link',attrs:{reference_entity_id:'private'}}]}]},
      {content:[t(input.text),{type:'hard_break'}]},{content:[t(input.text),{type:'note_reference'}]},
    ].map(value=>({fragment:line(value)})),
    ...['','a\nb','a\rb','a\u2028b','a\u0000b','\ud800','\ufeffstart'].map(text=>({text,fragment:line({content:[t(text)]})})),
  ]) assert.equal(c.confirmPlainCopy({...input,...extra}),false);
  assert.equal(seen.length,1);
  for (const confirmVerseLineCopy of [()=>false,()=>1,()=>{throw Error('denied');},async()=>true,async()=>{throw Error('late');}]) {
    assert.equal(kwdjClipboardCodec(policy,{confirmVerseLineCopy}).confirmPlainCopy(input),false);
  }
  for (const invalid of [null,{confirmVerseLineCopy:true},{allowCut:true}]) {
    assert.throws(()=>kwdjClipboardCodec(policy,invalid),TypeError);
  }
});

test('OSR-345 mounted poetry paste admits only plain text and unindented lines from the decoder', () => {
  const request = value => ({kind:'command', command:{id:'org.klenwriter.kwdj/command/insert-fragment',
    payload_json:JSON.stringify({kind:'insert_fragment',fragment_json:JSON.stringify(value)})}});
  const value = (line, extra = {}) => fragment([{type:'verse',content:[line]}], {mode:'poetry', ...extra});
  const line = {type:'verse_line',content:[t('  light')]};
  for (const factory of [createKwdjRenderers, createKwdjTypingRenderers]) {
    const gate = factory().definition.commandGate;
    assert.equal(gate(request(value(line))), null);
    for (const bad of [
      value({...line,attrs:{indent:4}}),
      value({...line,content:[{...t('light'),marks:[{type:'strong'}]}]}),
      value({type:'stanza_break',attrs:{blank_lines:0}}),
      value(line, {open_start:true}),
      fragment([p(t('verse'))], {mode:'poetry'}),
      fragment([{...t('light'),marks:[{type:'strong'}]}], {mode:'poetry',kind:'inline'}),
    ]) assert.equal(gate(request(bad)).status, 'dom_refused');
  }
});
