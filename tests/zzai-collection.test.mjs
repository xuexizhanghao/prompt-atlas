import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {collectZZAI,parseHtml,robotPolicy} from '../scripts/collect-zzai.mjs';
import {demoFetch} from '../scripts/collect-civitai.mjs';
const page='https://www.zzai.app/prompt-gallery/sample-1';
const host='rh-images-tos.xiaoyaoyou.com';
function detail(i){return `<!doctype html><html><head><title>Sample ${i} | AI Image Prompt · Test Model | OpenZhenZhen</title><meta property="og:image" content="https://${host}/image-${i}.png"></head><body><main><p>OpenZhenZhen AI 提示词画廊 · Test Model · image</p><h1>Sample ${i}</h1><p>说明</p><img src="https://${host}/image-${i}.png"><h2>提示词 / Prompt</h2><h3>中文提示词<button>复制</button></h3><p>清晰商品图 ${i}，柔和光线，白色背景</p><h3>English prompt</h3><pre>Product image ${i}\nsoft light</pre><h2>主题与风格</h2><a>#产品</a><h2>相关作品</h2><p>unrelated</p></main></body></html>`;}
async function isolated(fn){const dir=await mkdtemp(join(tmpdir(),'zzai-'));try{await fn(dir);}finally{await rm(dir,{recursive:true,force:true});}}
test('详情 HTML 仅提取明确中英文提示词与主图，不混入相关作品或复制按钮',()=>{
 const r=parseHtml('detail',detail(1),page);assert.equal(r.prompts.zh,'清晰商品图 1，柔和光线，白色背景');assert.equal(r.prompts.en,'Product image 1\nsoft light');assert.equal(r.model,'Test Model');assert.equal(r.images[0],'https://'+host+'/image-1.png');
 assert.throws(()=>parseHtml('detail',detail(1).replaceAll('AI Image Prompt','AI Video Prompt').replaceAll('· image','· video'),page),/not a confirmed image/);
});
test('归档解析拒绝外部域名和归档链接，仅保留公开作品路径',()=>{
 const links=parseHtml('links','<a href="/prompt-gallery/sample-1">1</a><a href="https://www.openzhenzhen.com/prompt-gallery/sample-2">2</a><a href="/prompt-gallery/archive/all?page=2">3</a><a href="https://evil.com/prompt-gallery/sample-4">4</a>',page);
 assert.deepEqual(links,[page,'https://www.openzhenzhen.com/prompt-gallery/sample-2']);
});
test('robots 最长匹配、特定爬虫组、通配符及延迟',()=>{
 const txt='User-agent: *\nDisallow: /prompt-gallery/\nAllow: /prompt-gallery/ok$\nCrawl-delay: 3';
 assert.equal(robotPolicy(txt,'/prompt-gallery/x').allowed,false);assert.equal(robotPolicy(txt,'/prompt-gallery/ok').allowed,true);assert.equal(robotPolicy(txt,'/prompt-gallery/ok?a=1').allowed,false);assert.equal(robotPolicy(txt,'/').delay,3000);
 assert.equal(robotPolicy('User-agent: *\nDisallow: /\nUser-agent: PromptAtlasCollector\nAllow: /prompt-gallery/*','/prompt-gallery/sample-1').allowed,true);
});
test('三条模拟公开图片可保存原始 HTML、中英文提示词、图片、数据库并稳定续采',()=>isolated(async dir=>{
 const mock=demoFetch(),urls=[1,2,3].map(i=>'https://www.zzai.app/prompt-gallery/sample-'+i);
 const fetcher=async u=>{
  if(u.pathname==='/robots.txt')return new Response('User-agent: *\nAllow: /');
  const i=Number(u.pathname.match(/(\d+)(?:\.png)?$/)[1]);
  if(u.hostname===host)return mock(new URL('https://image.civitai.com/fixture/'+i));
  return new Response(detail(i),{headers:{'Content-Type':'text/html'}});
 };
 const r=await collectZZAI({dir,urls,limit:3,delay:0,fetcher});
 assert.equal(r.collected,3);assert.equal(r.passed,3);assert.equal(r.stats.prompts,3);assert.equal(r.complete,true);
 const again=await collectZZAI({dir,urls,limit:3,delay:0,fetcher:()=>{throw Error('should not fetch');}});
 assert.equal(again.passed,3);assert.equal(again.attempted,0);
 assert.equal(JSON.parse(await readFile(join(dir,'validation.json'),'utf8')).complete,true);
}));
test('robots 禁止时不请求详情；网络失败保存 0 条真实报告',()=>isolated(async dir=>{
 let requests=0;
 const r=await collectZZAI({dir,urls:[page],limit:1,delay:0,fetcher:async u=>{requests++;assert.equal(u.pathname,'/robots.txt');return new Response('User-agent: *\nDisallow: /prompt-gallery/');}});
 assert.equal(requests,1);assert.equal(r.collected,0);assert.equal(r.complete,false);assert.match(r.error,/robots.txt disallows/);
}));

