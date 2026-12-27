// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Source-authored pure adapter expectations. No editor, native admission, browser or OS execution.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {decodeClipboard,isSafeClipboardUrl,clipboardDecodeLimits} from '../packages/kwdj/dist/clipboard-decode.js';
const binding={profile_id:'org.klenwriter.kwdj',profile_version:'1.0.0',codec_id:'org.klenwriter.kwdj/json',wire_version:1};
const policy={allow_origin_relative:true,allowed_schemes:['http','https']};
const complete=text=>({status:'complete_local',text}),absent=()=>({status:'unavailable',text:null});
const input=({plain='plain',html=null,mode='prose',context='root',media='not_observed',url_policy=policy}={})=>({
  source_profile:{...binding},mode,insertion_context:context,media,
  plain:plain===null?absent():complete(plain),html:html===null?absent():complete(html),url_policy:structuredClone(url_policy),
});
const t=text=>({type:'text',text}),p=(...content)=>({type:'paragraph',content});
const assertCandidate=(r,content,diagnostics=[])=>{assert.equal(r.status,'candidate');assert.deepEqual(r.diagnostics,diagnostics);
  assert.deepEqual(r.fragment,{format_id:'org.klenwriter.kwdj/clipboard-fragment/1',source_profile:binding,mode:'prose',kind:'blocks',content,open_start:false,open_end:false});};
const fixtures=['positive','negative'].flatMap(name=>JSON.parse(readFileSync(new URL('../contracts/kwdj/v1/fixtures/'+name+'.json',import.meta.url),'utf8')).fixtures);
const corpus=fixtures.filter(f=>/^DOC-0(?:2[89]|3[0-4])$/.test(f.id));
assert.deepEqual(corpus.map(f=>f.id),['DOC-028','DOC-029','DOC-030','DOC-031','DOC-032','DOC-033','DOC-034']);
for(const fixture of corpus)test('CDEC corpus '+fixture.id+' preserves untouched conversion literals and diagnostic precedence',async()=>{
  assert.equal(fixture.cases.length,1);const c=fixture.cases[0],s=c.input;
  const r=await decodeClipboard(input({plain:s.kind==='clipboard_plain'?s.value:s.plain_fallback??null,
    html:s.kind==='clipboard_html'?s.value:null,mode:s.profile,context:s.insertion_context,
    media:s.clipboard_items.some(k=>['image','file','blob'].includes(k))?'present':'not_observed'}));
  assert.deepEqual(r.diagnostics,c.expected.diagnostic_codes);
  if(c.expected.outcome==='accepted'){
    assert.equal(r.status,'candidate');assert.deepEqual(r.fragment.content,c.kwdj.content);assert.equal(r.fragment.mode,c.kwdj.profile);
    assert.equal(r.fragment.kind,'blocks');assert.equal(r.fragment.open_start,false);assert.equal(r.fragment.open_end,false);assert.deepEqual(r.fragment.source_profile,binding);
  }else assert.equal(r.status,'refused');
});
const metadata427 = ['clipboard.editor_metadata_ignored'];
const fallback427 = ['clipboard.rich_branch_rejected','clipboard.plain_fallback_used','clipboard.unsupported_semantics'];
const run427 = (text,...types) => ({text,type:'text',marks:types.map(type=>({type}))});
const spans427 = '<span style="font-weight:700">Клён</span> <span style="font-style:italic">и дуб</span>';
const outer427 = body => '<meta charset="utf-8"><b id="docs-internal-guid-123" style="font-weight:normal">'+body+'</b>';

