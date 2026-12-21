// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFile,lstat,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {withReceiptOutput} from './support/human-receipt-output.mjs';
import {humanCaptureBudget,HUMAN_COMPLETE_WIRE_LIMITS as limits,completeWireCheckpointChunks} from '../scripts/accessibility-human/capture-budget.mjs';
import {createHumanReceiptSink} from '../scripts/accessibility-human/receipt-sink.mjs';
const nonce='a'.repeat(64),encoder=new TextEncoder();
const envelope=payload=>({schema:'kwe-a66-human-chunk/1',nonce,ordinal:127,kind:'observation',payload});
const row=n=>({requestJson:JSON.stringify({kind:n%2?'state':'command',text:'кириллица\n"'}),responseJson:JSON.stringify({status:'ok',n}),startedAt:n+0.125,finishedAt:n+0.5,outcome:'returned'});
const payload=wire=>({kind:'native-checkpoint',label:'original checkpoint',mountId:'a66-1',events:[{isTrusted:true,type:'keyup'}],wire,value:{state:{revision:'3'},canonical:'literal'}});
const split=wire=>completeWireCheckpointChunks(payload(wire),{nonce,checkpoint:24,firstRecord:1});
test('HC01 default remains unselected; only one explicit closed budget is admitted',()=>{assert.equal(humanCaptureBudget(undefined),null);for(const v of [null,false,8192,'human-complete-wire/2',{},''])assert.throws(()=>humanCaptureBudget(v));assert.deepEqual(humanCaptureBudget('human-complete-wire/1'),{wireRecords:8192,wireUtf8Bytes:8388608,chunkCount:128,chunkBytes:524288,totalBytes:33554432});assert.equal(Object.isFrozen(limits),true);});
test('HC02 zero rows preserve original checkpoint metadata and identify no supplemental rows',()=>{const out=split([]);assert.equal(out.length,1);assert.deepEqual(out[0].events,payload([]).events);assert.deepEqual(out[0].value,payload([]).value);assert.deepEqual(out[0].wire,[]);assert.deepEqual(out[0].wireChunks,{schema:'kwe-a66-human-wire-chunks/1',checkpoint:24,parts:0,records:0,firstRecord:null,lastRecord:null});});
test('HC03 split preserves every request/reply/timing/error field, order and exact original object',()=>{const wire=Array.from({length:8192},(_,n)=>({...row(n),responseJson:'x'.repeat(95)+(n%2?'é':'Ж'),...(n===17?{error:{name:'Original',message:'literal'}}:{})})),before=structuredClone(wire),out=split(wire),parts=out.slice(0,-1),joined=parts.flatMap(x=>x.wire);assert.ok(parts.length>1);assert.deepEqual(joined,before);joined.forEach((x,n)=>assert.equal(x,wire[n]));assert.deepEqual(wire,before);assert.equal(out.at(-1).wireChunks.records,8192);assert.equal(out.at(-1).wireChunks.lastRecord,8192);parts.forEach((x,n)=>{assert.equal(x.part,n);assert.equal(x.parts,parts.length);assert.ok(encoder.encode(JSON.stringify(envelope(x))).length<=524288);});});
test('HC04 a near-limit individual original row fits only with its complete envelope counted',()=>{const wire=[{...row(0),responseJson:'x'.repeat(520000)}],out=split(wire);assert.equal(out[0].wire[0],wire[0]);assert.ok(encoder.encode(JSON.stringify(envelope(out[0]))).length<=524288);});
test('HC05 oversized single row and checkpoint metadata refuse without truncating originals',()=>{const wire=[{...row(0),responseJson:'x'.repeat(524288)}],before=structuredClone(wire);assert.throws(()=>split(wire),/One original wire row/);assert.deepEqual(wire,before);assert.throws(()=>completeWireCheckpointChunks({...payload([]),value:{canonical:'x'.repeat(524288)}},{nonce,checkpoint:1,firstRecord:1}),/complete envelope/);});
test('HC06 exact8192 range accepted;8193, wrong nonce/checkpoint/range refuse',()=>{assert.doesNotThrow(()=>split(Array.from({length:8192},(_,n)=>row(n))));assert.throws(()=>split(Array.from({length:8193},(_,n)=>row(n))));for(const options of [{nonce:'bad',checkpoint:1,firstRecord:1},{nonce,checkpoint:25,firstRecord:1},{nonce,checkpoint:1,firstRecord:8193}])assert.throws(()=>completeWireCheckpointChunks(payload([row(0)]),options));});
function sinkFixture(t,captureBudget,run){
  return withReceiptOutput(t,async ({scratch,out,configuredOut})=>{
    const config=join(scratch,'config.json');
    const data={schema:'kwe-a66-human-sink/1',nonce,out:configuredOut,expectedBuildId:'sha256:'+'b'.repeat(64),expectedPlanSha256:'c'.repeat(64),sourcePins:Array.from({length:5},(_,i)=>({path:'/source-'+i,bytes:0,sha256:'d'.repeat(64)})),...(captureBudget===undefined?{}:{captureBudget})};
    await writeFile(config,JSON.stringify(data));
    await run({out,config});
  });
}
test('HC07 sink default retains32/512KiB/8MiB; opt-in exactly128/512KiB/32MiB',async t=>{
  for(const [id,want]of [[undefined,{chunkCount:32,chunkBytes:524288,totalBytes:8388608,depth:32,nodes:200000}],['human-complete-wire/1',{chunkCount:128,chunkBytes:524288,totalBytes:33554432,depth:32,nodes:200000}]]){
    await sinkFixture(t,id,async f=>{
      const sink=await createHumanReceiptSink(f.config);
      assert.deepEqual(sink.configuration.caps,want);
      assert.equal(sink.configuration.captureBudget,id);
    });
  }
});
test('HC08 unknown opt-in fails before any output-directory creation',t=>
  sinkFixture(t,'human-complete-wire/2',async f=>{
    await assert.rejects(createHumanReceiptSink(f.config),/Exact explicit/);
    await assert.rejects(lstat(f.out),{code:'ENOENT'});
  }));
test('HC09 browser existing-host pure budget block is byte-identical to side-effect-free Node authority',async()=>{const host=await readFile(new URL('../spikes/workspace/accessibility-host.js',import.meta.url),'utf8'),authority=await readFile(new URL('../scripts/accessibility-human/capture-budget.mjs',import.meta.url),'utf8');const begin='// BEGIN HUMAN_COMPLETE_WIRE_BUDGET_ERRATUM\n',end='// END HUMAN_COMPLETE_WIRE_BUDGET_ERRATUM\n';assert.equal(host.split(begin).length,2);assert.equal(host.split(end).length,2);assert.equal(host.split(begin)[1].split(end)[0],authority);assert.equal(authority.includes('import '),false);});
