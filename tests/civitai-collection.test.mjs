import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {collect,validate,demoFetch,extract} from '../scripts/collect-civitai.mjs';
async function isolated(fn){const p=await mkdtemp(join(tmpdir(),'atlas-civitai-'));try{await fn(p);}finally{await rm(p,{recursive:true,force:true});}}
test('采集测试可保存图片、原文、参数及两种真实形状的模拟图，并重跑去重',()=>isolated(async dir=>{
 const config={dir,limit:3,fetcher:demoFetch(),delay:0,demo:true};
 const r=await collect(config);assert.equal(r.report.collected,3);assert.equal(r.report.with_workflow,2);
 const v=await validate(dir,r);assert.equal(v.passed,3);assert.equal(v.stats.fragments,12);assert.equal(v.search_hits,3);
 const again=await collect(config);assert.equal(again.report.resumed,3);assert.equal(again.report.pages,0);
 const verified=await validate(dir,again);assert.equal(verified.stats.prompts,3);
 assert.match(await readFile(join(dir,'preview.html'),'utf8'),/非 Civitai 真实图片/);
}));
test('真实采集网络失败保存未完成报告，不伪造真实样本',()=>isolated(async dir=>{
 const r=await collect({dir,limit:100,delay:0,fetcher:async()=>{throw Object.assign(Error('fetch failed'),{cause:{code:'ENOTFOUND'}});}});
 assert.equal(r.report.collected,0);assert.equal(r.report.complete,false);assert.match(r.report.error,/ENOTFOUND/);
 const v=await validate(dir,r);assert.equal(v.stats.prompts,0);assert.equal(v.mode,'LIVE_CIVITAI');
}));
test('排除非 PG、拒绝非允许 CDN，并按官方不透明 cursor 翻页',()=>isolated(async dir=>{
 const mock=demoFetch(),first=await (await mock(new URL('https://civitai.com'))).json();let n=0;
 const r=await collect({dir,limit:2,delay:0,fetcher:async u=>{
  if(u.hostname!=='civitai.com'){assert.equal(u.hostname,'image.civitai.com');return mock(u);}
  assert.equal(u.searchParams.get('browsingLevel'),'1');n++;
  if(n===1)return Response.json({items:[{...first.items[0],nsfw:true}, {...first.items[0],url:'https://example.com/a'},first.items[0]],metadata:{nextCursor:'feed:opaque'}});
  assert.equal(u.searchParams.get('cursor'),'feed:opaque');return Response.json({items:[first.items[0],first.items[1]],metadata:{}});
 }});
 assert.equal(r.report.collected,2);assert.equal(r.report.pages,2);assert.equal(r.report.skipped.not_public_pg_image,1);assert.equal(r.report.skipped['invalid CDN'],1);assert.equal(r.report.skipped.existing_id,1);
}));
test('普通提示词不生成伪造工作流；损坏图片拒绝',async()=>{
 const fetcher=demoFetch(),page=await (await fetcher(new URL('https://civitai.com'))).json(),item=page.items[2],bytes=Buffer.from(await (await fetcher(new URL(item.url))).arrayBuffer());
 assert.equal(extract(item,bytes).workflow,null);assert.throws(()=>extract(item,Buffer.from('invalid')),/invalid image/);
});
test('单张 CDN 下载失败不终止采集，报告含嵌套错误，不跟随外部重定向',()=>isolated(async dir=>{
 const mock=demoFetch(),page=await (await mock(new URL('https://civitai.com'))).json();
 const r=await collect({dir,limit:2,delay:0,fetcher:async u=>{
  if(u.hostname==='civitai.com')return Response.json(page);
  if(u.pathname.endsWith('/1'))throw new TypeError('fetch failed',{cause:new AggregateError([Object.assign(Error('connect'),{code:'ECONNRESET'})])});
  return mock(u);
 }});
 assert.equal(r.report.collected,2);assert.equal(r.report.error,null);assert.equal(r.report.skipped.image_network_error,1);
 assert.match(r.report.image_failures[0].error,/image\.civitai\.com.*ECONNRESET/);
}));
test('允许同一官方 CDN 的有限重定向，拒绝其他域名',()=>isolated(async dir=>{
 const mock=demoFetch();
 const r=await collect({dir,limit:2,delay:0,fetcher:async u=>{
  if(u.hostname==='civitai.com')return mock(u);
  assert.equal(u.hostname,'image.civitai.com');
  if(u.pathname==='/fixture/1')return new Response(null,{status:302,headers:{location:'https://example.com/image.png'}});
  if(u.pathname==='/fixture/2')return new Response(null,{status:302,headers:{location:'/new/2'}});
  return mock(u);
 }});
 assert.equal(r.report.collected,2);assert.equal(r.report.skipped['CDN redirect rejected (outside allowed HTTPS origin)'],1);
}));
test('允许 Civitai B2 图片 CDN，保留跨官方域跳转计数',()=>isolated(async dir=>{
 const mock=demoFetch();
 const r=await collect({dir,limit:1,delay:0,fetcher:async u=>{
  if(u.hostname==='civitai.com')return mock(u);
  if(u.hostname==='image.civitai.com')return new Response(null,{status:301,headers:{location:'https://image-b2.civitai.com/file/civitai-media-cache/1/original'}});
  assert.equal(u.hostname,'image-b2.civitai.com');return mock(new URL('https://image.civitai.com/fixture/1'));
 }});
 assert.equal(r.report.collected,1);assert.equal(r.report.redirect_hosts['image-b2.civitai.com'],1);assert.equal(r.report.stop_reason,'target_reached');
}));
test('五次白名单拒绝后立即停止并显示目标域名，不继续翻页',()=>isolated(async dir=>{
 const mock=demoFetch(),page=await (await mock(new URL('https://civitai.com'))).json();
 const items=Array.from({length:10},(_,i)=>({...page.items[0],id:i+1}));
 let imageRequests=0;
 const r=await collect({dir,limit:100,delay:0,fetcher:async u=>{
  if(u.hostname==='civitai.com')return Response.json({items,metadata:{nextCursor:'next'}});
  imageRequests++;return new Response(null,{status:302,headers:{location:'https://example.com/a?secret=abc'}});
 }});
 assert.equal(imageRequests,5);assert.equal(r.report.pages,1);assert.equal(r.report.collected,0);assert.equal(r.report.redirect_hosts['example.com'],5);
 assert.match(r.report.error,/example\.com/);assert.doesNotMatch(JSON.stringify(r.report),/secret=abc/);
}));
test('未达到目标且无下一页也报告未完成原因',()=>isolated(async dir=>{
 const r=await collect({dir,limit:100,delay:0,fetcher:async()=>Response.json({items:[],metadata:{}})});
 assert.equal(r.report.complete,false);assert.equal(r.report.stop_reason,'no_next_cursor');assert.match(r.report.error,/incomplete/);
}));
test('真实观测到的 blobs-b2.civitai.com CDN 跳转可下载且禁止后缀伪装域名',()=>isolated(async dir=>{
 const mock=demoFetch();
 const r=await collect({dir,limit:1,delay:0,fetcher:async u=>{
  if(u.hostname==='civitai.com')return mock(u);
  if(u.hostname==='image.civitai.com')return new Response(null,{status:302,headers:{location:'https://blobs-b2.civitai.com/file/civitai-media-cache/original'}});
  assert.equal(u.hostname,'blobs-b2.civitai.com');return mock(new URL('https://image.civitai.com/fixture/1'));
 }});
 assert.equal(r.report.collected,1);assert.equal(r.report.redirect_hosts['blobs-b2.civitai.com'],1);assert.equal(r.report.stop_reason,'target_reached');
 const second=await isolated(async badDir=>{
  const result=await collect({dir:badDir,limit:1,delay:0,fetcher:async u=>{
   if(u.hostname==='civitai.com')return mock(u);
   assert.equal(u.hostname,'image.civitai.com');
   return new Response(null,{status:302,headers:{location:'https://blobs-b2.civitai.com.example.org/file'}});
  }});
  assert.equal(result.report.collected,0);assert.equal(result.report.redirect_hosts['blobs-b2.civitai.com.example.org'],3);
 });
}));
test('Krea2 热门配方使用公开筛选字段，严格校验 ComfyUI 与 PG/PG13，并保存原始源数据与工作流',()=>isolated(async dir=>{
 const {KREA2_PROFILE}=await import('../scripts/collect-civitai.mjs');
 const mock=demoFetch(),page=await (await mock(new URL('https://civitai.com'))).json();
 const items=page.items.map(x=>({...x,baseModel:'Krea 2',customPublicField:{version:1}}));
 items[1].browsingLevel=2;items[1].nsfw=true;items[1].nsfwLevel='Soft';
 items[2].meta.prompt+=' comfyui'; // a prompt mention is not tool evidence
 const r=await collect({dir,limit:3,maxPages:1,delay:0,profile:{...KREA2_PROFILE,comfyPolicy:'strict'},fetcher:async u=>{
  if(u.hostname==='civitai.com'){
   assert.equal(u.searchParams.get('sort'),'Most Collected');assert.equal(u.searchParams.get('period'),'Year');assert.equal(u.searchParams.get('baseModels'),'Krea 2');assert.equal(u.searchParams.get('browsingLevel'),'3');assert.equal(u.searchParams.get('withMeta'),'true');
   return Response.json({items:[{...items[0],id:101,browsingLevel:4}, {...items[0],id:102,baseModel:'SDXL'},...items],metadata:{}});
  }
  return mock(u);
 }});
 assert.equal(r.report.collected,2);assert.equal(r.report.comfyui_verified,2);assert.equal(r.report.with_source_data,2);
 assert.equal(r.report.skipped.not_public_pg_image,1);assert.equal(r.report.skipped.base_model_mismatch_or_missing,1);assert.equal(r.report.skipped.comfyui_unverified,1);
 assert.deepEqual(JSON.parse(await readFile(join(dir,'source-data/1.json'),'utf8')),items[0]);
 assert.equal(JSON.parse(await readFile(join(dir,'prompts/1.json'),'utf8')).positive,items[0].meta.prompt);
 assert.ok(JSON.parse(await readFile(join(dir,'workflows/1.json'),'utf8')).prompt);
 const verified=await validate(dir,r);assert.equal(verified.passed,2);assert.equal(verified.stats.prompts,2);
}));
test('Krea2 可选非严格模式保留无法确认的作品，不伪造 ComfyUI 标记',()=>isolated(async dir=>{
 const {KREA2_PROFILE}=await import('../scripts/collect-civitai.mjs');
 const mock=demoFetch(),page=await (await mock(new URL('https://civitai.com'))).json();
 const item={...page.items[2],baseModel:'Krea 2'};
 const r=await collect({dir,limit:1,delay:0,profile:{...KREA2_PROFILE,comfyPolicy:'any'},fetcher:async u=>u.hostname==='civitai.com'?Response.json({items:[item]}):mock(u)});
 assert.equal(r.report.collected,1);assert.equal(r.report.comfyui_verified,0);assert.deepEqual(r.rows[0].generation.comfyui_evidence,[]);
}));
test('Krea2 默认优先已声明 ComfyUI 的候选，并保留未确认类型和原始排名中相对顺序',()=>isolated(async dir=>{
 const {KREA2_PROFILE}=await import('../scripts/collect-civitai.mjs');
 const mock=demoFetch(),page=await (await mock(new URL('https://civitai.com'))).json();
 const unknown={...page.items[2],baseModel:'Krea 2'},declared={...page.items[0],baseModel:'Krea 2',tools:[{name:'ComfyUI'}]};
 const r=await collect({dir,limit:2,delay:0,profile:KREA2_PROFILE,fetcher:async u=>u.hostname==='civitai.com'?Response.json({items:[unknown,declared]}):mock(u)});
 assert.equal(r.report.collected,2);assert.equal(r.rows[0].id,declared.id);assert.equal(r.rows[0].generation.comfyui_status,'confirmed');assert.equal(r.rows[1].generation.comfyui_status,'unverified');
}));