test('OSR-427 a neutral bold wrapper preserves three distinct inline ranges and real paragraph boundaries', async () => {
  const expected = p(run427('Клён','strong'),t(' '),run427('и дуб','emphasis'));
  for (const [html,diagnostics] of [
    ['<b>Клён</b> <i>и дуб</i>',[]],
    ['<p class="MsoNormal"><b>Клён</b> <i>и дуб</i></p>',metadata427],
    [spans427,metadata427],
    ['<b style="font-weight:normal">'+spans427+'</b>',metadata427],
    [outer427(spans427),metadata427],
    ['<b style="color:rgb(0, 0, 0); font-family: &quot;A B&quot;; FONT-WEIGHT : 400;">'+spans427+'</b>',metadata427],
  ]) {
    for (const plain of ['Клён и дуб',null]) {
      assertCandidate(await decodeClipboard(input({html,plain})),[expected],diagnostics);
    }
  }
  const html = outer427('<p dir="ltr">'+spans427+'</p><p>Глава</p>');
  assertCandidate(await decodeClipboard(input({html,plain:null})),[expected,p(t('Глава'))],metadata427);
  const indented = html.replace('><b','>\n  <b')+'\n';
  assertCandidate(await decodeClipboard(input({html:indented,plain:null})),[expected,p(t('Глава'))],metadata427);
});

test('OSR-427 the isolated whitespace envelope applies the span mark without broadening pre support', async () => {
  const html = '<pre><span style="font-weight:700"> </span></pre>';
  assertCandidate(await decodeClipboard(input({html,plain:null})),[p(run427(' ','strong'))],metadata427);
  for (const source of ['\n'+html,html+'\n',html.replace('> </span>','>X</span>')]) {
    assert.equal((await decodeClipboard(input({html:source,plain:null}))).status,'refused');
  }
});

test('OSR-427 style resets are local and do not discard links or leak to siblings', async () => {
  const html = '<b>A<b style="font-weight:normal">B</b><span style="font-weight:bold; font-style:italic">C</span>D</b>'
    +'<i>E<span style="font-style: normal">F</span>G</i><span>H</span>'
    +'<a href="/safe"><span style="font-weight:700">I</span></a>';
  assertCandidate(await decodeClipboard(input({html,plain:null})),[p(
    run427('A','strong'),t('B'),run427('C','strong','emphasis'),run427('D','strong'),
    run427('E','emphasis'),t('F'),run427('G','emphasis'),t('H'),
    {type:'text',text:'I',marks:[{type:'strong'},{type:'link',attrs:{href:'/safe'}}]},
  )],metadata427);
  const inert = '<span style="font-family: &quot;X;font-weight:700;Y&quot;; background:url(x;font-style:italic;y)">X</span>';
  assertCandidate(await decodeClipboard(input({html:inert,plain:null})),[p(t('X'))],metadata427);
});

test('OSR-427 unsupported formatting uses only an independent plain source or refuses', async () => {
  for (const html of [
    '<b style="font-weight:var(--style)">other</b>',
    '<b style="font-weight:normal;font-weight:bold">other</b>',
    '<span style="font-style:oblique">other</span>',
    '<b style="font:inherit">other</b>',
    '<b style="font-weight:normal!important">other</b>',
    '<b style="font-weight:normal;/* font-weight:bold */">other</b>',
    '<span style="font-weight:\u00a0700">other</span>',
    '<b style="font-weight:normal"><p>one</p>\u2009<p>two</p></b>',
    '\u2009'+outer427('<p>one</p>'),
    outer427('<p>one</p>')+'<br>',
    '<span style="font-weight:normal; color:rgb(1,2">other</span>',
    '<b style="font-weight:normal; font-family:&quot;unclosed">other</b>',
    '<code><span style="font-weight:700">other</span></code>',
    '<b><p>other</p></b>',
    '<p class="MsoNormal"><b>other</b><o:p></o:p></p>',
  ]) {
    assertCandidate(await decodeClipboard(input({html,plain:'source'})),[p(t('source'))],fallback427);
    assert.deepEqual(await decodeClipboard(input({html,plain:null})),
      {status:'refused',diagnostics:['clipboard.unsupported_semantics']},html);
  }
});

test('OSR-427 styles never relax the HTML pre-scan, URL policy or parser limits', async () => {
  const styled = '<span style="font-weight:700">link</span>';
  const html = outer427('<a href="http://example.test/">'+styled+'</a>');
  const url_policy = {allow_origin_relative:false,allowed_schemes:['https']};
  assertCandidate(await decodeClipboard(input({html,url_policy,plain:'label'})),[p(t('label'))],
    ['clipboard.rich_branch_rejected','clipboard.plain_fallback_used','clipboard.unsafe_url_rejected']);
  assert.deepEqual(await decodeClipboard(input({html:outer427(styled+'<img src="https://example.test/i">')})),
    {status:'refused',diagnostics:['clipboard.media_item_forbidden','clipboard.remote_image_forbidden']});
  assert.deepEqual(await decodeClipboard(input({html:outer427('<span style="'+'x'.repeat(8193)+'">x</span>')})),
    {status:'refused',diagnostics:['clipboard.invalid_input']});
});

