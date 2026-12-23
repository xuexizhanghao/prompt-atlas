import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore} from '../server/store.mjs';
import {createHandler} from '../server/handler.mjs';
import {Readable} from 'node:stream';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
test('HTTP 处理器完整工作流（不占用端口）',async()=>{
 const db=createStore(':memory:');const handler=createHandler(db,resolve(root));
 async function call(method,url,body){
  const req=Readable.from(body?[JSON.stringify(body)]:[]);req.method=method;req.url=url;
  let status,headers,bytes;
  const res={writeHead(s,h){status=s;headers=h;},end(data){bytes=data;}};
  await handler(req,res);return {status,headers,data:headers['Content-Type'].includes('json')?JSON.parse(bytes):String(bytes)};
 }
 try{
  const html=await call('GET','/');assert.equal(html.status,200);assert.match(html.data,/Prompt Atlas/);
  const script=await call('GET','/app.js');assert.equal(script.status,200);
  assert.equal((await call('GET','/missing.js')).status,404);
  const text='微风吹动细碎发丝。柔和日光洒在面部。';
  const parsed=await call('POST','/api/parse',{text});assert.equal(parsed.data.length,2);
  const saved=await call('POST','/api/prompts',{text,fragments:parsed.data});assert.equal(saved.status,201);
  const found=await call('GET','/api/fragments?q='+encodeURIComponent('头发凌乱'));assert.ok(found.data.some(f=>f.category==='hair'));
  const id=found.data[0].id;
  assert.equal((await call('PATCH','/api/fragments/'+id,{favorite:true})).data.ok,true);
  assert.equal((await call('GET','/api/fragments?favorite=1')).data.length,1);
  assert.equal((await call('GET','/api/export')).data.prompts[0].original_text,text);
  assert.equal((await call('DELETE','/api/prompts/'+saved.data.id)).data.ok,true);
  assert.equal((await call('GET','/api/stats')).data.fragments,0);
 }finally{db.close();}
});
test('拒绝跨来源写操作、DNS 重绑定和非 JSON 写入',async()=>{
 const db=createStore(':memory:');const handler=createHandler(db,resolve(root));
 async function call(headers){const req=Readable.from(['{"text":"自然光"}']);Object.assign(req,{method:'POST',url:'/api/prompts',headers});let status;await handler(req,{writeHead(s){status=s;},end(){}});return status;}
 try{
  assert.equal(await call({host:'evil.example','content-type':'application/json'}),403);
  assert.equal(await call({host:'localhost:8765',origin:'https://evil.example','content-type':'application/json'}),403);
  assert.equal(await call({host:'localhost:8765','content-type':'text/plain'}),415);
  assert.equal(await call({host:'localhost:8765',origin:'http://localhost:8765','content-type':'application/json'}),201);
  assert.equal(db.stats().prompts,1);
 }finally{db.close();}
});
test('HTTP 请求按 UTF-8 字节分段读取，中文不会损坏',async()=>{
 const db=createStore(':memory:');const handler=createHandler(db,resolve(root));const raw=Buffer.from(JSON.stringify({text:'微风吹动发丝。'}));
 const req=Readable.from(Array.from(raw,b=>Buffer.from([b])));Object.assign(req,{method:'POST',url:'/api/prompts',headers:{host:'localhost:8765','content-type':'application/json'}});
 let status;try{await handler(req,{writeHead(s){status=s;},end(){}});assert.equal(status,201);assert.equal(db.prompts()[0].original_text,'微风吹动发丝。');}finally{db.close();}
});

test('批量任务与 ComfyUI 导入 API 接入',async()=>{
 const db=createStore(':memory:');let kicks=0;
 const handler=createHandler(db,resolve(root),undefined,{kick(){kicks++;}});
 async function call(method,url,body){
  const req=Readable.from(body?[JSON.stringify(body)]:[]);Object.assign(req,{method,url});
  let status,data;await handler(req,{writeHead(s){status=s;},end(v){data=JSON.parse(v);}});return {status,data};
 }
 try{
  const r=await call('POST','/api/batches',{items:['人像摄影']});assert.equal(r.status,202);assert.equal(kicks,1);
  assert.equal((await call('GET','/api/batches')).data[0].counts.pending,1);
  const item=db.claimBatch();db.failBatch(item.id,'模拟失败');
  assert.equal((await call('POST','/api/batches/'+r.data.id+'/retry',{})).data.count,1);
  const workflow={1:{class_type:'CLIPTextEncode',inputs:{text:'natural light'}},2:{class_type:'KSampler',inputs:{positive:['1',0],seed:123}}};
  const parsed=await call('POST','/api/comfy/inspect',{workflow});assert.equal(parsed.status,200);assert.equal(parsed.data.stages[0].positive,'natural light');
  assert.equal((await call('POST','/api/comfy/inspect',{workflow:{}})).status,400);
  assert.equal(db.stats().prompts,0);
 }finally{db.close();}
});
