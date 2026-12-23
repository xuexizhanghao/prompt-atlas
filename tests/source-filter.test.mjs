import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createStore} from '../server/store.mjs';
import {createHandler} from '../server/handler.mjs';
import {embeddingText} from '../server/search.mjs';
import {sourceKind} from '../server/sources.mjs';
test('来源分类精确域名，来源和片段分类可同时筛选',()=>{
 const db=createStore(':memory:');try{
  db.add({text:'柔和的自然侧光。人像摄影。',source:'https://civitai.com/images/10'});
  db.add({text:'柔和的自然侧光。城市街道。',source:'https://www.openzhenzhen.com/prompt-gallery/a'});
  db.add({text:'摄影工作室',source:'https://civitai.com.evil.example/images/10'});
  db.add({text:'花园'});
  assert.equal(sourceKind('https://civitai.com.evil.example'),'other');
  assert.equal(db.prompts({provider:'civitai'}).length,1);
  assert.ok(db.search({q:'光影',provider:'zzai'}).every(f=>f.source_kind==='zzai'));
  assert.ok(db.search({category:'lighting',provider:'civitai'}).length);
  assert.equal(db.sourceStats().find(s=>s.id==='manual').prompts,1);
  const rows=db.search({provider:'zzai'});db.saveEmbeddings('test',rows.map(x=>({id:x.id,text:embeddingText(x)})),rows.map(()=>[1,0]));
  assert.ok(db.semanticSearch('test',[1,0],{provider:'civitai'}).length===0);
  assert.ok(db.semanticSearch('test',[1,0],{provider:'zzai'}).length>0);
 }finally{db.close();}
});
test('HTTP 来源筛选、图片 URL 和原始详情保持一致',async()=>{
 const db=createStore(':memory:');try{
  const a=db.add({text:'自然光',source:'https://civitai.com/images/10',image:'data:image/png;base64,aGVsbG8='});
  db.add({text:'自然侧光',source:'https://www.zzai.app/prompt-gallery/a'});
  const handler=createHandler(db,process.cwd());
  async function call(method,url,body){const q=Readable.from(body?[JSON.stringify(body)]:[]);Object.assign(q,{method,url});let data,status;await handler(q,{writeHead(s){status=s;},end(x){data=x;}});return {status,data:JSON.parse(data)};}
  const list=await call('GET','/api/prompts?provider=civitai');assert.equal(list.data.length,1);assert.equal(list.data[0].image,'/api/images/'+a.id);
  assert.equal((await call('GET','/api/prompts/'+a.id)).data.source_kind,'civitai');
  const fragments=await call('GET','/api/fragments?provider=zzai');assert.ok(fragments.data.length);assert.ok(fragments.data.every(f=>f.source_kind==='zzai'));
  const hybrid=await call('POST','/api/search',{q:'自然侧光',provider:'zzai'});assert.ok(hybrid.data.items.every(f=>f.source_kind==='zzai'));
  const backup=await call('GET','/api/export');assert.equal(backup.data.prompts.find(p=>p.id===a.id).image,'data:image/png;base64,aGVsbG8=');
 }finally{db.close();}
});
