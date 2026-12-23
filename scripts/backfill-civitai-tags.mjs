import {resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {createStore} from '../server/store.mjs';
import {civitaiId,civitaiTags,limitedBody} from '../server/civitai.mjs';

const store=createStore(process.env.ATLAS_DB||resolve('data/atlas.sqlite'),{postgresUrl:process.env.ATLAS_POSTGRES_URL,recoverBatches:false});
const report={records:0,updated:0,unavailable:0,failed:0,invalid_id:0};
const byImage=new Map();
try{
 const rows=store.civitaiTagTargets();
 report.records=rows.length;
 for(const row of rows){
  let id;
  try{
   id=civitaiId(row.image_id==null?row.source:'https://civitai.com/images/'+row.image_id);
  }catch{
   report.invalid_id++;continue;
  }
  if(!byImage.has(id))byImage.set(id,[]);
  byImage.get(id).push(row.id);
 }
 console.log('Civitai tag backfill: '+rows.length+' records, '+byImage.size+' distinct image IDs');
 let processed=0;
 for(const [imageId,ids] of byImage){
  const url=new URL('https://civitai.com/api/v1/images');
  url.search=new URLSearchParams({imageId,withTags:'true',browsingLevel:'3',limit:'1',type:'image'});
  await sleep(250);
  try{
   const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000)});
   if(!response.ok){
    await response.body?.cancel();
    if(response.status===429)throw Object.assign(Error('Civitai rate limit; rerun to resume'),{rateLimited:true});
    if([403,404,410].includes(response.status)){report.unavailable+=ids.length;continue;}
    throw Error('HTTP '+response.status);
   }
   const result=JSON.parse((await limitedBody(response,2*1024*1024)).toString('utf8'));
   if(!Array.isArray(result.items))throw Error('Unexpected Civitai response');
   const item=result.items.find(item=>String(item.id)===imageId);
   if(!item){report.unavailable+=ids.length;continue;}
   const tags=civitaiTags(item);
   if(!tags)throw Error('Civitai omitted tags');
   for(const id of ids)report.updated+=store.saveCivitaiTags(id,tags);
  }catch(error){
   report.failed+=ids.length;
   console.warn('Civitai image '+imageId+': '+error.message);
   if(error.rateLimited)break;
  }finally{
   if(++processed%100===0)console.log(JSON.stringify({processed,...report}));
  }
 }
}finally{
 store.close();
 console.log(JSON.stringify(report));
}
if(report.failed)process.exitCode=1;
