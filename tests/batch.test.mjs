import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createStore} from '../server/store.mjs';
import {createBatchManager} from '../server/batch.mjs';
test('批量解析保存、重复跳过、失败重试，保留手工标题',async()=>{
 const store=createStore(':memory:');let fail=true,calls=0;
 const ai={parse:async text=>{calls++;if(text==='第二条'&&fail)throw Error('模拟失败');return {fragments:store.parse(text),title:'自动标题',warning:'模拟说明'};}};
 const manager=createBatchManager(store,ai);
 try{
 const id=store.createBatch([{text:'第一条',title:'手工标题'},'第二条','第一条']);
 await manager.drain();
 let job=store.batches()[0];assert.deepEqual(job.counts,{pending:0,running:0,saved:1,duplicate:1,failed:1});
 assert.equal(calls,2);assert.equal(store.prompts()[0].title,'手工标题');assert.equal(job.items[0].message,'模拟说明');
 fail=false;assert.equal(store.retryBatch(id),1);await manager.drain();
 job=store.batches()[0];assert.equal(job.counts.saved,2);assert.equal(job.items[1].attempts,2);assert.equal(store.prompts().length,2);
 assert.throws(()=>store.createBatch(['有效','']),/每条/);assert.equal(store.batches().length,1);
 }finally{store.close();}
});
test('中断中的任务重启后恢复且生成参数可备份恢复',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'atlas-batch-')),path=join(dir,'db.sqlite');
 let store=createStore(path);
 try{
 store.createBatch(['未完成任务']);store.claimBatch();store.close();store=createStore(path);
 assert.equal(store.batches()[0].counts.pending,1);
 const manager=createBatchManager(store,{parse:async text=>({fragments:store.parse(text)})});
 await manager.drain();assert.equal(store.batches()[0].counts.saved,1);
 const generation={format:'comfyui',negative:'blurry',parameters:{seed:42},models:['model']};
 store.add({text:'室外自然光',generation});assert.deepEqual(store.prompts()[0].generation,generation);
 const copy=createStore(':memory:');try{copy.importBackup({version:1,prompts:store.prompts(),fragments:store.search()});assert.deepEqual(copy.prompts().find(p=>p.original_text==='室外自然光').generation,generation);}finally{copy.close();}
 }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});
