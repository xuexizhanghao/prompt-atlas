import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {createStore} from '../server/store.mjs';
import {createCollector} from '../server/collector.mjs';
import {createHandler} from '../server/handler.mjs';

test('采集任务列表：多个任务同时运行、可单独停止、超过并发上限被拒绝',async()=>{
 const root=await mkdtemp(join(tmpdir(),'atlas-task-list-')),store=createStore(':memory:');
 let inFlight=0,peak=0;
 const manager=createCollector(store,root,{delay:0,maxConcurrent:3,fetcher:async(u,o)=>{
  inFlight++;peak=Math.max(peak,inFlight);
  try{await sleep(40);o?.signal?.throwIfAborted();return Response.json({items:[],metadata:{}});}finally{inFlight--;}
 }});
 try{
  const a=manager.start({limit:1}),b=manager.start({limit:2}),c=manager.start({limit:3});
  assert.equal(new Set([a.id,b.id,c.id]).size,3);
  assert.throws(()=>manager.start({limit:1}),/上限/);
  assert.equal(manager.list().length,3);assert.equal(manager.list()[0].id,c.id);
  manager.cancel(b.id);
  assert.throws(()=>manager.cancel('missing'),/不存在/);
  for(let i=0;i<400&&manager.active();i++)await sleep(5);
  const jobs=Object.fromEntries(manager.list().map(j=>[j.id,j]));
  assert.equal(jobs[b.id].state,'cancelled');
  assert.notEqual(jobs[a.id].state,'cancelled');assert.notEqual(jobs[c.id].state,'cancelled');
  assert.ok(peak>=2,'tasks overlapped, peak='+peak);
  // a slot is free again once tasks finish
  assert.equal(manager.start({limit:1}).state,'running');
 }finally{await manager.stop();store.close();await rm(root,{recursive:true,force:true});}
});

test('采集任务列表接口：POST 不再因已有任务返回 409，GET /api/collections 返回全部任务',async()=>{
 const root=await mkdtemp(join(tmpdir(),'atlas-task-api-')),store=createStore(':memory:');
 const manager=createCollector(store,root,{delay:0,fetcher:async()=>{await sleep(30);return Response.json({items:[],metadata:{}});}});
 const handler=createHandler(store,process.cwd(),undefined,null,null,undefined,undefined,manager);
 const call=async(method,path,body)=>{
  const chunks=body?[Buffer.from(JSON.stringify(body))]:[];
  const req=Object.assign((async function*(){yield* chunks;})(),{method,url:path,headers:{host:'localhost','content-type':'application/json'}});
  let status,payload;const res={writeHead(s){status=s;},end(d){payload=d;},setHeader(){}};
  await handler(req,res);return {status,body:JSON.parse(String(payload))};
 };
 try{
  const one=await call('POST','/api/collection',{limit:1}),two=await call('POST','/api/collection',{provider:'zzai',limit:1});
  assert.equal(one.status,202);assert.equal(two.status,202);
  const list=await call('GET','/api/collections');assert.equal(list.body.length,2);
  const cancelled=await call('POST','/api/collection/cancel',{id:one.body.id});assert.equal(cancelled.status,200);assert.equal(cancelled.body.length,2);
 }finally{await manager.stop();store.close();await rm(root,{recursive:true,force:true});}
});
