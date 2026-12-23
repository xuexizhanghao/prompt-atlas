import {mkdir,readFile,writeFile,readdir,rename} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {deflateSync} from 'node:zlib';
import {limitedBody,imageMime,civitaiTags} from '../server/civitai.mjs';
import {pngMetadata,inspectComfy} from '../server/comfy.mjs';
import {createStore} from '../server/store.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..','data','civitai-validation');
const maxImage=5*1024*1024,maxGraph=4*1024*1024;
const sha=x=>createHash('sha256').update(x).digest('hex');
const scalar=x=>['string','number','boolean'].includes(typeof x);
const asObject=x=>{try{if(typeof x==='string'&&x.length<=maxGraph)x=JSON.parse(x);return x&&typeof x==='object'&&!Array.isArray(x)?x:null;}catch{return null;}};
const json=async p=>JSON.parse(await readFile(p,'utf8'));
async function atomic(p,value){const tmp=p+'.tmp';await writeFile(tmp,value);await rename(tmp,p);}
async function saveJSON(p,data){await atomic(p,JSON.stringify(data,null,2));}
const isApi=x=>x&&Object.values(x).length>0&&Object.values(x).every(n=>n&&typeof n.class_type==='string'&&asObject(n.inputs));
const isVisual=x=>x&&Array.isArray(x.nodes)&&x.nodes.length>0&&x.nodes.every(n=>n&&n.id!=null&&typeof n.type==='string');
export function extract(item,bytes){
 const meta=asObject(item.meta)||{},mime=imageMime(bytes);
 if(!mime)throw Error('invalid image');
 let png={};if(mime==='image/png'){try{png=pngMetadata(bytes);}catch{/* image may have no usable embedded graph */}}
 const workflow={};
 for(const candidate of [asObject(png.workflow),asObject(meta.workflow)?.workflow,asObject(meta.workflow)])if(isVisual(candidate)){workflow.workflow=candidate;break;}
 for(const candidate of [asObject(png.prompt),asObject(meta.prompt),asObject(meta.workflow)?.prompt])if(isApi(candidate)){workflow.prompt=candidate;break;}
 const graph=Object.keys(workflow).length&&Buffer.byteLength(JSON.stringify(workflow))<=maxGraph?workflow:null;
 let parsed=null;if(graph)try{parsed=inspectComfy({workflow:graph});}catch{/* preserve valid graph even if custom nodes cannot be parsed */}
 const stage=parsed?.stages.find(s=>s.positive.trim());
 const text=typeof meta.prompt==='string'&&!isApi(asObject(meta.prompt))&&meta.prompt.trim()?meta.prompt:stage?.positive;
 if(!text||text.length>30000)throw Error('missing or oversized positive prompt');
 const negative=typeof meta.negativePrompt==='string'?meta.negativePrompt:stage?.negative||'';
 if(negative.length>30000)throw Error('oversized negative prompt');
 const parameters={...stage?.parameters};
 for(const k of ['seed','steps','cfgScale','sampler','scheduler','denoise','Size','size','clipSkip','Model','Model hash'])if(scalar(meta[k]))parameters[k]=typeof meta[k]==='string'?meta[k].slice(0,500):meta[k];
 const resources=[...(Array.isArray(meta.resources)?meta.resources:[]),...(Array.isArray(meta.civitaiResources)?meta.civitaiResources:[])].slice(0,50).filter(x=>x&&typeof x==='object').map(x=>Object.fromEntries(Object.entries(x).filter(([k,v])=>['name','type','hash','modelVersionId','weight','strength','modelStrength','model_strength','strength_model','clipStrength','clip_strength','strength_clip'].includes(k)&&scalar(v)).map(([k,v])=>[k,typeof v==='string'?v.slice(0,300):v])));
 const generation={format:'civitai',image_id:String(item.id),civitai_tags:civitaiTags(item),author:String(item.username||'').slice(0,200),negative,parameters,resources,base_model:String(item.baseModel||'').slice(0,200),models:[...new Set([...(parsed?.models||[]),meta.Model,meta.model,...resources.map(r=>r.name)].filter(x=>typeof x==='string').map(x=>x.slice(0,300)))],width:item.width,height:item.height,created_at:item.createdAt,model_version_ids:(Array.isArray(item.modelVersionIds)?item.modelVersionIds.filter(Number.isSafeInteger).slice(0,100):[])};
 return {text,generation,workflow:graph,mime};
}
function safe(item,includePG13=false){
 if(!item||!Number.isSafeInteger(item.id)||item.id<1||(item.type&&item.type!=='image')||item.private===true||item.unlisted===true)return false;
 if(item.browsingLevel===2||item.browsingLevel==null&&item.nsfwLevel==='Soft')return includePG13&&(!item.nsfwLevel||item.nsfwLevel==='Soft');
 return (item.browsingLevel===1||item.browsingLevel==null&&(item.nsfwLevel==='None'||item.nsfw===false))&&item.nsfw!==true&&(!item.nsfwLevel||item.nsfwLevel==='None');
}
export function comfyEvidence(item,workflow){
 // A declared tool or a real graph is evidence; prompt text mentioning ComfyUI is not.
 const names=[];
 for(const source of [item.tools,item.meta?.tools,item.meta?.tool,item.meta?.software,item.meta?.Software,item.meta?.generator]){
  for(const value of Array.isArray(source)?source:[source]){
   const name=typeof value==='string'?value:typeof value?.name==='string'?value.name:typeof value?.tool?.name==='string'?value.tool.name:'';
   if(name.trim().toLowerCase()==='comfyui')names.push(name);
  }
 }
 return [...(names.length?['declared_tool']:[]),...(workflow?.workflow?['visual_workflow']:[]),...(workflow?.prompt?['api_workflow']:[])];
}
const DEFAULT_PROFILE=Object.freeze({sort:'Newest',period:'AllTime',baseModel:'',includePG13:false,comfyPolicy:'any'});
export const KREA2_PROFILE=Object.freeze({sort:'Most Collected',period:'Year',baseModel:'Krea 2',includePG13:true,comfyPolicy:'prefer'});
const CDN_HOSTS=new Set(['image.civitai.com','image-b2.civitai.com','blobs-b2.civitai.com']);
function cdnUrl(value){const u=new URL(value);if(u.protocol!=='https:'||!CDN_HOSTS.has(u.hostname)||u.port||u.username||u.password)throw Error('invalid CDN');return u;}
// Keep diagnostics useful without logging image URLs, query strings or credentials.
function networkDetails(error){
 const values=[],seen=new Set();
 function visit(e,depth=0){
  if(!e||depth>4||seen.has(e))return;seen.add(e);
  if(typeof e.code==='string')values.push(e.code);
  if(typeof e.name==='string'&&e.name!=='Error'&&e.name!=='TypeError'&&e.name!=='AggregateError')values.push(e.name);
  if(typeof e.message==='string'&&e.message!=='fetch failed'&&(!e.code||e.message==='unexpected redirect'))values.push(e.message.replace(/https?:\/\/[^\s]+/g,'[URL]').slice(0,160));
  visit(e.cause,depth+1);
  if(Array.isArray(e.errors))for(const nested of e.errors.slice(0,4))visit(nested,depth+1);
 }
 visit(error);return [...new Set(values)].join('; ')||'fetch failed (no additional cause)';
}
export async function collect({dir,limit=100,maxPages=30,fetcher=fetch,delay=1000,demo=false,profile=DEFAULT_PROFILE,sink=null,signal,onProgress=()=>{}}){
 profile={...DEFAULT_PROFILE,...profile};
 if(!['Newest','Most Collected','Most Reactions','Most Comments','Oldest'].includes(profile.sort)||!['AllTime','Year','Month','Week','Day'].includes(profile.period)||!['strict','any','prefer'].includes(profile.comfyPolicy)||typeof profile.includePG13!=='boolean'||typeof profile.baseModel!=='string')throw Error('invalid collection profile');
 if(!sink){await mkdir(join(dir,'records'),{recursive:true});await mkdir(join(dir,'images'),{recursive:true});
 await mkdir(join(dir,'source-data'),{recursive:true});await mkdir(join(dir,'prompts'),{recursive:true});await mkdir(join(dir,'workflows'),{recursive:true});}
 const rows=[];if(!sink)for(const name of (await readdir(join(dir,'records'))).filter(n=>/^\d+\.json$/.test(n)).sort())rows.push(await json(join(dir,'records',name)));
 const ids=new Set(rows.map(r=>r.id)),hashes=new Set(rows.map(r=>r.image_sha256)),texts=new Set(rows.map(r=>sha(r.text)));
 const report={mode:demo?'SIMULATION':'LIVE_CIVITAI',profile,requested:limit,started_at:new Date().toISOString(),resumed:rows.length,skipped:{},pages:0,image_failures:[],redirect_hosts:{},error:null,stop_reason:null};
 const progress=()=>onProgress({pages:report.pages,collected:rows.length,skipped:{...report.skipped}});
 const skip=k=>{report.skipped[k]=(report.skipped[k]||0)+1;progress();};
 async function get(url,max){
  const imageRequest=CDN_HOSTS.has(url.hostname);let redirects=0;
  for(let attempt=0;;attempt++){
   signal?.throwIfAborted();if(delay)await sleep(delay,undefined,{signal});
   let response;try{response=await fetcher(url,{redirect:'manual',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(20000)]):AbortSignal.timeout(20000),headers:{Accept:'application/json, image/*'}});}catch(e){throw Error('network: '+url.hostname+': '+networkDetails(e));}
   if(response.ok)return limitedBody(response,max);
   const status=response.status;await response.body?.cancel();
   if([301,302,303,307,308].includes(status)){
    const location=response.headers.get('location');
    if(!imageRequest||!location||redirects>=3)throw Error('HTTP '+status+' unexpected redirect at '+url.hostname);
    let target;
    try{target=new URL(location,url);}catch{throw Error('CDN redirect rejected (invalid location)');}
    const host=target.hostname||'(no host)';
    report.redirect_hosts[host]=(report.redirect_hosts[host]||0)+1;
    try{url=cdnUrl(target);}catch{throw Error('CDN redirect rejected (outside allowed HTTPS origin): '+host);}
    redirects++;attempt--;continue;
   }
   if((status===429||status>=500)&&attempt<2){
    const raw=response.headers.get('retry-after'),seconds=raw==null?2**attempt:Number(raw);
    const wait=Number.isFinite(seconds)?seconds*1000:Date.parse(raw)-Date.now();
    if(wait>60000)throw Error('HTTP '+status+' retry later');
    await sleep(Math.max(0,Number.isFinite(wait)?wait:1000),undefined,{signal});continue;
   }
   throw Error('HTTP '+status);
  }
 }
 let cursor,consecutiveImageFailures=0;const cursors=new Set();
 try{
  while(rows.length<limit&&report.pages<maxPages){
   const url=new URL('https://civitai.com/api/v1/images');url.search=new URLSearchParams({limit:'50',sort:profile.sort,period:profile.period,type:'image',browsingLevel:profile.includePG13?'3':'1',withMeta:'true',withTags:'true'});if(profile.baseModel)url.searchParams.set('baseModels',profile.baseModel);if(cursor)url.searchParams.set('cursor',cursor);
   const page=JSON.parse((await get(url,16*1024*1024)).toString('utf8'));report.pages++;progress();
   if(!Array.isArray(page.items))throw Error('invalid API response');
   // Within each server-ranked page, prioritize evidence already present in its public metadata.
   const priority=item=>{
    const m=asObject(item?.meta)||{};
    const workflow={workflow:asObject(m.workflow)?.workflow||asObject(m.workflow),prompt:asObject(m.prompt)||asObject(m.workflow)?.prompt};
    const valid={...(isVisual(workflow.workflow)?{workflow:workflow.workflow}:{}),...(isApi(workflow.prompt)?{prompt:workflow.prompt}:{})};
    return comfyEvidence(item||{},valid).length?1:0;
   };
   const candidates=profile.comfyPolicy==='prefer'?[...page.items].sort((a,b)=>priority(b)-priority(a)):page.items;
   for(const item of candidates){
    signal?.throwIfAborted();if(rows.length>=limit)break;
    if(!safe(item,profile.includePG13)){skip('not_public_pg_image');continue;}
    if(profile.baseModel&&String(item.baseModel||'').trim().toLowerCase()!==profile.baseModel.toLowerCase()){skip('base_model_mismatch_or_missing');continue;}
    if(ids.has(item.id)){skip('existing_id');continue;}
    const prior=sink?.existing({id:item.id,text:typeof item.meta?.prompt==='string'?item.meta.prompt:undefined});if(prior){skip(prior);continue;}
    if(!asObject(item.meta)&&!(profile.baseModel&&/\.png(?:$|[?#])/i.test(String(item.url||'')))){skip('no_meta');continue;}
    let bytes,r;try{
     bytes=await get(cdnUrl(item.url),maxImage);consecutiveImageFailures=0;r=extract(item,bytes);
    }catch(e){
     signal?.throwIfAborted();
     if(/^HTTP (429|5\d\d)/.test(e.message))throw e;
     if(/^network:|^CDN redirect rejected|^HTTP (301|302|303|307|308|401|403)|^invalid CDN$/.test(e.message)){
      const kind=/^network:/.test(e.message)?'image_network_error':/^CDN redirect rejected/.test(e.message)?'CDN redirect rejected (outside allowed HTTPS origin)':e.message;
      skip(kind);consecutiveImageFailures++;
      if(report.image_failures.length<20)report.image_failures.push({id:item.id,error:e.message});
      console.warn('image '+item.id+' skipped: '+e.message+' ('+consecutiveImageFailures+'/5 consecutive)');
      if(consecutiveImageFailures>=5)throw Error('CDN failed for 5 consecutive images; '+e.message);
     }else skip(e.message);
     continue;
    }
    const evidence=comfyEvidence(item,r.workflow);
    if(profile.comfyPolicy==='strict'&&!evidence.length){skip('comfyui_unverified');continue;}
    const image_sha256=sha(bytes),textHash=sha(r.text);
    if(hashes.has(image_sha256)||texts.has(textHash)){skip('duplicate');continue;}
    const duplicate=sink?.existing({id:item.id,text:r.text,hash:image_sha256});if(duplicate){skip(duplicate);continue;}
    const image_file='images/'+item.id+'.'+r.mime.split('/')[1];
    const source_file='source-data/'+item.id+'.json',prompt_file='prompts/'+item.id+'.json',workflow_file=r.workflow?'workflows/'+item.id+'.json':null;
    const raw=JSON.stringify(item,null,2),source_sha256=sha(raw);
    r.generation.comfyui_evidence=evidence;r.generation.comfyui_status=evidence.length?'confirmed':'unverified';r.generation.source_data_file=source_file;
    r.generation.prompt_file=prompt_file;
    if(workflow_file)r.generation.workflow_file=workflow_file;
    const record={source_file,source_sha256,prompt_file,workflow_file,id:item.id,source:demo?'simulation://'+item.id:'https://civitai.com/images/'+item.id, ...r,image_file,image_sha256,bytes:bytes.length,simulation:demo};
    if(demo)record.generation.format='simulation';
    signal?.throwIfAborted();
    if(sink){const saved=await sink.save(record,bytes,item,signal);if(saved?.duplicate){skip(saved.reason||'duplicate');continue;}}else{
    await atomic(join(dir,image_file),bytes);
    await atomic(join(dir,source_file),raw);await saveJSON(join(dir,prompt_file),{positive:r.text,negative:r.generation.negative,source:record.source});
    if(workflow_file)await saveJSON(join(dir,workflow_file),r.workflow);
    await saveJSON(join(dir,'records',item.id+'.json'),record);}
    rows.push(record);ids.add(item.id);hashes.add(image_sha256);texts.add(textHash);progress();
    console.log('saved '+rows.length+'/'+limit+' image '+item.id+' workflow='+Boolean(r.workflow));
   }
   const next=page.metadata?.nextCursor;if(typeof next!=='string'||!next||cursors.has(next)){report.stop_reason='no_next_cursor';break;}cursors.add(next);cursor=next;
  }
 }catch(e){if(signal?.aborted)report.stop_reason='cancelled';else report.error=e.message;}
 report.collected=rows.length;report.with_source_data=rows.filter(r=>r.source_file).length;report.comfyui_verified=rows.filter(r=>r.generation?.comfyui_evidence?.length).length;report.with_workflow=rows.filter(r=>r.workflow).length;report.with_visual_workflow=rows.filter(r=>r.workflow?.workflow).length;report.with_api_workflow=rows.filter(r=>r.workflow?.prompt).length;report.complete=rows.length>=limit;
 report.stop_reason=report.complete?'target_reached':signal?.aborted?'cancelled':report.error?'request_failure':report.pages>=maxPages?'page_limit_reached':report.stop_reason||'incomplete';
 if(!report.complete&&!report.error&&!signal?.aborted)report.error='Collection incomplete: '+report.stop_reason+'; collected '+rows.length+'/'+limit;
 if(!sink)await saveJSON(join(dir,'collection.json'),report);
 return {rows,report};
}
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export async function validate(dir,{rows,report}){
 const store=createStore(join(dir,'atlas.sqlite')),checks=[],cards=[];
 try{
  for(const r of rows){
   try{
    assert.match(r.image_file,new RegExp('^images/'+r.id+'\\.(png|jpeg|webp|gif)$'));
    const bytes=await readFile(join(dir,r.image_file));assert.equal(sha(bytes),r.image_sha256);assert.equal(imageMime(bytes),r.mime);
    if(r.source_file){
     assert.equal(r.source_file,'source-data/'+r.id+'.json');const raw=await readFile(join(dir,r.source_file));assert.equal(sha(raw),r.source_sha256);assert.equal(JSON.parse(raw).id,r.id);
     assert.equal(r.prompt_file,'prompts/'+r.id+'.json');const savedPrompt=await json(join(dir,r.prompt_file));assert.equal(savedPrompt.positive,r.text);assert.equal(savedPrompt.negative,r.generation.negative);
     if(r.workflow_file){assert.equal(r.workflow_file,'workflows/'+r.id+'.json');assert.deepEqual(await json(join(dir,r.workflow_file)),r.workflow);}
    }
    const image='data:'+r.mime+';base64,'+bytes.toString('base64');
    const added=store.add({text:r.text,source:r.source,image,generation:r.generation,workflow:r.workflow,title:r.simulation?'【模拟验证】'+r.text.split(',')[0]:''});
    const d=store.promptDetail(added.id,{limit:2000});assert.equal(d.original_text,r.text);assert.equal(store.image(added.id),image);assert.deepEqual(d.generation,JSON.parse(JSON.stringify(r.generation)));
    for(const kind of ['workflow','prompt'])assert.deepEqual(store.workflow(added.id,kind),r.workflow?.[kind]||null);
    for(const f of d.fragments)assert.equal(r.text.slice(f.start,f.end),f.text);
    assert.ok(d.fragments.length);
    const f=d.fragments.find(x=>x.text.length>2)||d.fragments[0];const hit=store.search({q:f.text}).some(x=>x.prompt_id===added.id);
    checks.push({id:r.id,pass:true,fragments:d.fragments.length,exact_text_search_hit:hit,workflow:!!r.workflow});
    cards.push('<article><img loading="lazy" src="'+(r.simulation?image:esc(r.image_file))+'"><div><h2>'+esc(d.title)+'</h2><small>'+esc(r.source)+'</small><p>'+esc(r.text)+'</p><p><b>负向：</b>'+esc(r.generation.negative)+'</p><p><b>ComfyUI：</b>'+esc(r.generation.comfyui_status==='confirmed'?'已确认':'未确认')+'</p><p><b>工作流：</b>'+(r.workflow?'已保存 · '+Object.keys(r.workflow).join(' / '):'未公开或不可提取')+'</p><details><summary>生成参数</summary><pre>'+esc(JSON.stringify(r.generation,null,2))+'</pre></details><details><summary>结构化片段 ('+d.fragments.length+')</summary>'+d.fragments.map(f=>'<p><b>'+esc(f.category_label)+'</b> · '+esc(f.text)+'</p>').join('')+'</details>'+(r.workflow?'<details><summary>工作流 JSON</summary><pre>'+esc(JSON.stringify(r.workflow,null,2))+'</pre></details>':'')+'</div></article>');
   }catch(e){checks.push({id:r.id,pass:false,error:e.message});}
  }
  const verification={...report,verified_at:new Date().toISOString(),passed:checks.filter(c=>c.pass).length,failed:checks.filter(c=>!c.pass).length,search_hits:checks.filter(c=>c.exact_text_search_hit).length,stats:store.stats(),checks,cloud_api_tested:false};
  await saveJSON(join(dir,'validation.json'),verification);
  const title=report.mode==='SIMULATION'?'模拟验证 · 非 Civitai 真实图片':'Civitai 真机采集验证';
  await atomic(join(dir,'preview.html'),'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data: file:; style-src \'unsafe-inline\'"><title>'+title+'</title><style>body{background:#f4f5f7;font:16px system-ui;color:#202832;margin:32px auto;max-width:1300px;padding:0 24px}h1{font-size:30px}header{background:white;border-radius:12px;padding:22px;margin-bottom:18px}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:18px}article{background:white;border:1px solid #dce1e8;border-radius:12px;overflow:hidden}article img{display:block;width:100%;height:200px;object-fit:contain;background:#222}article div{padding:18px}h2{font-size:18px}small{color:#5b687a;overflow-wrap:anywhere}p,pre{overflow-wrap:anywhere;white-space:pre-wrap}details{border-top:1px solid #ddd;padding:10px 0}summary{cursor:pointer}pre{font-size:12px;max-height:360px;overflow:auto}</style><header><h1>'+title+'</h1><p>目标 '+report.requested+' · 实际保存 '+report.collected+' · 验证通过 '+verification.passed+' · 工作流 '+report.with_workflow+' · 检索命中 '+verification.search_hits+'</p><p>'+esc(report.error||'本地规则解析验证；未调用云端模型。')+'</p></header><main>'+cards.join('')+'</main></html>');
  return verification;
 }finally{store.close();}
}
// Valid, deterministic PNG test fixtures, intentionally abstract rather than AI-generated photographs.
function crc(b){let c=0xffffffff;for(const v of b){c^=v;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
function chunk(type,body){const t=Buffer.from(type),h=Buffer.alloc(4),tail=Buffer.alloc(4);h.writeUInt32BE(body.length);tail.writeUInt32BE(crc(Buffer.concat([t,body])));return Buffer.concat([h,t,body,tail]);}
function fixturePNG(n,graph){const w=320,h=200,head=Buffer.alloc(13);head.writeUInt32BE(w);head.writeUInt32BE(h,4);head[8]=8;head[9]=2;const raw=Buffer.alloc(h*(1+w*3));for(let y=0;y<h;y++)for(let x=0;x<w;x++){const p=y*(1+w*3)+1+x*3;raw[p]=(x+n*43)%256;raw[p+1]=(y+n*67)%256;raw[p+2]=(x+y+n*23)%256;}
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',head),...(graph?[chunk('tEXt',Buffer.from('prompt\0'+JSON.stringify(graph)))]:[]),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);}
export function demoFetch(){
 const texts=['portrait, looking over shoulder, soft side lighting, shallow depth of field','full body, hands in pockets, urban street, cinematic lighting','close-up, silver eye makeup, windblown hair, warm sunlight'];
 const graph={'1':{class_type:'CLIPTextEncode',inputs:{text:texts[0]}},'2':{class_type:'CLIPTextEncode',inputs:{text:'blurry'}},'3':{class_type:'KSampler',inputs:{positive:['1',0],negative:['2',0],seed:42,steps:20,cfg:7}}};
 const items=texts.map((text,i)=>({id:i+1,type:'image',browsingLevel:1,nsfw:false,url:'https://image.civitai.com/fixture/'+(i+1),width:320,height:200,username:'SIMULATED',meta:{prompt:text,negativePrompt:'blurry',seed:i+42,steps:20,cfgScale:7,...(i===1?{workflow:{nodes:[{id:1,type:'CLIPTextEncode',widgets_values:[text]}],links:[]}}:{})}}));
 return async u=>u.hostname==='civitai.com'?Response.json({items,metadata:{}}):new Response(fixturePNG(Number(u.pathname.split('/').at(-1)),u.pathname.endsWith('/1')?graph:null));
}
export async function main({krea2=false}={}){
 const args=process.argv.slice(2);if(args.some((a,i)=>!['--demo','--limit','--max-pages','--include-unverified','--require-comfyui'].includes(a)&&!['--limit','--max-pages'].includes(args[i-1])))throw Error(krea2?'Usage: node scripts/collect-krea2.mjs [--limit 100] [--max-pages 100] [--require-comfyui]':'Usage: node scripts/collect-civitai.mjs [--demo] [--limit 100] [--max-pages 30]');
 const demo=args.includes('--demo'),get=(k,d)=>args.includes(k)?Number(args[args.indexOf(k)+1]):d;
 const limit=get('--limit',demo?3:100),maxPages=get('--max-pages',krea2?100:30);
 if(!Number.isSafeInteger(limit)||limit<1||!Number.isSafeInteger(maxPages)||maxPages<1)throw Error('limit/max-pages must be positive safe integers');
 const includeUnverified=args.includes('--include-unverified'),strict=args.includes('--require-comfyui');
 if((includeUnverified||strict)&&!krea2||includeUnverified&&strict)throw Error('ComfyUI mode flags are only for collect-krea2.mjs and cannot be combined');
 if(demo&&krea2)throw Error('Use npm test for Krea 2 fixtures; this entry point collects real data');
 const profile=krea2?{...KREA2_PROFILE,comfyPolicy:strict?'strict':'prefer'}:DEFAULT_PROFILE;
 const dir=join(root,krea2?(strict?'krea2-top':'krea2-top-all'):demo?'demo':'live');
 const result=await collect({dir,limit,maxPages,demo,profile,...(demo?{fetcher:demoFetch(),delay:0}:{})});
 const verification=await validate(dir,result);console.log(JSON.stringify({directory:dir,mode:verification.mode,collected:verification.collected,passed:verification.passed,with_workflow:verification.with_workflow,with_source_data:verification.with_source_data,comfyui_verified:verification.comfyui_verified,pages:verification.pages,skipped:verification.skipped,redirect_hosts:verification.redirect_hosts,stop_reason:verification.stop_reason,error:verification.error}));
 if(!verification.complete||verification.failed||verification.passed!==verification.collected)process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)await main();
