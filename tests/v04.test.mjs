import test from 'node:test';
import assert from 'node:assert/strict';
import {createCivitai,civitaiId} from '../server/civitai.mjs';
import {createIndexer} from '../server/indexer.mjs';
import {createStore} from '../server/store.mjs';
import {createBatchManager} from '../server/batch.mjs';
import {createHandler} from '../server/handler.mjs';
import {Readable} from 'node:stream';
const source='https://civitai.com/images/123';
const item={id:123,url:'https://image.civitai.com/example.jpeg',username:'author',baseModel:'SDXL',meta:{prompt:'自然侧光，面部特写',negativePrompt:'blurry',cfgScale:7,steps:20,seed:1234,resources:[{name:'model',type:'checkpoint'}],civitaiResources:[{modelVersionId:456,type:'lora',weight:0.8}]}};
test('Civitai 公共 API 提取正负提示词、采样参数、资源与本地效果图',async()=>{
 const requests=[];
 const inspect=createCivitai(async(url,options)=>{
  requests.push({url,options});return new URL(url).hostname==='civitai.com'?Response.json({items:[item]}):new Response(Buffer.from([255,216,255,1,2,3]));
 });
 const r=await inspect(source+'?foo=123',true);
 assert.equal(r.source,source);assert.equal(r.text,item.meta.prompt);assert.equal(r.generation.negative,'blurry');assert.equal(r.generation.parameters.seed,1234);
 assert.equal(r.generation.resources[1].modelVersionId,456);assert.match(r.image,/^data:image\/jpeg;base64,/);
 assert.equal(new URL(requests[0].url).searchParams.get('imageId'),'123');assert.equal(new URL(requests[0].url).searchParams.get('withMeta'),'true');
 assert.ok(requests.every(r=>r.options.redirect==='error'&&!r.options.headers.Authorization));
});
test('Civitai 限制域名、拒绝隐藏元数据、CDN 非白名单降级且不外连',async()=>{
 for(const v of ['http://civitai.com/images/123','https://civitai.com.evil.example/images/123','https://civitai.com@localhost/images/123','https://127.0.0.1/images/123','https://civitai.com/models/123'])assert.throws(()=>civitaiId(v));
 let calls=0;
 const inspect=createCivitai(async()=>{calls++;return Response.json({items:[{...item,url:'http://localhost/private'}]});});
 const r=await inspect(source,true);assert.equal(calls,1);assert.equal(r.image,null);assert.ok(r.warning);
 const hidden=createCivitai(async()=>Response.json({items:[{id:123,meta:null}]}));await assert.rejects(hidden(source),/没有公开/);
 const wrong=createCivitai(async()=>Response.json({items:[{...item,id:124}]}));await assert.rejects(wrong(source),/没有公开/);
});
test('Civitai 下载超限或图片类型错误仍保留原始提示词',async()=>{
 const inspect=createCivitai(async url=>url.includes('/api/v1/')?Response.json({items:[item]}):new Response('html',{headers:{'content-length':String(6*1024*1024)}}));
 const r=await inspect(source,true);assert.equal(r.text,item.meta.prompt);assert.equal(r.image,null);assert.ok(r.warning);
});
test('批量图片和生成参数入库，已完成任务不再重复保存大图片',async()=>{
 const db=createStore(':memory:');
 try{
 const gen={format:'comfyui',negative:'blurry',parameters:{seed:42}},image='data:image/png;base64,AAAA';
 db.createBatch([{text:'自然光人像',generation:gen,image},'其他描述']);
 const manager=createBatchManager(db,{parse:async text=>({fragments:db.parse(text)})});
 await manager.drain();assert.equal(db.batches()[0].counts.saved,2);
 const p=db.prompts().find(p=>p.original_text==='自然光人像');assert.deepEqual(p.generation,gen);assert.equal(p.image,image);
 assert.throws(()=>db.createBatch([{text:'有内容',image:'https://example.com/image.png'}]),/图片/);
 }finally{db.close();}
});
test('自动索引分批构建、新片段补建、编辑失效重新索引',async()=>{
 const db=createStore(':memory:');let calls=0;
 const ai={status:()=>({embedding:true,indexKey:'test',batchSize:1}),embed:async texts=>{calls++;return texts.map(()=>[1,0]);}};
 const indexer=createIndexer(db,ai);
 try{
  db.add({text:'自然光。面部特写。'});await indexer.drain();
  assert.deepEqual(db.indexStatus('test'),{total:2,indexed:2});assert.equal(calls,2);
  db.add({text:'黑色短发'});await indexer.drain();assert.equal(calls,3);
  const id=db.search()[0].id;db.updateFragment(id,{tags:['测试']});assert.equal(db.indexStatus('test').indexed,2);
  await indexer.drain();assert.equal(db.indexStatus('test').indexed,3);assert.equal(calls,4);
 }finally{indexer.stop();db.close();}
});
test('自动索引故障暂停，不无限重试；手工重试恢复',async()=>{
 const db=createStore(':memory:');let calls=0,fail=true;
 const indexer=createIndexer(db,{status:()=>({embedding:true,indexKey:'test',batchSize:2}),embed:async texts=>{calls++;if(fail)throw Error('provider failed');return texts.map(()=>[1]);}});
 try{
  db.add({text:'自然光'});await assert.rejects(indexer.drain(),/provider failed/);assert.equal(indexer.status().paused,true);
  indexer.wake();await new Promise(r=>setImmediate(r));assert.equal(calls,1);
  fail=false;const result=await indexer.manual();assert.equal(result.indexed,1);assert.equal(indexer.status().paused,false);
 }finally{indexer.stop();db.close();}
});
test('自动索引与手动任务互斥，编辑期间旧向量不会写入',async()=>{
 const db=createStore(':memory:');let release;const gate=new Promise(r=>{release=r;});
 let calls=0;
 const indexer=createIndexer(db,{status:()=>({embedding:true,indexKey:'test',batchSize:1}),embed:async texts=>{if(++calls===1)await gate;return texts.map(()=>[1]);}});
 try{
  db.add({text:'自然光'});const running=indexer.drain();assert.equal(indexer.status().running,true);await assert.rejects(indexer.manual(),/正在执行/);
  db.updateFragment(db.search()[0].id,{tags:['变更']});release();await running;assert.equal(calls,2);assert.equal(db.indexStatus('test').indexed,1);
 }finally{indexer.stop();db.close();}
});
test('新导入 API 提取不入库，添加记录后触发自动索引',async()=>{
 const db=createStore(':memory:');let wakes=0,links=0;
 const handler=createHandler(db,process.cwd(),undefined,null,{wake(){wakes++;},status(){return {auto:true};}},async()=>{links++;return {text:'自然光',source};});
 async function call(url,data){
  const req=Readable.from([JSON.stringify(data)]);Object.assign(req,{method:'POST',url});
  let status,result;await handler(req,{writeHead(s){status=s;},end(v){result=JSON.parse(v);}});return {status,result};
 }
 try{
  assert.equal((await call('/api/civitai/inspect',{url:source})).result.text,'自然光');assert.equal(links,1);assert.equal(db.stats().prompts,0);
  assert.equal((await call('/api/prompts',{text:'自然光',title:'自然光'})).status,201);assert.equal(wakes,1);
 }finally{db.close();}
});