test('CDEC08 plain CRLF and punctuation stay literal without typography NFC or Markdown interpretation',async()=>{
  const r=await decodeClipboard(input({plain:'# A\r\ne\u0301 **b**\r\n\r\n[x](y) <p>\u00a0😀'}));
  assertCandidate(r,[p(t('# A'),{type:'hard_break'},t('e\u0301 **b**')),p(t('[x](y) <p>\u00a0😀'))]);
});
test('CDEC09 actual prose context selects inline or open paragraph edges without inventing heading attrs',async()=>{
  const single=await decodeClipboard(input({plain:'a\nb',context:'prose_block'}));assert.equal(single.status,'candidate');
  assert.equal(single.fragment.kind,'inline');assert.deepEqual(single.fragment.content,[t('a'),{type:'hard_break'},t('b')]);assert.equal(single.fragment.open_start,false);assert.equal(single.fragment.open_end,false);
  const multi=await decodeClipboard(input({plain:'a\n\nb',context:'prose_block'}));assert.equal(multi.status,'candidate');assert.equal(multi.fragment.kind,'blocks');
  assert.deepEqual(multi.fragment.content,[p(t('a')),p(t('b'))]);assert.equal(multi.fragment.open_start,true);assert.equal(multi.fragment.open_end,true);
  const heading=await decodeClipboard(input({html:'<h2>Title</h2>',context:'prose_block'}));assert.equal(heading.status,'candidate');assert.equal(heading.fragment.kind,'blocks');assert.equal(heading.fragment.open_start,false);assert.equal(heading.fragment.open_end,false);
});
test('CDEC10 explicit poetry root and verse contexts preserve source stanza counts and mode',async()=>{
  const content=[{type:'verse',content:[{type:'verse_line',content:[t('a')]},{type:'stanza_break',attrs:{blank_lines:2}},{type:'verse_line',content:[t('b')]}]}];
  for(const context of['root','verse']){const r=await decodeClipboard(input({plain:'\n\na\r\n\r\n\r\nb\n\n',mode:'poetry',context}));assert.equal(r.status,'candidate');assert.equal(r.fragment.mode,'poetry');assert.deepEqual(r.fragment.content,content);assert.equal(r.fragment.open_start,false);assert.equal(r.fragment.open_end,false);}
  for(const [mode,context]of[['prose','verse'],['poetry','prose_block']])assert.deepEqual(await decodeClipboard(input({mode,context})),{status:'refused',diagnostics:['clipboard.invalid_context']});
});
test('CDEC11 fully inspected unsupported rich content can use only independent complete plain with causal diagnostics',async()=>{
  const r=await decodeClipboard(input({html:'<ruby>x<rt>annotation</rt></ruby><p onclick="bad()">x</p>',plain:'literal **x**'}));
  assertCandidate(r,[p(t('literal **x**'))],['clipboard.rich_branch_rejected','clipboard.plain_fallback_used','clipboard.unsupported_semantics']);
  const poetry=await decodeClipboard(input({html:'<p>line</p>',plain:'a\nb',mode:'poetry',context:'verse'}));assert.equal(poetry.status,'candidate');assert.equal(poetry.fragment.content[0].type,'verse');assert.deepEqual(poetry.diagnostics,['clipboard.rich_branch_rejected','clipboard.plain_fallback_used','clipboard.unsupported_semantics']);
});
test('CDEC12 incomplete or unread representation and unknown media cannot authorize plain fallback',async()=>{
  for(const format of['plain','html'])for(const status of['oversize_not_retained','unread_due_limit','read_failed']){
    const value=input({html:'<ruby>x</ruby>'});value[format]={status,text:null};assert.deepEqual(await decodeClipboard(value),{status:'refused',diagnostics:['clipboard.invalid_input']});
  }
  assert.deepEqual(await decodeClipboard(input({media:'unknown',html:'<p>rich</p>'})),{status:'refused',diagnostics:['clipboard.invalid_input']});
  assert.deepEqual(await decodeClipboard(input({html:'<p>'+ 'x'.repeat(524289)+'</p>'})),{status:'refused',diagnostics:['clipboard.invalid_input']});
});
test('CDEC13 media pre-scan inspects after unsupported siblings and forbids all fallback',async()=>{
  for(const html of['<ruby>x</ruby><img src="https://example.test/a">','<img src="https://example.test/a"><ruby>x</ruby>']){
    assert.deepEqual(await decodeClipboard(input({html,plain:'safe independent'})),{status:'refused',diagnostics:['clipboard.media_item_forbidden','clipboard.remote_image_forbidden']});
  }
  assert.deepEqual(await decodeClipboard(input({media:'present',plain:'not a media fallback'})),{status:'refused',diagnostics:['clipboard.media_item_forbidden']});
});
test('CDEC14 URL checks preserve bytes and allow hosts only to tighten native-safe subset',async()=>{
  for(const href of['/safe?q=1#x','https://example.test/a?b=1#c','http://example.test'])assert.equal(isSafeClipboardUrl(href,policy),true,href);
  for(const href of['javascript:alert(1)','data:text/html,x','//foreign.test/a','/a/../b','/a/%2E%2e/b','https://u:p@example.test/','https://@example.test/','https://example.test/a/./b','https://example.test/\u000a','https://example.test/a\\b'])assert.equal(isSafeClipboardUrl(href,policy),false,href);
  const tighter={allow_origin_relative:false,allowed_schemes:['https'],allowed_origins:['https://example.test']};
  assert.equal(isSafeClipboardUrl('/safe',tighter),false);assert.equal(isSafeClipboardUrl('http://example.test',tighter),false);assert.equal(isSafeClipboardUrl('https://foreign.test/',tighter),false);assert.equal(isSafeClipboardUrl('https://example.test/a',tighter),true);
  const r=await decodeClipboard(input({html:'<p><a href="https://foreign.test/">visible</a></p>',plain:'visible',url_policy:tighter}));
  assertCandidate(r,[p(t('visible'))],['clipboard.rich_branch_rejected','clipboard.plain_fallback_used','clipboard.unsafe_url_rejected']);
});
test('CDEC15 safe marks link title hard breaks and ordered/table spans remain ID-free semantic data',async()=>{
  const r=await decodeClipboard(input({plain:null,html:'<p><em><strong>A</strong></em><br><a href="/x" title="hint">B</a></p><ol start="3"><li>C</li></ol><table><tr><th colspan="2" rowspan="1">D</th></tr></table>'}));
  assertCandidate(r,[p({type:'text',text:'A',marks:[{type:'strong'},{type:'emphasis'}]},{type:'hard_break'},{type:'text',text:'B',marks:[{type:'link',attrs:{href:'/x',title:'hint'}}]}),
    {type:'ordered_list',attrs:{start:3},content:[{type:'list_item',content:[p(t('C'))]}]},
    {type:'table',content:[{type:'table_row',content:[{type:'table_header',attrs:{colspan:2},content:[p(t('D'))]}]}]}]);
  assert.equal(JSON.stringify(r).includes('node_id'),false);
});
test('CDEC16 unknown blocks bad numeric structure and incompatible marks never silently flatten',async()=>{
  for(const html of['<aside>important</aside>','<p><constructor>x</constructor></p>','<ol start="no"><li>x</li></ol>','<table><tr><td colspan="0">x</td></tr></table>','<p><code><strong>x</strong></code></p>','<p><sup><sub>x</sub></sup></p>']){
    const r=await decodeClipboard(input({plain:null,html}));assert.deepEqual(r,{status:'refused',diagnostics:['clipboard.unsupported_semantics']},html);
  }
});
test('CDEC17 parser or output limit refuses without converting a plain fallback',async()=>{
  assert.equal(clipboardDecodeLimits.nodes,8192);
  const exact=await decodeClipboard(input({plain:'x\n\n'.repeat(4096)}));assert.equal(exact.status,'candidate');assert.equal(exact.fragment.content.length,4096);
  const over=await decodeClipboard(input({plain:'x\n\n'.repeat(4097)}));assert.deepEqual(over,{status:'refused',diagnostics:['clipboard.invalid_input']});
  const deep=await decodeClipboard(input({plain:'do not fallback',html:'<div>'.repeat(80)+'text'+'</div>'.repeat(80)}));assert.deepEqual(deep,{status:'refused',diagnostics:['clipboard.invalid_input']});
});
test('CDEC18 empty versus invalid scalar strings remain distinct without replacing source text',async()=>{
  assert.deepEqual(await decodeClipboard(input({plain:''})),{status:'refused',diagnostics:['clipboard.empty_payload']});
  assert.deepEqual(await decodeClipboard(input({plain:'\ud800'})),{status:'refused',diagnostics:['clipboard.invalid_input']});
  assert.deepEqual(await decodeClipboard(input({plain:null,html:''})),{status:'refused',diagnostics:['clipboard.empty_payload']});
});
test('OSR-408 a single explicit blank block differs from an empty clipboard at a prose caret', async () => {
  for (const plain of [null, '']) {
    assertCandidate(await decodeClipboard(input({context:'prose_block',html:'<p></p>\n',plain})), [p()]);
    assertCandidate(await decodeClipboard(input({context:'prose_block',html:'<p><span></span></p>',plain})), [p()]);
  }
  for (const [html,plain] of [['',''], ['<!--empty-->',''], ['<p></p>','missing text']]) {
    assert.deepEqual(await decodeClipboard(input({context:'prose_block',html,plain})),
      {status:'refused',diagnostics:['clipboard.empty_payload']});
  }
});
test('OSR-408 a closed blank edge keeps the whole range distinct from a cut', async () => {
  const blank = '<p><span></span></p>', x = '<p>x</p>';
  const decode = html => decodeClipboard(input({context:'prose_block',html,plain:null}));
  assertCandidate(await decode(blank+x), [p(),p(t('x'))]);
  assertCandidate(await decode(x+blank), [p(t('x')),p()]);
  for (const edge of ['<p></p>','<p><span>x</span></p>','<p><br></p>']) {
    const result = await decode(edge+x+edge);
    assert.equal(result.fragment.open_start,true);
    assert.equal(result.fragment.open_end,true);
  }
});
test('OSR-381 standalone HTML spaces are text even when plain is absent or differs', async () => {
  for (const plain of [null, 'other text']) {
    for (const spaces of ['\u00a0', '\u202f', ' ', ' \u00a0\u202f ']) {
      assertCandidate(await decodeClipboard(input({html:spaces, plain})), [p(t(spaces))]);
    }
    const html = '<meta charset="utf-8"><!--StartFragment-->&nbsp;&#8239; <!--EndFragment-->';
    assertCandidate(await decodeClipboard(input({html, plain})), [p(t('\u00a0\u202f '))], ['clipboard.editor_metadata_ignored']);
  }
});

