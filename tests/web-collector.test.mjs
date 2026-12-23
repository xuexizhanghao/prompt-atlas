import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {createStore} from '../server/store.mjs';
import {createCollector,collectionOptions} from '../server/collector.mjs';
import {demoFetch} from '../scripts/collect-civitai.mjs';
async function wait(manager){for(let i=0;i<1000&&manager.active();i++)await sleep(5);assert.equal(manager.active(),false);return manager.status();}
test('网页采集在正式库检查 ID、原文、图片指纹，跳过重复并翻页直至真正新增目标',async()=>{
 const root=await mkdtemp(join(tmpdir(),'atlas-web-collector-')),store=createStore(join(root,'test.sqlite'));
 const mock=demoFetch(),page=await (await mock(new URL('https://civitai.com'))).json();
 const [a,b,c]=page.items;
 const img=Buffer.from(await (await mock(new URL(a.url))).arrayBuffer());
 store.add({text:'已有原文 A',source:'https://civitai.com/images/'+a.id,image:'data:image/png;base64,'+img.toString('base64')});
 store.add({text:'已有原文 B',source:'https://www.zzai.app/prompt-gallery/b'});
 let requests=0,downloaded=[];
 const item=(base,id,prompt)=>({...base,id,meta:{...base.meta,prompt}});
 const manager=createCollector(store,root,{delay:0,fetcher:async u=>{
  if(u.hostname!=='civitai.com'){downloaded.push(u.pathname);return mock(u);}
  requests++;
  if(requests===1)return Response.json({items:[a,item(b,102,'已有原文 B'),item(a,103,'不同原文同一图片')],metadata:{nextCursor:'page-2'}});
  assert.equal(u.searchParams.get('cursor'),'page-2');
  return Response.json({items:[item(b,104,'自然侧光摄影 104'),item(c,105,'晨光花园摄影 105')],metadata:{}});
 }});
 try{
  assert.equal(manager.start({limit:2,maxPages:3}).state,'running');
  const job=await wait(manager);
  assert.equal(job.state,'completed');assert.equal(job.collected,2);assert.equal(job.pages,2);assert.equal(store.stats().prompts,4);
  assert.equal(job.skipped.existing_id,1);assert.equal(job.skipped.existing_prompt,1);assert.equal(job.skipped.existing_image,1);assert.equal(downloaded.length,3);
  const p=store.prompts({provider:'civitai'}).find(x=>x.source.endsWith('/104'));assert.equal(p.generation.image_id,'104');
  assert.equal(JSON.parse(await readFile(join(root,p.generation.source_artifacts.source),'utf8')).id,104);
 }finally{await manager.stop();store.close();await rm(root,{recursive:true,force:true});}
});
test('采集参数校验、无下一页、取消任务不冒充完成',async()=>{
 assert.throws(()=>collectionOptions({limit:0}));assert.equal(collectionOptions({limit:5000,maxPages:3000}).maxPages,3000);assert.throws(()=>collectionOptions({maxPages:0}));assert.throws(()=>collectionOptions({sort:'invalid'}));
 const root=await mkdtemp(join(tmpdir(),'atlas-web-cancel-')),store=createStore(':memory:');
 const manager=createCollector(store,root,{delay:0,fetcher:async()=>Response.json({items:[],metadata:{}})});
 try{
  manager.start({limit:2});let result=await wait(manager);assert.equal(result.state,'incomplete');assert.equal(result.collected,0);
  manager.start({limit:1});manager.cancel();result=await wait(manager);assert.equal(result.state,'cancelled');assert.equal(result.collected,0);
 }finally{await manager.stop();store.close();await rm(root,{recursive:true,force:true});}
});