test('完整 ComfyUI 工作流保存、下载格式独立保留与备份恢复',async()=>{
 const db=createStore(':memory:'),copy=createStore(':memory:');
 const workflow={nodes:[{id:1,type:'CLIPTextEncode',widgets_values:['natural light']}],links:[]};
 const prompt={1:{class_type:'CLIPTextEncode',inputs:{text:'natural light'}}};
 try{
  const r=db.add({text:'natural light',workflow:{workflow,prompt}});
  assert.equal(db.prompts()[0].has_workflow,1);assert.equal(db.prompts()[0].has_api_workflow,1);
  assert.equal(db.prompts()[0].workflow,undefined);assert.deepEqual(db.workflow(r.id,'workflow'),workflow);
  copy.importBackup({version:1,prompts:db.prompts({includeWorkflow:true}),fragments:db.search()});
  assert.deepEqual(copy.workflow(copy.prompts()[0].id,'prompt'),prompt);
 }finally{db.close();copy.close();}
});

test('工作流下载 HTTP 接口返回 JSON 附件及不存在时的 404',async()=>{
 const db=createStore(':memory:');
 const graph={nodes:[{id:1,type:'CLIPTextEncode',widgets_values:['natural light']}],links:[]};
 const id=db.add({text:'natural light',workflow:{workflow:graph}}).id;
 try{
  const handler=createHandler(db,process.cwd());
  async function get(url){
   const req=Readable.from([]);Object.assign(req,{method:'GET',url});let status,headers,result;
   await handler(req,{writeHead(s,h){status=s;headers=h;},end(v){result=JSON.parse(v);}});return {status,headers,result};
  }
  const r=await get('/api/workflows/'+id+'/workflow');assert.equal(r.status,200);assert.deepEqual(r.result,graph);assert.match(r.headers['Content-Disposition'],/attachment/);
  assert.equal((await get('/api/workflows/'+id+'/prompt')).status,404);
  assert.deepEqual((await get('/api/export')).result.prompts[0].workflow,{workflow:graph});
 }finally{db.close();}
});