test('OSR-381 HTML indentation stays outside the text and independent plain cannot bypass a refusal', async () => {
  for (const gap of [' ', '\r\n  ', '\n\t']) {
    const html = gap + '<p>A</p>' + gap + '<p>B</p>' + gap;
    assertCandidate(await decodeClipboard(input({html})), [p(t('A')), p(t('B'))]);
  }
  for (const html of ['', '\n  ', '<!--empty-->']) {
    assert.deepEqual(await decodeClipboard(input({html, plain:'\u00a0'})),
      {status:'refused', diagnostics:['clipboard.empty_payload']});
  }
  for (const source of [{html:'\u00a0', media:'present'}, {html:'\u00a0<img>'}]) {
    assert.deepEqual(await decodeClipboard(input({...source, plain:'\u00a0'})),
      {status:'refused', diagnostics:['clipboard.media_item_forbidden']});
  }
});

test('OSR-414 standalone horizontal spaces, TAB and FEFF survive rich decoding verbatim', async () => {
  const characters = ' \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u202f\u205f\u3000\t\ufeff';
  for (const value of [...characters,characters]) {
    for (const plain of [null,'different']) {
      assertCandidate(await decodeClipboard(input({html:value,plain})), [p(t(value))]);
      const marked = await decodeClipboard(input({html:'<em>'+value+'</em>',plain}));
      assertCandidate(marked, [p({...t(value),marks:[{type:'emphasis'}]})]);
    }
  }
  const html = '<meta charset="utf-8"><!--StartFragment-->&thinsp;&#9;&#xFEFF;<!--EndFragment-->';
  assertCandidate(await decodeClipboard(input({html,plain:null})), [p(t('\u2009\t\ufeff'))], ['clipboard.editor_metadata_ignored']);
});

