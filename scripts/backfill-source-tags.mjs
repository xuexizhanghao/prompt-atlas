import {readFile,realpath} from 'node:fs/promises';
import {dirname,relative,resolve,isAbsolute} from 'node:path';
import {createStore} from '../server/store.mjs';
import {createZZAIRequest,fetchZZAIDetail,parseHtml} from './collect-zzai.mjs';
import {createOpenNanaRequest,openNanaDetail,parseOpenNana} from './opennana-collection.mjs';

const dbPath=process.env.ATLAS_DB||resolve('data/atlas.sqlite');
const root=await realpath(dirname(dbPath));
const store=createStore(dbPath,{postgresUrl:process.env.ATLAS_POSTGRES_URL,recoverBatches:false});
const zzaiRequest=createZZAIRequest();
const openNanaRequest=createOpenNanaRequest();
const report={candidates:0,updated:0,no_tags:0,failed:0,local:0,remote:0};
let dataset;

async function savedSource(generation){
 for(const file of [generation.source_artifacts?.source,generation.source_data_file]){
  if(typeof file!=='string')continue;
  try{
   const path=await realpath(resolve(root,file)),inside=relative(root,path);
   if(inside==='..'||inside.startsWith('../')||inside.startsWith('..\\')||isAbsolute(inside))continue;
   return await readFile(path,'utf8');
  }catch(error){if(error.code!=='ENOENT')throw error;}
 }
 return null;
}

try{
 const rows=store.sourceTagTargets();
 report.candidates=rows.length;
 for(const {id,source,generation:raw} of rows){
  try{
   const generation=JSON.parse(raw);
   const saved=await savedSource(generation);
   let tags;
   if(generation.format==='zzai'){
    if(saved!==null)report.local++;else report.remote++;
    const html=saved??(await fetchZZAIDetail(zzaiRequest,source)).toString('utf8');
    tags=parseHtml('tags',html,source);
   }else if(generation.collection_channel==='github'||generation.repository_ref){
    if(saved!==null){report.local++;tags=JSON.parse(saved).tags;}
    else{
     if(!dataset){
      report.remote++;
      const bytes=await openNanaRequest('https://raw.githubusercontent.com/songguoxs/gpt4o-image-prompts/master/data/prompts.json',12*1024*1024);
      dataset=new Map(JSON.parse(bytes.toString('utf8')).items.map(item=>[String(item.id),item]));
     }
     tags=dataset.get(String(generation.source_id))?.tags;
    }
   }else{
    const url=openNanaDetail(source);
    if(saved!==null)report.local++;else report.remote++;
    const html=saved??(await openNanaRequest(url,8*1024*1024,{web:true})).toString('utf8');
    tags=parseOpenNana('tags',html,url);
   }
   const valid=Array.isArray(tags)?[...new Set(tags.filter(tag=>typeof tag==='string'&&tag.trim()).map(tag=>tag.trim().slice(0,120)))].slice(0,50):[];
   if(valid.length)report.updated+=store.saveSourceTags(id,valid);
   else report.no_tags++;
  }catch(error){
   report.failed++;
   console.warn('Prompt '+id+': '+error.message);
   if(/^HTTP 429/.test(error.message))break;
  }
 }
}finally{
 store.close();
 console.log(JSON.stringify(report));
}
if(report.failed)process.exitCode=1;
