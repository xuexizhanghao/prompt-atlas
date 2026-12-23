// Public GitHub dataset only. Default output is an isolated validation database.
import {mkdir,readFile,writeFile,rename,readdir,stat,realpath} from 'node:fs/promises';
import {resolve,dirname,join,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {createStore} from '../server/store.mjs';
import {limitedBody,imageMime} from '../server/civitai.mjs';
const here=dirname(fileURLToPath(import.meta.url));
export const validationRoot=resolve(here,'../data/civitai-validation/opennana');
const rawBase='https://raw.githubusercontent.com/songguoxs/gpt4o-image-prompts/';
const repoURL='https://github.com/songguoxs/gpt4o-image-prompts';
const sha=x=>createHash('sha256').update(x).digest('hex');
const maxImage=5*1024*1024,maxDataset=12*1024*1024;
const safeCode=/^[A-Za-z0-9][A-Za-z0-9_-]{0,179}$/;
const imagePath=v=>typeof v==='string'&&/^images\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.(?:jpe?g|png|webp|gif)$/i.test(v)&&!v.split('/').some(p=>p==='.'||p==='..');
const nonempty=v=>typeof v==='string'&&v.trim().length>0;
function isPaid(item){return [item.paid,item.isPaid,item.is_paid,item.premium,item.isPremium,item.paywall].some(v=>v===true||v===1||v==='true')||Number(item.price)>0||[item.access,item.title,...(Array.isArray(item.tags)?item.tags:[])].some(v=>typeof v==='string'&&/(?:付费|付費|\bpremium\b|\bpaid\b|paywall)/i.test(v));}
export function normalizeItem(item,{ref='master',language='zh',model=''}={}){
 if(!item||!safeCode.test(String(item.id??''))||!safeCode.test(String(item.slug??''))||!nonempty(item.title))throw Error('invalid item ID, slug or title');
 if(isPaid(item))throw Error('paid_or_restricted');
 if(model&&!String(item.model||'').toLowerCase().includes(model.toLowerCase()))throw Error('model_mismatch');
 const prompts=[...new Set((Array.isArray(item.prompts)?item.prompts:[]).filter(nonempty))];
 if(!prompts.length||prompts.some(x=>x.length>30000))throw Error('missing_or_oversized_prompt');
 const lang=p=>{const han=(p.match(/\p{Script=Han}/gu)||[]).length;const latin=(p.match(/[A-Za-z]/g)||[]).length;return han>0&&han>=latin/3?'zh':'en';};
 const primary=prompts.find(p=>lang(p)===language)||prompts[0],primaryLang=lang(primary),alternate=prompts.find(p=>lang(p)!==primaryLang)||'';
 const images=[...new Set([item.coverImage,...(Array.isArray(item.images)?item.images:[])].filter(imagePath))];
 if(!images.length)throw Error('no_allowed_image');
 const id=String(item.id),slug=String(item.slug),source='https://opennana.com/awesome-prompt-gallery/'+slug;
 return {id,title:item.title.slice(0,120),text:primary,source,language:primaryLang,images,prompts,alternate,generation:{format:'opennana',source_id:id,collection_channel:'github',source_channels:['github'],source_urls:{website:source,github:repoURL+'/blob/'+ref+'/data/prompts.json'},primary_language:primaryLang,alternate_prompt:alternate,alternate_language:alternate?lang(alternate):'',base_model:String(item.model||'').slice(0,200),models:item.model?[String(item.model).slice(0,200)]:[],author:typeof item.source?.name==='string'?item.source.name.slice(0,200):'',original_source:typeof item.source?.url==='string'?item.source.url.slice(0,2000):'',tags:Array.isArray(item.tags)?item.tags.filter(x=>typeof x==='string').slice(0,50):[],dataset_url:repoURL+'/blob/'+ref+'/data/prompts.json',repository_ref:ref,access_status:'not_specified_in_public_dataset',parameters:{},negative:''}};
}
async function atomic(path,value){const tmp=path+'.tmp';await writeFile(tmp,value,{mode:0o600});await rename(tmp,path);}
const save=(path,value)=>atomic(path,JSON.stringify(value,null,2));
async function localFile(base,path,max){
 const parent=await realpath(base),file=await realpath(join(parent,path));
 if(!file.startsWith(parent+sep))throw Error('file escaped repository');
 const info=await stat(file);if(!info.isFile()||info.size>max)throw Error('file missing or too large');
 return readFile(file);
}
export async function collectOpenNana({dir=validationRoot,limit=100,ref='master',language='zh',model='',repoDir='',fetcher=fetch,delay=250,metadataOnly=false}={}){
 if(!Number.isSafeInteger(limit)||limit<1||!['zh','en'].includes(language)||!(/^(master|[a-f0-9]{40})$/.test(ref)))throw Error('invalid limit, language or repository ref');
 await mkdir(dir,{recursive:true});
 const report={mode:metadataOnly?'METADATA_ONLY':'GITHUB_PUBLIC_DATASET',requested:limit,ref,language,model,started_at:new Date().toISOString(),dataset_total:null,attempted:0,collected:0,passed:0,skipped:{},complete:false,error:null};
 const skip=key=>{report.skipped[key]=(report.skipped[key]||0)+1;};
 async function get(path,max){
  if(path!=='data/prompts.json'&&!imagePath(path))throw Error('unexpected repository path');
  if(repoDir)return localFile(resolve(repoDir),path,max);
  const url=rawBase+ref+'/'+path;
  let response;try{response=await fetcher(url,{redirect:'error',signal:AbortSignal.timeout(25000),headers:{'User-Agent':'PromptAtlasCollector/1.0',Accept:path.endsWith('.json')?'application/json':'image/*'}});}catch(e){throw Error('network: '+(e.cause?.code||e.message));}
  if(!response.ok){await response.body?.cancel();throw Error('HTTP '+response.status);}
  return limitedBody(response,max);
 }
 let store;
 try{
  const raw=await get('data/prompts.json',maxDataset),dataset=JSON.parse(raw.toString('utf8'));
  if(!Array.isArray(dataset.items)||dataset.items.length>10000)throw Error('invalid dataset items');
  report.dataset_total=dataset.items.length;report.dataset_sha256=sha(raw);
  if(metadataOnly){
   const rows=[],seen=new Set();
   for(const item of dataset.items){if(rows.length>=limit)break;report.attempted++;try{const row=normalizeItem(item,{ref,language,model});if(seen.has(row.id)){skip('existing_id');continue;}seen.add(row.id);rows.push({id:row.id,title:row.title,language:row.language,model:row.generation.base_model,has_alternate:Boolean(row.alternate),images:row.images.length,source:row.source});}catch(e){skip(e.message);}}
   report.collected=report.passed=rows.length;report.complete=rows.length>=limit;await save(join(dir,'metadata-sample.json'),rows);
  }else{
   for(const k of ['images','source-data','prompts','records'])await mkdir(join(dir,k),{recursive:true});
   store=createStore(join(dir,'atlas.sqlite'),{recoverBatches:false});
   const ids=new Set(),images=new Set(),texts=new Set(),rows=[];
   const index=(row,bytes)=>{
    const data='data:'+row.mime+';base64,'+bytes.toString('base64');
    const result=store.add({title:row.title,text:row.text,source:row.source,image:data,generation:row.generation});
    const actual=store.promptDetail(result.id,{limit:2000});
    assert.equal(actual.original_text,row.text);assert.equal(store.image(result.id),data);assert.ok(actual.fragments.length);
    for(const f of actual.fragments)assert.equal(row.text.slice(f.start,f.end),f.text);
   };
   const verify=async row=>{
    if(!safeCode.test(row.id)||!new RegExp('^images/'+row.id+'\\.(jpeg|png|webp|gif)$').test(row.image_file)||row.source_file!=='source-data/'+row.id+'.json'||row.prompt_file!=='prompts/'+row.id+'.json')throw Error('unsafe saved record');
    const b=await localFile(dir,row.image_file,maxImage),s=await localFile(dir,row.source_file,maxDataset),p=JSON.parse((await localFile(dir,row.prompt_file,maxDataset)).toString('utf8'));
    assert.equal(sha(b),row.image_sha256);assert.equal(imageMime(b),row.mime);assert.equal(sha(s),row.source_sha256);assert.equal(p.primary,row.text);index(row,b);
   };
   const remember=row=>{rows.push(row);ids.add(row.id);images.add(row.image_sha256);texts.add(sha(row.text));if(row.generation.alternate_prompt)texts.add(sha(row.generation.alternate_prompt));};
   for(const f of (await readdir(join(dir,'records'))).filter(f=>/^[A-Za-z0-9_-]+\.json$/.test(f))){const row=JSON.parse((await localFile(dir,'records/'+f,maxDataset)).toString('utf8'));await verify(row);remember(row);}
   report.collected=report.passed=rows.length;
   for(const item of dataset.items){
    if(rows.length>=limit)break;report.attempted++;
    try{
     let row=normalizeItem(item,{ref,language,model});
     if(ids.has(row.id)){skip('existing_id');continue;}
     if(texts.has(sha(row.text))||row.alternate&&texts.has(sha(row.alternate))){skip('existing_prompt');continue;}
     let bytes,mime,path;
     for(const candidate of row.images){
      try{if(!repoDir&&delay)await sleep(delay);const b=await get(candidate,maxImage),m=imageMime(b);if(!m)throw Error('invalid image signature');bytes=b;mime=m;path=candidate;break;}
      catch(e){if(/^network:|^HTTP (401|403|429|5\d\d)/.test(e.message))throw e;}
     }
     if(!bytes){skip('image_unavailable');continue;}
     const ih=sha(bytes);if(images.has(ih)){skip('existing_image');continue;}
     const image_file='images/'+row.id+'.'+mime.split('/')[1],source_file='source-data/'+row.id+'.json',prompt_file='prompts/'+row.id+'.json';
     const sourceRaw=Buffer.from(JSON.stringify(item,null,2));row={...row,image_file,source_file,prompt_file,mime,image_url:rawBase+ref+'/'+path,image_sha256:ih,source_sha256:sha(sourceRaw),generation:{...row.generation,repository_image_path:path,dataset_sha256:report.dataset_sha256,source_data_file:source_file,prompt_file}};
     await atomic(join(dir,image_file),bytes);await atomic(join(dir,source_file),sourceRaw);await save(join(dir,prompt_file),{primary:row.text,alternate:row.alternate,all:row.prompts});
     await verify(row);await save(join(dir,'records',row.id+'.json'),row);remember(row);report.collected=report.passed=rows.length;
     console.log('saved '+rows.length+'/'+limit+' ID '+row.id);
    }catch(e){if(/^network:|^HTTP (401|403|429|5\d\d)|^AssertionError/.test(e.message)||e.code==='ERR_ASSERTION')throw e;skip(e.message);}
   }
   report.stats=store.stats();report.complete=report.collected>=limit&&report.collected===report.passed;
  }
 }catch(e){report.error=e.message;}
 finally{store?.close();}
 report.finished_at=new Date().toISOString();if(!report.complete&&!report.error)report.error='target not reached';
 await save(join(dir,metadataOnly?'metadata-validation.json':'validation.json'),report);return report;
}
async function main(){
 const args=process.argv.slice(2),options={};
 for(let i=0;i<args.length;i++){const k=args[i];if(k==='--metadata-only'){options.metadataOnly=true;continue;}
  const map={'--limit':'limit','--repo-dir':'repoDir','--dir':'dir','--ref':'ref','--language':'language','--model':'model'};
  if(!map[k]||!args[i+1])throw Error('Usage: node --use-env-proxy scripts/collect-opennana.mjs [--limit 100] [--repo-dir PATH] [--language zh|en] [--model NAME] [--dir PATH] [--metadata-only]');
  options[map[k]]=k==='--limit'?Number(args[++i]):args[++i];
 }
 const r=await collectOpenNana(options);console.log(JSON.stringify({directory:options.dir||validationRoot,...r},null,2));if(!r.complete)process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)await main();