test('OSR-414 indentation around external blocks and line separators stay out of the fragment', async () => {
  for (const gap of ['\u2009','\t','\ufeff','\u3000\t\u2003','\r\n\t']) {
    const blocks = gap + '<p>A</p>' + gap + '<p>B</p>' + gap;
    for (const html of [blocks, '<div>'+blocks+'</div>']) {
      assertCandidate(await decodeClipboard(input({html})), [p(t('A')),p(t('B'))]);
    }
  }
  assertCandidate(await decodeClipboard(input({html:'<b>A</b>\u2009<i>B</i>'})),
    [p({...t('A'),marks:[{type:'strong'}]},t('\u2009'),{...t('B'),marks:[{type:'emphasis'}]})]);
  for (const html of ['\n','\t\n  ','\u2028','\u2029','\r\n\u2009','\f']) {
    assert.deepEqual(await decodeClipboard(input({html,plain:'untouched'})),
      {status:'refused',diagnostics:['clipboard.empty_payload']});
  }
});

test('OSR-414 only the isolated horizontal whitespace envelope can use pre', async () => {
  const html = '<pre style="color:black"><span><strong>\t</strong> </span></pre>';
  assertCandidate(await decodeClipboard(input({html,plain:null})),
    [p({...t('\t'),marks:[{type:'strong'}]},t(' '))],['clipboard.editor_metadata_ignored']);
  for (const source of [
    '<pre> </pre>', '<pre><span>code</span></pre>', '<pre><span> \n </span></pre>',
    '<pre><span>\u2009</span></pre>',
    '<pre><span><br></span></pre>', '<pre><span></span></pre>',
    '<div><pre><span> </span></pre></div>', html+'<p>ordinary</p>', '<p>ordinary</p>'+html,
    '<pre onclick="ignored"><span> </span></pre>', '<pre><span><script> </script></span></pre>',
    '<pre><span><a href="javascript:noop"> </a></span></pre>',
  ]) {
    const result = await decodeClipboard(input({html:source,plain:null}));
    assert.equal(result.status,'refused',source);
  }
  const media = '<pre><span>\t<img></span></pre>';
  assert.deepEqual(await decodeClipboard(input({html:media,plain:'x'})),
    {status:'refused',diagnostics:['clipboard.media_item_forbidden']});
});

