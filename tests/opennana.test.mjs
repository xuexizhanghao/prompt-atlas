import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {deflateSync,crc32} from 'node:zlib';
import {collectOpenNana,normalizeItem} from '../scripts/collect-opennana.mjs';
import {createStore} from '../server/store.mjs';
import {importCollected} from '../scripts/import-collected.mjs';
import {sourceKind} from '../server/sources.mjs';
function chunk(type,bytes){const h=Buffer.alloc(4),c=Buffer.alloc(4);h.writeUInt32BE(bytes.length);const data=Buffer.concat([Buffer.from(type),bytes]);c.writeUInt32BE(crc32(data));return Buffer.concat([h,data,c]);}
function png(i){const hdr=Buffer.alloc(13);hdr.writeUInt32BE(1,0);hdr.writeUInt32BE(1,4);hdr[8]=8;hdr[9]=2;return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',hdr),chunk('IDAT',deflateSync(Buffer.from([0,i,100,200]))),chunk('IEND',Buffer.alloc(0))]);}
const item=i=>({id:i,slug:'prompt-'+i,title:'风景案例 '+i,source:{name:'fixture',url:'https://example.com/'+i},model:'Nano Banana Pro',images:['images/'+i+'.png'],coverImage:'images/'+i+'.png',prompts:['Mountain landscape, soft sunlight, scene '+i,'山间风景，柔和阳光，场景 '+i],tags:['landscape']});
test('公开数据字段、双语、来源、模型与付费/路径限制',()=>{
 const r=normalizeItem(item(1),{language:'zh'});assert.match(r.text,/山间/);assert.match(r.alternate,/Mountain/);assert.equal(r.generation.access_status,'not_specified_in_public_dataset');assert.equal(sourceKind(r.source),'opennana');
 assert.throws(()=>normalizeItem({...item(2),price:1}),/paid_or_restricted/);
 assert.throws(()=>normalizeItem({...item(2),images:['../../secret.png'],coverImage:'https://example.com/x.png'}),/no_allowed_image/);
 assert.throws(()=>normalizeItem(item(2),{model:'SDXL'}),/model_mismatch/);
 assert.match(normalizeItem(item(2),{language:'en'}).text,/Mountain/);
});
test('100条模拟公开案例完整采集、验证、续采、正式库副本导入、重复跳过',async()=>{
 const root=await mkdtemp(join(tmpdir(),'atlas-opennana-')),repo=join(root,'repo'),dir=join(root,'civitai-validation','opennana');
 try{
  await mkdir(join(repo,'data'),{recursive:true});await mkdir(join(repo,'images'),{recursive:true});
  const rows=Array.from({length:100},(_,i)=>item(i+1));await writeFile(join(repo,'data/prompts.json'),JSON.stringify({total:100,items:rows}));
  for(let i=1;i<=100;i++)await writeFile(join(repo,'images',i+'.png'),png(i));
  const report=await collectOpenNana({dir,repoDir:repo,limit:100,delay:0});assert.equal(report.complete,true);assert.equal(report.collected,100);assert.equal(report.passed,100);
  const again=await collectOpenNana({dir,repoDir:repo,limit:100,delay:0});assert.equal(again.passed,100);
  const production=createStore(join(root,'atlas.sqlite'));production.close();
  const dry=await importCollected({dataRoot:root,names:['opennana'],apply:false});assert.equal(dry.imported,100);assert.equal(dry.failed,0);
  const apply=await importCollected({dataRoot:root,names:['opennana'],apply:true});assert.equal(apply.imported,100);assert.equal(apply.failed,0);
  const dup=await importCollected({dataRoot:root,names:['opennana'],apply:true});assert.equal(dup.duplicates,100);
  const db=createStore(join(root,'atlas.sqlite'));try{assert.equal(db.gallery({provider:'opennana'}).length,100);assert.ok(db.search({provider:'opennana'}).length>=100);}finally{db.close();}
 }finally{await rm(root,{recursive:true,force:true});}
});
test('网络失败不会伪造成功；仅元数据不产生可导入数据库',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'atlas-opennana-'));try{
  const failed=await collectOpenNana({dir,limit:100,fetcher:async()=>{throw Error('simulated network');}});assert.equal(failed.collected,0);assert.equal(failed.complete,false);
  const meta=await collectOpenNana({dir,limit:100,metadataOnly:true,fetcher:async()=>new Response(JSON.stringify({items:Array.from({length:100},(_,i)=>item(i+1))}))});
  assert.equal(meta.passed,100);assert.ok(meta.complete);assert.equal(JSON.parse(await readFile(join(dir,'metadata-sample.json'),'utf8')).length,100);
 }finally{await rm(dir,{recursive:true,force:true});}
});