test('网页 ZZAI 采集跨域名和跨来源去重，保留中英文与 HTML 并继续扫描到新增目标',()=>isolated(async dir=>{
 const {createStore}=await import('../server/store.mjs'),{createCollector}=await import('../server/collector.mjs');
 const db=createStore(join(dir,'atlas.sqlite')),mock=demoFetch(),downloaded=[],pages=[];
 db.add({text:'旧 ZZAI 原文',source:'https://www.openzhenzhen.com/prompt-gallery/sample-1?from=gallery'});
 db.add({text:'Product image 2\nsoft light',source:'https://civitai.com/images/22'});
 const bytes=Buffer.from(await (await mock(new URL('https://image.civitai.com/fixture/3'))).arrayBuffer());
 db.add({text:'旧图片原文',source:'https://civitai.com/images/33',image:'data:image/png;base64,'+bytes.toString('base64')});
 const manager=createCollector(db,dir,{zzaiDelay:0,fetcher:async u=>{
  if(u.pathname==='/robots.txt')return new Response('User-agent: *\nAllow: /');
  if(u.pathname.endsWith('/archive/all')){
   const p=Number(u.searchParams.get('page'));pages.push(p);
   return new Response((p===2?[1,2,3]:[4,5]).map(i=>'<a href="/prompt-gallery/sample-'+i+'">sample</a>').join(''));
  }
  const i=Number(u.pathname.match(/(\d+)(?:\.png)?$/)[1]);
  if(u.hostname===host){downloaded.push(i);return mock(new URL('https://image.civitai.com/fixture/'+i));}
  return new Response(detail(i));
 }});
 try{
  manager.start({provider:'zzai',limit:2,startPage:2,maxPages:3,preferredLanguage:'en',baseModel:'Test Model'});
  for(let n=0;manager.active()&&n<500;n++)await new Promise(r=>setTimeout(r,10));
  const result=manager.status();assert.equal(result.state,'completed');assert.equal(result.collected,2);assert.deepEqual(pages,[2,3]);
  assert.equal(result.skipped.existing_id,1);assert.equal(result.skipped.existing_prompt,1);assert.equal(result.skipped.existing_image,1);assert.deepEqual(downloaded,[3,4,5]);
  const p=db.prompts({provider:'zzai'}).find(x=>x.source.endsWith('sample-4'));
  assert.equal(p.original_text,'Product image 4\nsoft light');
  assert.equal(p.generation.alternate_prompt,'清晰商品图 4，柔和光线，白色背景');
  assert.equal(await readFile(join(dir,p.generation.source_artifacts.source),'utf8'),detail(4));
  assert.equal(JSON.parse(await readFile(join(dir,p.generation.source_artifacts.prompt),'utf8')).zh,p.generation.alternate_prompt);
  assert.equal(db.stats().prompts,5);
 }finally{await manager.stop();db.close();}
}));
test('网页 ZZAI 参数限制、拒绝外部链接及归档伪装',async()=>{
 const {collectionOptions}=await import('../server/collector.mjs');
 const config=collectionOptions({provider:'zzai',limit:10,urls:[page]});
 assert.equal(config.archive,false);assert.equal(config.urls.length,1);
 assert.throws(()=>collectionOptions({provider:'zzai',limit:1.5}));
 assert.equal(collectionOptions({provider:'zzai',limit:5000,maxPages:3000}).limit,5000);
 assert.throws(()=>collectionOptions({provider:'zzai',maxPages:0}));
 assert.throws(()=>collectionOptions({provider:'zzai',urls:['https://evil.example/prompt-gallery/id']}));
 assert.throws(()=>collectionOptions({provider:'zzai',urls:['https://www.zzai.app/prompt-gallery/archive/all']}));
});