test('CDEC19 rich conversion owns immutable context policy and strings across the parser import yield',async()=>{
  const value=input({html:'<p><a href="/safe">kept</a></p>',plain:'original'}),promise=decodeClipboard(value);
  value.source_profile.profile_id='foreign';value.mode='poetry';value.url_policy.allow_origin_relative=false;value.html.text='<img src="https://foreign.test/">';
  const r=await promise;assertCandidate(r,[p({type:'text',text:'kept',marks:[{type:'link',attrs:{href:'/safe'}}]})]);
  const frozen=v=>{if(v&&typeof v==='object'){assert.equal(Object.isFrozen(v),true);for(const item of Object.values(v))frozen(item);}};frozen(r);
});
test('CDEC20 closed request rejects accessors extra keys and an attempted widening URL policy',async()=>{
  let calls=0;const value=input();Object.defineProperty(value,'plain',{get(){calls++;throw Error('not data');}});
  assert.deepEqual(await decodeClipboard(value),{status:'refused',diagnostics:['clipboard.invalid_input']});assert.equal(calls,0);
  assert.deepEqual(await decodeClipboard({...input(),profile:'inferred'}),{status:'refused',diagnostics:['clipboard.invalid_input']});
  assert.deepEqual(await decodeClipboard(input({url_policy:{allow_origin_relative:true,allowed_schemes:['javascript']}})),{status:'refused',diagnostics:['clipboard.invalid_input']});
});
test('CDEC21 inert root UTF-8 declaration preserves literal rich marks breaks and absolute links',async()=>{
  const rich='<p><strong>A</strong><br><a href="https://example.test/owned?q=1#x" title="literal">B</a></p><p>Tail</p>';
  for(const charset of['utf-8','UTF-8','uTf-8']){
    const declaration='<meta charset="'+charset+'">';
    for(const html of[declaration+rich,declaration+'<html><head></head><body>'+rich+'</body></html>']){
      const r=await decodeClipboard(input({html,plain:'independent fallback must not replace rich'}));
      assertCandidate(r,[p({type:'text',text:'A',marks:[{type:'strong'}]},{type:'hard_break'},
        {type:'text',text:'B',marks:[{type:'link',attrs:{href:'https://example.test/owned?q=1#x',title:'literal'}}]}),p(t('Tail'))],
        ['clipboard.editor_metadata_ignored']);
    }
  }
});
test('CDEC22 other meta attributes charsets and nested declarations retain rich refusal and explicit fallback',async()=>{
  for(const html of[
    '<meta charset="utf-8" id="extra"><p>rich</p>',
    '<meta http-equiv="content-type" content="text/html; charset=utf-8"><p>rich</p>',
    '<meta charset="iso-8859-1"><p>rich</p>',
    '<meta charset="utf8"><p>rich</p>',
    '<meta charset=" utf-8 "><p>rich</p>',
    '<meta charset="utf-8&#10;"><p>rich</p>',
    '<meta xml:charset="utf-8"><p>rich</p>',
    '<div><meta charset="utf-8"><p>rich</p></div>',
    '<p><meta charset="utf-8">rich</p>',
  ]){
    assert.deepEqual(await decodeClipboard(input({html,plain:null})),{status:'refused',diagnostics:['clipboard.unsupported_semantics']},html);
    assertCandidate(await decodeClipboard(input({html,plain:'independent plain'})),[p(t('independent plain'))],
      ['clipboard.rich_branch_rejected','clipboard.plain_fallback_used','clipboard.unsupported_semantics']);
  }
});
test('CDEC23 allowed and rejected declarations never bypass complete media prescan or authorize media fallback',async()=>{
  for(const html of[
    '<meta charset="utf-8"><p>rich</p><img src="https://example.test/image">',
    '<img src="https://example.test/image"><meta charset="utf-8"><p>rich</p>',
    '<meta charset="utf-8"><ruby>x</ruby><img src="https://example.test/image">',
    '<meta charset="utf-8" id="extra"><img src="https://example.test/image">',
  ])assert.deepEqual(await decodeClipboard(input({html,plain:'independent plain'})),
    {status:'refused',diagnostics:['clipboard.media_item_forbidden','clipboard.remote_image_forbidden']},html);
  assert.deepEqual(await decodeClipboard(input({html:'<meta charset="utf-8"><p>rich</p>',media:'present'})),
    {status:'refused',diagnostics:['clipboard.media_item_forbidden']});
});
test('CDEC24 inert declaration does not relax active content URL or source and node limits',async()=>{
  for(const html of['<form><p>rich</p></form>','<p onclick="bad()">rich</p>']){
    assert.deepEqual(await decodeClipboard(input({html:'<meta charset="utf-8">'+html,plain:null})),
      {status:'refused',diagnostics:['clipboard.unsupported_semantics']});
  }
  assert.deepEqual(await decodeClipboard(input({html:'<meta charset="utf-8"><p><a href="javascript:bad()">rich</a></p>',plain:null})),
    {status:'refused',diagnostics:['clipboard.unsafe_url_rejected']});
  for(const html of['<meta charset="utf-8">'+'x'.repeat(524289),'<meta charset="utf-8">'.repeat(8193)]){
    assert.deepEqual(await decodeClipboard(input({html,plain:'not a limit fallback'})),
      {status:'refused',diagnostics:['clipboard.invalid_input']});
  }
});
