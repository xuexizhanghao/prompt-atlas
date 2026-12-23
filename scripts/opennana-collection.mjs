// Shared incremental collector for public GitHub snapshots and visible website detail pages.
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {limitedBody,imageMime} from '../server/civitai.mjs';
import {normalizeItem} from './collect-opennana.mjs';
import {robotPolicy} from './collect-zzai.mjs';
const origin='https://opennana.com',gallery='/awesome-prompt-gallery',raw='https://raw.githubusercontent.com/songguoxs/gpt4o-image-prompts/master/';
const sha=b=>createHash('sha256').update(b).digest('hex');
const maxImage=5*1024*1024;
export function openNanaDetail(value){
 const u=new URL(value);if(u.protocol!=='https:'||!['opennana.com','www.opennana.com'].includes(u.hostname)||u.port||u.username||u.password||!/^\/awesome-prompt-gallery\/[A-Za-z0-9][A-Za-z0-9_-]{0,179}\/?$/.test(u.pathname))throw Error('仅允许 OpenNana 公开图片详情页');
 return origin+u.pathname.replace(/\/$/,'');
}
export function parseOpenNana(mode,html,url){
 const r=spawnSync('python3',[fileURLToPath(new URL('./opennana-html.py',import.meta.url)),mode,url],{input:html,encoding:'utf8',timeout:15000,maxBuffer:12*1024*1024,env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}});
 if(r.error)throw Error('HTML parser unavailable: '+r.error.message);
 let data;try{data=JSON.parse(r.stdout);}catch{throw Error('HTML parser failed');}if(r.status!==0||data.error)throw Error(data.error||'HTML parser failed');return data;
}
function websiteRow(url,item,language){
 const slug=url.split('/').pop(),id=slug.replace(/^prompt-(?=\d+$)/,'');
 const text=item.prompts[language]||item.prompts.zh||item.prompts.en,primary=item.prompts[language]?language:item.prompts.zh?'zh':'en';
 const alternate=item.prompts[primary==='zh'?'en':'zh']||'';
 return {id,source:url,title:item.title.slice(0,120),text,alternate,images:item.images,prompts:Object.values(item.prompts),generation:{format:'opennana',source_id:id,primary_language:primary,alternate_prompt:alternate,alternate_language:alternate?(primary==='zh'?'en':'zh'):'',author:item.author,original_source:item.original_source,base_model:item.model,tags:item.tags,models:item.model?[item.model]:[],access_status:'public_visible_prompt',parameters:{},negative:''}};
}
export function createOpenNanaRequest({fetcher=fetch,signal,delay=1200}={}){
 const robots=new Map();let last=0;
 return async function request(value,max,{web=false,robot=false,image=false}={}){
  const u=new URL(value);
  const allowed=web?['opennana.com','img.opennana.com']:['raw.githubusercontent.com'];
  if(u.protocol!=='https:'||!allowed.includes(u.hostname)||u.port||u.username||u.password)throw Error('unapproved image or page host');
  let wait=delay;
  if(web&&!robot){
   if(!robots.has(u.origin)){
    const b=await request(u.origin+'/robots.txt',512*1024,{web:true,robot:true});
    const txt=b.toString('utf8');if(/^\s*</.test(txt))throw Error('robots.txt response is not text');robots.set(u.origin,txt);
   }
   const policy=robotPolicy(robots.get(u.origin),u.pathname+u.search);if(!policy.allowed)throw Error('robots.txt disallows '+u.pathname);if(policy.delay>60000)throw Error('robots crawl delay exceeds budget');wait=Math.max(wait,policy.delay);
  }
  signal?.throwIfAborted();await sleep(Math.max(0,wait-(Date.now()-last)),undefined,{signal});last=Date.now();
  let r;try{r=await fetcher(u,{redirect:'error',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(25000)]):AbortSignal.timeout(25000),headers:{'User-Agent':'PromptAtlasCollector/1.0',Accept:image?'image/*':'*/*'}});}catch(e){throw Error('network: '+(e.cause?.code||e.message));}
  if(robot&&[404,410].includes(r.status)){await r.body?.cancel();return Buffer.alloc(0);}
  if(!r.ok){await r.body?.cancel();throw Error('HTTP '+r.status);}
  return limitedBody(r,max);
 }
}
export async function collectOpenNanaIncremental({channel='github',limit=100,maxPages=10,urls=[],baseModel='',preferredLanguage='zh',fetcher=fetch,signal,delay=1200,sink,onProgress=()=>{}}){
 if(!sink)throw Error('collection sink required');
 const report={collected:0,passed:0,pages:0,attempted:0,skipped:{},complete:false,error:null};
 const progress=()=>onProgress({...report,skipped:{...report.skipped}});
 const skip=k=>{report.skipped[k]=(report.skipped[k]||0)+1;progress();};
 const request=createOpenNanaRequest({fetcher,signal,delay});
 const fatal=e=>/^network:|^HTTP (401|403|429|5\d\d)|^robots|^HTML parser unavailable|^save failed/.test(e.message);
 async function process(row,item){
  if(!row.text||row.text.length>30000)throw Error('missing_or_oversized_prompt');
  if(baseModel&&!String(row.generation.base_model).toLowerCase().includes(baseModel.toLowerCase())){skip('model_mismatch');return;}
  row.generation={...row.generation,collection_channel:channel,source_channels:[channel],source_urls:{website:row.source,...(channel==='github'?{github:row.generation.dataset_url}:{})}};
  const prior=sink.existing({id:row.id,source:row.source,text:row.text,alternate:row.alternate,generation:row.generation});
  if(prior){skip(prior);return;}
  let bytes,mime,imageUrl;
  for(const candidate of row.images){
   const url=channel==='github'?raw+candidate:candidate;
   try{const b=await request(url,maxImage,{web:channel==='website',image:true}),m=imageMime(b);if(m){bytes=b;mime=m;imageUrl=url;break;}}
   catch(e){if(fatal(e))throw e;}
  }
  if(!bytes){skip('image_unavailable');return;}
  const hash=sha(bytes),dup=sink.existing({id:row.id,source:row.source,text:row.text,alternate:row.alternate,hash,generation:row.generation});if(dup){skip(dup);return;}
  const record={...row,mime,image_url:imageUrl,image_sha256:hash,generation:{...row.generation,example_images:row.images.map(x=>channel==='github'?raw+x:x)}};
  signal?.throwIfAborted();let saved;try{saved=await sink.save(record,bytes,item,signal);}catch(e){throw Error('save failed: '+e.message);}
  if(saved.duplicate){skip(saved.reason||'duplicate');return;}report.collected++;report.passed++;progress();
 }
 async function attempt(fn){report.attempted++;try{await fn();}catch(e){signal?.throwIfAborted();if(fatal(e))throw e;skip(e.message);}}
 try{
  if(channel==='github'){
   const dataset=JSON.parse((await request(raw+'data/prompts.json',12*1024*1024)).toString('utf8'));
   if(!Array.isArray(dataset.items)||dataset.items.length>10000)throw Error('invalid dataset');
   report.pages=1;report.dataset_total=dataset.items.length;progress();
   for(const item of dataset.items){signal?.throwIfAborted();if(report.collected>=limit)break;await attempt(()=>process(normalizeItem(item,{language:preferredLanguage,model:baseModel}),item));}
  }else{
   let links=urls.map(openNanaDetail);
   if(!links.length){
    const url=origin+gallery+'?media_type=image';
    const html=(await request(url,8*1024*1024,{web:true})).toString('utf8');report.pages=1;progress();links=parseOpenNana('links',html,url).map(openNanaDetail);
    if(!links.length){
     // The gallery page is client-rendered; fall back to the sitemap that robots.txt publicly advertises.
     try{
      const xml=(await request(origin+'/sitemap.xml',4*1024*1024,{web:true})).toString('utf8');report.pages++;progress();
      links=[...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map(m=>{try{return openNanaDetail(m[1].replace(/&amp;/g,'&'));}catch{return null;}}).filter(Boolean);
     }catch(e){signal?.throwIfAborted();if(fatal(e))throw e;skip('sitemap_unavailable');}
     if(!links.length)skip('no_public_detail_links');
    }
   }
   const seen=new Set();for(const url of links){signal?.throwIfAborted();if(report.collected>=limit||report.pages>=maxPages)break;if(seen.has(url))continue;seen.add(url);
    await attempt(async()=>{report.pages++;progress();const rawHtml=(await request(url,8*1024*1024,{web:true})).toString('utf8'),parsed=parseOpenNana('detail',rawHtml,url);await process(websiteRow(url,parsed,preferredLanguage),{raw:rawHtml,prompts:parsed.prompts});});
   }
  }
 }catch(e){if(!signal?.aborted)report.error=e.message;}
 report.complete=report.collected>=limit;report.stop_reason=report.complete?'target_reached':signal?.aborted?'cancelled':report.error?'request_failure':report.pages>=maxPages?'page_limit_reached':'no_next_cursor';
 if(!report.complete&&!signal?.aborted&&!report.error)report.error='公开数据已扫描结束，未达到目标；可指定更多详情链接或提高扫描上限';
 progress();return report;
}
