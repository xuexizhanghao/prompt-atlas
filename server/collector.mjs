import {randomUUID} from 'node:crypto';
import {mkdir,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {collect} from '../scripts/collect-civitai.mjs';
import {collectOpenNanaIncremental,openNanaDetail} from '../scripts/opennana-collection.mjs';
import {collectZZAI} from '../scripts/collect-zzai.mjs';

export function collectionOptions(input={}){
 const integer=(v,fallback,min,max,label)=>{v=v??fallback;if(!Number.isSafeInteger(v)||v<min||v>max)throw Error(max===Number.MAX_SAFE_INTEGER?label+'必须为正安全整数':label+'必须为 '+min+'–'+max+' 的整数');return v;};
 const provider=input.provider??'civitai';
 if(!['civitai','zzai','opennana'].includes(provider))throw Error('采集来源无效');
 if(provider==='opennana'){
  const {channel='github',baseModel='',preferredLanguage='zh',urls=[]}=input;
  if(!['github','website'].includes(channel)||typeof baseModel!=='string'||baseModel.length>100||!['zh','en'].includes(preferredLanguage)||!Array.isArray(urls)||urls.length>200)throw Error('OpenNana 采集参数无效');
  return {provider,channel,limit:integer(input.limit,100,1,Number.MAX_SAFE_INTEGER,'新增数量'),maxPages:integer(input.maxPages,100,1,Number.MAX_SAFE_INTEGER,'最大扫描页数'),baseModel:baseModel.trim(),preferredLanguage,urls:urls.map(openNanaDetail)};
 }
 if(provider==='zzai'){
  const limit=integer(input.limit,100,1,Number.MAX_SAFE_INTEGER,'新增数量'),maxPages=integer(input.maxPages,10,1,Number.MAX_SAFE_INTEGER,'最大扫描页数'),startPage=integer(input.startPage,2,1,10000,'起始页');
  const {baseModel='',preferredLanguage='zh',urls=[]}=input;
  if(typeof baseModel!=='string'||baseModel.length>100||!['zh','en'].includes(preferredLanguage)||!Array.isArray(urls)||urls.length>100)throw Error('ZZAI 采集参数无效');
  for(const value of urls){let u;try{u=new URL(value);}catch{throw Error('无效的 ZZAI 作品链接');}if(u.protocol!=='https:'||!['www.zzai.app','zzai.app','www.openzhenzhen.com','openzhenzhen.com'].includes(u.hostname)||u.port||u.username||u.password||!/^\/prompt-gallery\/[A-Za-z0-9][A-Za-z0-9_-]{1,180}\/?$/.test(u.pathname)||['archive','all','search'].includes(u.pathname.split('/')[2]))throw Error('仅允许 ZZAI 的公开图片详情页链接');}
  return {provider,limit,maxPages,startPage,archive:urls.length===0,urls,baseModel:baseModel.trim(),preferredLanguage};
 }
 const limit=integer(input.limit,100,1,Number.MAX_SAFE_INTEGER,'新增数量'),maxPages=integer(input.maxPages,30,1,Number.MAX_SAFE_INTEGER,'最大扫描页数');
 const {sort='Most Collected',period='Year',baseModel='',comfyPolicy='prefer',includePG13=false}=input;
 if(!['Newest','Most Collected','Most Reactions','Most Comments','Oldest'].includes(sort)||!['AllTime','Year','Month','Week','Day'].includes(period)||!['any','prefer','strict'].includes(comfyPolicy)||typeof baseModel!=='string'||baseModel.length>100||typeof includePG13!=='boolean')throw Error('采集参数无效');
 return {provider,limit,maxPages,profile:{sort,period,baseModel:baseModel.trim(),comfyPolicy,includePG13}};
}

export const MAX_CONCURRENT_JOBS=5,MAX_JOB_HISTORY=30;
export function createCollector(store,dataRoot,{fetcher=fetch,delay=1000,zzaiDelay=1200,onSaved=()=>{},maxConcurrent=MAX_CONCURRENT_JOBS}={}){
 // Task list: every job runs independently so several sources/tasks can pull images at the same time.
 const tasks=new Map();// id -> {job,controller,pending}
 const isActive=job=>['running','cancelling'].includes(job.state);
 const list=()=>[...tasks.values()].map(t=>structuredClone(t.job)).reverse();
 const status=()=>{const last=[...tasks.values()].at(-1);return last?structuredClone(last.job):null;};
 const active=()=>[...tasks.values()].some(t=>isActive(t.job));
 const activeCount=()=>[...tasks.values()].filter(t=>isActive(t.job)).length;
 async function run(job,options,id,signal){
  try{
   // Existing records have no image hash until first collection; backfill without touching images or prompts.
   store.prepareImageHashes();
   const provider=options.provider,zzai=provider==='zzai',opennana=provider==='opennana',html=zzai||opennana&&options.channel==='website';
   const sink={
    existing:query=>{const reason=store.collectionDuplicate({...query,provider});if(reason==='existing_id'&&opennana&&query.generation)store.mergeOpenNanaSource(query.id,query.generation);return reason;},
    async save(record,bytes,item,signal){
     const dir='import-sources/'+provider+'-web/'+id+'/'+record.id,absolute=join(dataRoot,dir);
     const files={source:html?'source.html.txt':'source.json',prompt:'prompt.json',record:'record.json',...(record.workflow?{workflow:'workflow.json'}:{})};
     const refs=Object.fromEntries(Object.entries(files).map(([key,name])=>[key,dir+'/'+name]));
     const generation={...record.generation,source_artifacts:refs,source_data_file:refs.source,prompt_file:refs.prompt,...(refs.workflow?{workflow_file:refs.workflow}:{}),image_sha256:record.image_sha256,imported_dataset:provider+'-web'};
     const content={source:html?item.raw:item,prompt:html?item.prompts:opennana?{primary:record.text,alternate:record.alternate,all:record.prompts}:{positive:record.text,negative:generation.negative,source:record.source},record:{...record,generation},workflow:record.workflow};
     try{
      await mkdir(absolute,{recursive:true});
      for(const [key,name] of Object.entries(files))await writeFile(join(absolute,name),html&&key==='source'?content[key]:JSON.stringify(content[key],null,2),{mode:0o600,flag:'wx'});
      signal?.throwIfAborted();
      const result=store.saveCollected({title:record.title,text:record.text,source:record.source,generation,workflow:record.workflow,image:'data:'+record.mime+';base64,'+bytes.toString('base64')});
      if(result.duplicate)await rm(absolute,{recursive:true,force:true});
      else{try{onSaved();}catch{}}
      return result;
     }catch(e){await rm(absolute,{recursive:true,force:true});throw e;}
    }
   };
   const args={...options,sink,fetcher,delay:zzai||opennana&&options.channel==='website'?zzaiDelay:delay,signal,onProgress:p=>Object.assign(job,p)};
   const report=opennana?await collectOpenNanaIncremental(args):zzai?await collectZZAI(args):(await collect(args)).report;
   Object.assign(job,{state:report.complete?'completed':signal.aborted?'cancelled':report.stop_reason==='request_failure'?'failed':'incomplete',collected:report.collected,pages:report.pages,skipped:report.skipped,with_workflow:report.with_workflow,error:report.error,stop_reason:report.stop_reason});
  }catch(e){Object.assign(job,{state:signal.aborted?'cancelled':'failed',error:signal.aborted?null:e.message});}
  finally{job.finished_at=new Date().toISOString();}
 }
 function prune(){const finished=[...tasks].filter(([,t])=>!isActive(t.job));for(const [id] of finished.slice(0,Math.max(0,finished.length-MAX_JOB_HISTORY)))tasks.delete(id);}
 function cancelOne(t){if(t&&isActive(t.job)){t.job.state='cancelling';t.controller.abort();}}
 return {
  status,active,list,
  start(input){
   if(activeCount()>=maxConcurrent)throw Object.assign(Error('同时运行的采集任务已达上限（'+maxConcurrent+' 个），请等待或停止部分任务'),{status:409});
   const options=collectionOptions(input),id=randomUUID(),controller=new AbortController();
   const job={id,state:'running',...options,collected:0,pages:0,skipped:{},started_at:new Date().toISOString()};
   tasks.set(id,{job,controller,pending:Promise.resolve().then(()=>run(job,options,id,controller.signal))});prune();return structuredClone(job);
  },
  // With an id cancels that task; without one cancels every running task.
  cancel(id){if(id!==undefined){if(!tasks.has(id))throw Object.assign(Error('任务不存在'),{status:404});cancelOne(tasks.get(id));}else for(const t of tasks.values())cancelOne(t);return status();},
  async stop(){for(const t of tasks.values())cancelOne(t);await Promise.all([...tasks.values()].map(t=>t.pending));}
 };
}