import {createCollector,collectionOptions} from '../server/collector.mjs';
import {parseOpenNana} from '../scripts/opennana-collection.mjs';
import {setTimeout as sleep} from 'node:timers/promises';
const publicHtml=(i,extra='')=>`<html><body><h1>风景案例 ${i}</h1><div>模型: Nano Banana Pro</div><h2>示例图片</h2><img src="https://img.opennana.com/prompts/images/${i}.png"><h2>提示词</h2><div>English</div><pre>Mountain landscape, soft sunlight, scene ${i}</pre><div>中文</div><pre>山间风景，柔和阳光，场景 ${i}</pre>${extra}<h2>相关推荐</h2></body></html>`;
test('OpenNana 网站仅解析公开可见的提示词、限定链接，拒绝付费内容',()=>{
 const url='https://opennana.com/awesome-prompt-gallery/prompt-1';
 assert.equal(parseOpenNana('detail',publicHtml(1),url).prompts.zh,item(1).prompts[1]);
 const withRecommendations=publicHtml(1).replace('<h2>提示词','<section><h2>提示词')
  .replace('<h2>相关推荐</h2>','</section><section><h3>更多推荐</h3><span>付费</span></section>');
 assert.equal(parseOpenNana('detail',withRecommendations,url).prompts.zh,item(1).prompts[1]);
 assert.throws(()=>parseOpenNana('detail',publicHtml(1,'<p>购买后解锁</p>'),url),/paid_or_restricted/);
 assert.throws(()=>collectionOptions({provider:'opennana',channel:'website',urls:['https://evil.test/prompt-1']}),/仅允许/);
 assert.throws(()=>parseOpenNana('detail',publicHtml(1).replace(/<pre>[^<]*<\/pre>/g,'<script>hidden prompt</script>'),url),/no_explicit_public_prompt/);
});
test('OpenNana 双渠道增量采集：100条真实入临时库，跨渠道重复不计新增，付费跳过',async()=>{
 const root=await mkdtemp(join(tmpdir(),'atlas-opennana-web-')),store=createStore(join(root,'atlas.sqlite'));
 const manager=createCollector(store,root,{delay:0,zzaiDelay:0,fetcher:async u=>{
  if(u.pathname==='/robots.txt')return new Response('User-agent: *\nAllow: /');
  if(u.pathname.endsWith('/data/prompts.json'))return Response.json({items:Array.from({length:100},(_,i)=>item(i+1))});
  const id=Number(u.pathname.match(/(?:prompt-|\/)(\d+)(?:\.png)?$/)?.[1]);
  if(u.pathname.endsWith('.png'))return new Response(png(id));
  if(u.hostname==='opennana.com')return new Response(publicHtml(id,id===101?'<p>购买后解锁</p>':''));
  throw Error('unexpected URL '+u);
 }});
 async function run(input){manager.start({provider:'opennana',...input});while(manager.active())await sleep(5);return manager.status();}
 try{
  const first=await run({channel:'github',limit:100});assert.equal(first.state,'completed',first.error);assert.equal(first.collected,100);
  const second=await run({channel:'website',limit:1,maxPages:5,urls:[1,101,102].map(i=>'https://opennana.com/awesome-prompt-gallery/prompt-'+i)});
  assert.equal(second.state,'completed',second.error);assert.equal(second.collected,1);assert.equal(second.skipped.existing_id,1);assert.equal(second.skipped.paid_or_restricted,1);assert.equal(store.stats().prompts,101);
  const entries=store.prompts({provider:'opennana'});const p=entries.find(x=>x.generation.source_id==='1');assert.deepEqual(p.generation.source_channels,['github','website']);const w=entries.find(x=>x.generation.source_id==='102');assert.equal(w.generation.collection_channel,'website');assert.match(await readFile(join(root,w.generation.source_artifacts.source),'utf8'),/<h1>/);
 }finally{await manager.stop();store.close();await rm(root,{recursive:true,force:true});}
});

test('OpenNana 网站渠道：图库首页无链接时回退到 robots 公开的 sitemap 发现详情页',async()=>{
 const root=await mkdtemp(join(tmpdir(),'atlas-opennana-sitemap-')),store=createStore(join(root,'atlas.sqlite'));
 const requested=[];
 const manager=createCollector(store,root,{delay:0,zzaiDelay:0,fetcher:async u=>{
  requested.push(u.pathname);
  if(u.pathname==='/robots.txt')return new Response('User-agent: *\nAllow: /\nSitemap: https://opennana.com/sitemap.xml');
  if(u.pathname==='/awesome-prompt-gallery')return new Response('<html><body><div id="root"></div></body></html>');
  if(u.pathname==='/sitemap.xml')return new Response('<urlset><url><loc>https://opennana.com/awesome-prompt-gallery</loc></url>'+[201,202].map(i=>'<url><loc>https://opennana.com/awesome-prompt-gallery/prompt-'+i+'</loc></url>').join('')+'<url><loc>https://evil.test/awesome-prompt-gallery/prompt-9</loc></url></urlset>');
  const id=Number(u.pathname.match(/(?:prompt-|\/)(\d+)(?:\.png)?$/)?.[1]);
  if(u.pathname.endsWith('.png'))return new Response(png(id));
  if(u.hostname==='opennana.com')return new Response(publicHtml(id,''));
  throw Error('unexpected URL '+u);
 }});
 try{
  manager.start({provider:'opennana',channel:'website',limit:2,maxPages:10});while(manager.active())await sleep(5);
  const job=manager.status();assert.equal(job.state,'completed',job.error);assert.equal(job.collected,2);assert.equal(store.stats().prompts,2);
  assert.ok(requested.includes('/sitemap.xml'));assert.ok(!requested.some(p=>p.includes('prompt-9')));
 }finally{await manager.stop();store.close();await rm(root,{recursive:true,force:true});}
});
