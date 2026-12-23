import {mkdir,readFile,writeFile,rename,readdir} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {createHash} from 'node:crypto';
import {limitedBody,imageMime} from '../server/civitai.mjs';
import {createStore} from '../server/store.mjs';
import assert from 'node:assert/strict';
const here=dirname(fileURLToPath(import.meta.url));
const root=resolve(here,'../data/civitai-validation/zzai');
const PAGE_HOSTS=new Set(['www.zzai.app','zzai.app','www.openzhenzhen.com','openzhenzhen.com']);
const IMAGE_HOSTS=new Set([...PAGE_HOSTS,'rh-images-tos.xiaoyaoyou.com']);
const agent='PromptAtlasCollector';
const samples=['moss-image-2626','pg-opennana-14552-v001-c76572cb','pg-opennana-9818-v001-c38e391f'].map(x=>'https://www.zzai.app/prompt-gallery/'+x);
const sha=x=>createHash('sha256').update(x).digest('hex');
const maxImage=5*1024*1024,maxHtml=8*1024*1024;
async function atomic(path,buf){const tmp=path+'.tmp';await writeFile(tmp,buf);await rename(tmp,path);}
const save=(path,x)=>atomic(path,JSON.stringify(x,null,2));
function safeUrl(value,kind){
 const u=new URL(value),allowed=kind==='image'?IMAGE_HOSTS:PAGE_HOSTS;
 if(u.protocol!=='https:'||!allowed.has(u.hostname)||u.port||u.username||u.password)throw Error('unapproved '+kind+' host: '+u.hostname);
 if(kind==='page'&&!/^\/prompt-gallery\/(?:archive\/all|[A-Za-z0-9][A-Za-z0-9_-]{1,180})\/?$/.test(u.pathname))throw Error('unexpected gallery path');
 return u;
}
export function parseHtml(mode,html,url){
 const result=spawnSync('python3',[join(here,'zzai-html.py'),mode,String(url)],{input:html,encoding:'utf8',maxBuffer:16*1024*1024,timeout:15000});
 if(result.error)throw Error('Python 3 parser unavailable: '+result.error.message);
 let out;try{out=JSON.parse(result.stdout);}catch{throw Error('HTML parser failed');}
 if(result.status!==0||out.error)throw Error(out.error||'HTML parser failed');
 return out;
}
// Respect the most specific robots group and the longest matching allow/disallow rule.
export function robotPolicy(text,path){
 const groups=[];let group={agents:[],rules:[],delay:0};
 for(const line of text.split(/\r?\n/)){
  const m=line.replace(/#.*$/,'').match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/);if(!m)continue;
  const key=m[1].toLowerCase(),value=m[2];
  if(key==='user-agent'){
   if(group.rules.length||group.delay){groups.push(group);group={agents:[],rules:[],delay:0};}
   group.agents.push(value.toLowerCase());
  }else if(group.agents.length&&['allow','disallow'].includes(key)&&value){group.rules.push({allow:key==='allow',rule:value});}
  else if(key==='crawl-delay'&&group.agents.length&&Number.isFinite(Number(value)))group.delay=Math.max(0,Number(value)*1000);
 }
 groups.push(group);
 const specificity=g=>Math.max(-1,...g.agents.map(a=>a==='*'?0:agent.toLowerCase().startsWith(a)?a.length:-1));
 const high=Math.max(-1,...groups.map(specificity)),selected=high<0?[]:groups.filter(g=>specificity(g)===high);
 const matches=[];
 for(const g of selected)for(const r of g.rules){
  const end=r.rule.endsWith('$'),pattern=(end?r.rule.slice(0,-1):r.rule).split('*').map(p=>p.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('.*');
  if(new RegExp('^'+pattern+(end?'$':'')).test(path))matches.push({...r,length:r.rule.replace(/[*$]/g,'').length});
 }
 matches.sort((a,b)=>b.length-a.length||Number(b.allow)-Number(a.allow));
 return {allowed:!matches.length||matches[0].allow,delay:Math.max(0,...selected.map(g=>g.delay))};
}
export function createZZAIRequest({fetcher=fetch,delay=1200,signal,checkedRobots={}}={}){
 const robots=new Map();let lastRequest=0;
 async function request(u,kind,max){
  for(let attempt=0;;attempt++){
   try{return await requestOnce(u,kind,max);}
   catch(e){
    signal?.throwIfAborted();
    if(!e.retryable||attempt>=2)throw e;
    console.warn('ZZAI 请求失败，准备重试 '+(attempt+1)+'/2: '+e.message);
    await sleep(Math.max(delay,1000)*2**attempt,undefined,{signal});
   }
  }
 }
 async function requestOnce(u,kind,max){
  for(let hop=0;hop<=3;hop++){
   signal?.throwIfAborted();
   if(kind!=='robots'){
    const p=await getRobots(u);
    const policy=robotPolicy(p,u.pathname+u.search);
    if(!policy.allowed)throw Error('robots.txt disallows '+u.hostname+u.pathname);
    if(policy.delay>60000)throw Error('robots crawl delay exceeds trial budget');
    await sleep(Math.max(0,Math.max(delay,policy.delay)-(Date.now()-lastRequest)),undefined,{signal});
   }else await sleep(Math.max(0,delay-(Date.now()-lastRequest)),undefined,{signal});
   const timeout=AbortSignal.timeout(20000);
   const requestSignal=signal?AbortSignal.any([signal,timeout]):timeout;
   let r;
   try{
    lastRequest=Date.now();
    r=await fetcher(u,{redirect:'manual',signal:requestSignal,headers:{'User-Agent':agent+'/1.0',Accept:kind==='image'?'image/*':'text/html,text/plain'}});
    if(r.ok)return await limitedBody(r,max);
   }catch(e){
    signal?.throwIfAborted();
    const code=e.cause?.code||(typeof e.code==='string'?e.code:undefined);
    const retryable=timeout.aborted||e.name==='TimeoutError'||['ETIMEDOUT','ECONNRESET','EAI_AGAIN','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET'].includes(code);
    if(r&&!retryable)throw e;
    throw Object.assign(Error('network: '+u.hostname+': '+(code||e.message)),{retryable});
   }
   if(kind==='robots'&&[404,410].includes(r.status)){await r.body?.cancel();return Buffer.alloc(0);}
   const loc=r.headers.get('location');await r.body?.cancel();
   if([301,302,303,307,308].includes(r.status)&&loc&&hop<3){
    const next=new URL(loc,u);if(kind==='robots'){
     if(next.protocol!=='https:'||next.hostname!==u.hostname||next.port||next.username||next.password||next.pathname!=='/robots.txt')throw Error('unverified robots redirect');
    }else safeUrl(next,kind);
    u=next;continue;
   }
   throw Error('HTTP '+r.status+' from '+u.hostname);
  }
  throw Error('redirect limit exceeded');
 }
 async function getRobots(u){
  if(!robots.has(u.origin)){
   const txt=(await request(new URL('/robots.txt',u),'robots',512*1024)).toString('utf8');
   if(/^\s*<(?:!doctype|html)/i.test(txt))throw Error('robots.txt did not return robots text at '+u.hostname);
   robots.set(u.origin,txt);checkedRobots[u.origin]='checked';
  }
  return robots.get(u.origin);
 }
 return request;
}
export function fetchZZAIDetail(request,source){
 return request(safeUrl(source,'page'),'page',maxHtml);
}
export async function collectZZAI({dir=root,limit=3,startPage=2,archive=false,maxPages=3,urls=samples,fetcher=fetch,delay=1200,sink=null,signal,onProgress=()=>{},baseModel='',preferredLanguage='zh'}={}){
 if(!Number.isSafeInteger(limit)||limit<1||!Number.isSafeInteger(startPage)||startPage<1||!Number.isSafeInteger(maxPages)||maxPages<1)throw Error('invalid limit/start-page/max-pages');
 if(!sink)for(const name of ['images','source-data','prompts','records'])await mkdir(join(dir,name),{recursive:true});
 const report={mode:'LIVE_ZZAI',requested:limit,started_at:new Date().toISOString(),pages:0,attempted:0,collected:0,passed:0,skipped:{},error:null,complete:false,robots:{},cloud_api_tested:false};
 const rows=[];
 const progress=()=>onProgress({pages:report.pages,collected:rows.length,skipped:{...report.skipped}});
 const skip=k=>{report.skipped[k]=(report.skipped[k]||0)+1;progress();};
 if(!sink)for(const f of await readdir(join(dir,'records')))if(/^[a-f0-9]{24}\.json$/.test(f))rows.push(JSON.parse(await readFile(join(dir,'records',f),'utf8')));
 const ids=new Set(rows.map(x=>x.id)),imageHashes=new Set(rows.map(x=>x.image_sha256)),promptHashes=new Set(rows.map(x=>sha(x.text)));
 const request=createZZAIRequest({fetcher,delay,signal,checkedRobots:report.robots});
 const store=sink?null:createStore(join(dir,'atlas.sqlite'));
 function index(row,bytes){
  assert.equal(sha(bytes),row.image_sha256);
  const added=store.add({title:row.title,text:row.text,source:row.source,image:'data:'+row.mime+';base64,'+bytes.toString('base64'),generation:row.generation});
  const detail=store.promptDetail(added.id,{limit:2000});
  assert.equal(detail.original_text,row.text);
  assert.equal(store.image(added.id),'data:'+row.mime+';base64,'+bytes.toString('base64'));
  assert.ok(detail.fragments.length>0);
  for(const f of detail.fragments)assert.equal(row.text.slice(f.start,f.end),f.text);
  return added.id;
 }
 async function verify(row){
  assert.match(row.id,/^[a-f0-9]{24}$/);assert.match(row.image_file,new RegExp('^images/'+row.id+'\\.(png|jpeg|webp|gif)$'));
  assert.equal(row.source_file,'source-data/'+row.id+'.html.txt');assert.equal(row.prompt_file,'prompts/'+row.id+'.json');
  const [bytes,html,prompt]=await Promise.all([readFile(join(dir,row.image_file)),readFile(join(dir,row.source_file)),readFile(join(dir,row.prompt_file),'utf8')]);
  assert.equal(sha(html),row.source_sha256);assert.equal(JSON.parse(prompt)[row.language],row.text);assert.equal(imageMime(bytes),row.mime);
  return index(row,bytes);
 }
 async function one(value){
  const u=safeUrl(value,'page'),id=sha(u.pathname.replace(/\/$/,'')).slice(0,24);if(ids.has(id)){skip('existing_id');return;}
  const prior=sink?.existing({id,source:String(u)});if(prior){skip(prior);return;}
  report.attempted++;
  const raw=await request(u,'page',maxHtml),parsed=parseHtml('detail',raw.toString('utf8'),u);
  if(baseModel&&!parsed.model.toLowerCase().includes(baseModel.toLowerCase())){skip('base_model_mismatch_or_missing');return;}
  const language=parsed.prompts[preferredLanguage]?preferredLanguage:parsed.prompts.zh?'zh':'en',text=parsed.prompts[language];
  if(!text||text.length>30000||Object.values(parsed.prompts).some(x=>x.length>30000))throw Error('missing or oversized prompt');
  if(promptHashes.has(sha(text))){skip('existing_prompt');return;}
  const existing=sink?.existing({id,source:String(u),text,alternate:parsed.prompts[language==='zh'?'en':'zh']});if(existing){skip(existing);return;}
  let bytes,mime,imageUrl,lastError;
  for(const value of parsed.images){
   try{const image=safeUrl(value,'image');bytes=await request(image,'image',maxImage);mime=imageMime(bytes);if(!mime)throw Error('invalid image signature');imageUrl=String(image);break;}
   catch(e){lastError=e; if(/^HTTP (401|403|429|5\d\d)|^robots.txt|^network:/.test(e.message))throw e;bytes=null;}
  }
  if(!bytes||!mime)throw lastError||Error('no allowed image');
  const hash=sha(bytes);if(imageHashes.has(hash)){skip('existing_image');return;}
  const duplicate=sink?.existing({id,source:String(u),text,hash});if(duplicate){skip(duplicate);return;}
  const image_file='images/'+id+'.'+mime.split('/')[1],source_file='source-data/'+id+'.html.txt',prompt_file='prompts/'+id+'.json';
  const row={id,title:parsed.title,text,language,source:String(u),image_url:imageUrl,image_file,mime,image_sha256:hash,source_file,source_sha256:sha(raw),prompt_file,generation:{format:'zzai',source_id:id,primary_language:language,base_model:parsed.model,models:parsed.model?[parsed.model]:[],tags:parsed.tags,negative:'',source_data_file:source_file,prompt_file,alternate_prompt:parsed.prompts[language==='zh'?'en':'zh']||'',alternate_language:language==='zh'?'en':'zh',parameters:{}}};
  signal?.throwIfAborted();
  if(sink){let result;try{result=await sink.save(row,bytes,{raw,prompts:parsed.prompts},signal);}catch(e){throw Error('save failed: '+e.message);}
   if(result?.duplicate){skip(result.reason||'duplicate');return;}report.passed++;
  }else{await atomic(join(dir,image_file),bytes);await atomic(join(dir,source_file),raw);await save(join(dir,prompt_file),parsed.prompts);
  await save(join(dir,'records',id+'.json'),row);await verify(row);}
  rows.push(row);ids.add(id);imageHashes.add(hash);promptHashes.add(sha(text));progress();
  console.log('saved '+rows.length+'/'+limit+' '+row.title+' ['+Object.keys(parsed.prompts).join(',')+']');
 }
 async function processList(list){
  for(const url of list){signal?.throwIfAborted();if(rows.length>=limit)break;try{await one(url);}catch(e){
   signal?.throwIfAborted();
   if(/^HTTP (401|403|429|5\d\d)|^network:|^robots|^unverified robots|^Python 3|^save failed/.test(e.message))throw e;
   skip(e.message);console.warn('skipped: '+e.message);
  }}
 }
 try{
  if(rows.length<limit){
   if(!archive)await processList(urls);
   else for(let p=BigInt(startPage);report.pages<maxPages&&rows.length<limit;p++){
    const u=new URL('https://www.zzai.app/prompt-gallery/archive/all');u.searchParams.set('page',String(p));
    const raw=await request(u,'page',maxHtml);report.pages++;progress();const links=parseHtml('links',raw.toString('utf8'),u);
    if(!sink)await atomic(join(dir,'source-data','archive-'+p+'.html.txt'),raw);
    if(!links.length){skip('no detail links');report.stop_reason='no_next_cursor';break;}await processList(links);
   }
  }
 }catch(e){if(signal?.aborted)report.stop_reason='cancelled';else report.error=e.message;}
 try{
  if(!sink)for(const row of rows){try{await verify(row);report.passed++;}catch(e){skip('verification_failed');report.error??=e.message;}}
  report.collected=rows.length;if(store)report.stats=store.stats();report.complete=rows.length>=limit&&report.passed===rows.length;report.finished_at=new Date().toISOString();
  report.stop_reason=report.complete?'target_reached':signal?.aborted?'cancelled':report.error?'request_failure':report.stop_reason||(archive&&report.pages>=maxPages?'page_limit_reached':'no_next_cursor');
  if(!report.complete&&!report.error&&!signal?.aborted)report.error='target not reached; saved '+rows.length+'/'+limit;
  if(!sink)await save(join(dir,'validation.json'),report);
  return report;
 }finally{store?.close();}
}
async function main(){
 const args=process.argv.slice(2),flags=['--archive'],values=['--limit','--start-page','--max-pages','--url'];
 const options={urls:[]};
 for(let i=0;i<args.length;i++){const k=args[i];if(flags.includes(k)){options.archive=true;continue;}if(!values.includes(k)||!args[i+1])throw Error('Usage: node --use-env-proxy scripts/collect-zzai.mjs [--limit 3] [--archive --start-page 2 --max-pages 3] [--url URL]');const v=args[++i];if(k==='--url')options.urls.push(v);else options[{'--limit':'limit','--start-page':'startPage','--max-pages':'maxPages'}[k]]=Number(v);}
 if(!options.urls.length)delete options.urls;if(options.limit>3&&!options.archive&&!options.urls)throw Error('Use --archive explicitly to collect more than the 3 trial samples');
 const r=await collectZZAI(options);console.log(JSON.stringify({directory:root,...r}));if(!r.complete)process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)await main();
