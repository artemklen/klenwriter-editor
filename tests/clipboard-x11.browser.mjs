// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Opt-in Linux control. Never use the normal desktop clipboard.
import {execFileSync} from 'node:child_process';
import {test,expect} from '@playwright/test';

const paragraph = value => ({type:'paragraph',content:value ? [{type:'text',text:value}] : []});
const documentOf = (...lines) => ({
  schema:'klenwriter.document',schema_version:1,profile:'prose',content:lines.map(paragraph),
});
const call = (page,method,...args) => page.evaluate(
  ({method,args}) => window.clipboardHost[method](...args), {method,args});

test.beforeEach(async ({page}) => {
  expect(process.platform).toBe('linux');
  expect(process.env.DISPLAY).toMatch(/^:\d+$/);
  expect(process.env.XAUTHORITY).toMatch(/\/xvfb-run\.[^/]+\/Xauthority$/);
  expect(process.env.WAYLAND_DISPLAY).toBeFalsy();
  await page.goto('/clipboard');
  await page.waitForFunction(() => window.clipboardHostReady);
});

function writeExternal(value) {
  execFileSync('xclip',['-selection','clipboard','-i'],{
    input:value,stdio:['pipe','ignore','ignore'],timeout:5000,
  });
}

async function paste(page,id) {
  // No extra getData call on the editor event. Observe the owner's receipt.
  await page.keyboard.press('Control+v');
  await page.waitForFunction(id => window.clipboardHost.asyncState(id).pasteResults === 1,id);
  const after = await call(page,'inspect',id);
  expect(after.trustedEvents.filter(e => e.type === 'paste').map(e => e.isTrusted)).toEqual([true]);
  return after;
}

for (const value of ['Блок','Hello','А\n\nБ']) {
  test('OSR-429 external xclip to textarea and mounted empty paragraph '+JSON.stringify(value), async ({page,browserName}) => {
    await page.evaluate(() => {
      const control = document.createElement('textarea');
      control.id = 'xclip-control';
      document.body.append(control);
      control.addEventListener('paste',event => {
        const data = event.clipboardData;
        window.controlPaste = {trusted:event.isTrusted,plain:data.getData('text/plain'),
          counts:{types:data.types.length,items:data.items.length,files:data.files.length}};
      },{once:true});
    });
    writeExternal(value);
    const textarea = page.locator('#xclip-control');
    await textarea.press('Control+v');
    await expect(textarea).toHaveValue(value);
    const counts = browserName === 'webkit' ? {types:0,items:0,files:0} : {types:1,items:1,files:0};
    expect(await page.evaluate(() => window.controlPaste)).toEqual({trusted:true,plain:value,counts});

    const {id} = await call(page,'mount',{writer:'platform',source:documentOf('')});
    const caret = {kind:'child',path:[0],index:0}, point = {path:[0],offset:0};
    await call(page,'select',id,{anchor:caret,focus:caret},{anchor:point,focus:point});
    const before = await call(page,'inspect',id);
    const after = await paste(page,id);
    expect(after.pasteResults[0]).toMatchObject({status:'inserted',recovery:'none'});
    expect(after.capturedInputs).toHaveLength(1);
    expect(after.capturedInputs[0]).toMatchObject({
      metadata:{status:'complete',counts,media:'not_observed',internalFragment:'not_observed'},
      representations:{
        'text/plain':{availability:counts.types ? 'declared' : 'not_declared',status:'complete_local',readAttempted:true,text:value},
        'text/html':{readAttempted:false},
      },
    });
    expect(JSON.parse(after.canonical)).toEqual(documentOf(...value.split('\n\n')));
    expect(after.state.history.undo_entries).toBe('1');
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await call(page,'inspect',id)).canonical).toBe(before.canonical);
    const restored = await call(page,'inspect',id);
    expect(restored.state.selection).toEqual(before.state.selection);
    expect(restored.state.history).toMatchObject({undo_entries:'0',redo_entries:'1'});
    await call(page,'dispose',id);
  });
}

test('OSR-429 an empty xclip return cannot erase a selected range', async ({page,browserName}) => {
  writeExternal('');
  const {id} = await call(page,'mount',{writer:'platform',source:documentOf('ДоПосле')});
  const point = offset => ({kind:'text',path:[0,0],offset});
  const dom = offset => ({path:[0,0,0],offset});
  await call(page,'select',id,{anchor:point(2),focus:point(0)},{anchor:dom(2),focus:dom(0)});
  const before = await call(page,'inspect',id);
  const after = await paste(page,id);
  expect(after.pasteResults[0]).toMatchObject({status:'refused',recovery:'retained'});
  expect(after.canonical).toBe(before.canonical);
  expect(after.state).toEqual(before.state);
  expect(after.raw).toEqual(before.raw);
  const recovery = await call(page,'takeRecovery',id);
  expect(recovery.capture.retainedUtf16Units).toBe(0);
  const plain = recovery.capture.representations['text/plain'];
  if (browserName === 'webkit') {
    expect(recovery.reason).toBe('no_selected_format');
    expect(plain).toEqual({status:'unavailable',availability:'not_declared',readAttempted:true,text:null,utf16Units:0});
  } else {
    expect(recovery.diagnostics).toEqual(['clipboard.empty_payload']);
    expect(plain).toEqual({status:'complete_local',availability:'declared',readAttempted:true,text:'',utf16Units:0});
  }
  await call(page,'dispose',id);
});
