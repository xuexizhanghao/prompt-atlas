import {limitedBody} from './civitai.mjs';
import {guideSource,plainText,ruleGuide} from './lora-guide.mjs';

const origin='https://civitai.com';
const periods=new Set(['AllTime','Year','Month','Week','Day']);
const sorts=new Set(['Most Downloaded','Highest Rated','Most Collected','Newest']);
const text=(value,limit=300)=>typeof value==='string'?value.slice(0,limit):'';
const array=value=>Array.isArray(value)?value:[];
const positiveId=value=>Number.isSafeInteger(value)&&value>0;

function exampleURL(image){
 if(!image||image.type&&image.type!=='image')return null;
 const rating=image.nsfwLevel;
 if(typeof rating==='number'&&![1,2].includes(rating)||
    typeof rating==='string'&&!['None','Soft','PG','PG-13'].includes(rating)||
    rating==null&&image.nsfw!==false)return null;
 try{
  const url=new URL(image.url);
  return url.protocol==='https:'&&url.hostname==='image.civitai.com'&&!url.username&&!url.password&&!url.port?url.href:null;
 }catch{return null;}
}
function versionInfo(version){
 return {id:version.id,name:text(version.name),baseModel:text(version.baseModel),publishedAt:text(version.publishedAt,60),
  trainedWords:array(version.trainedWords).filter(word=>typeof word==='string').slice(0,40).map(word=>text(word,150)),
  note:plainText(version.description,3000),
  images:array(version.images).map(exampleURL).filter(Boolean).slice(0,24)};
}
function modelInfo(model,detail=false){
 const versions=array(model.modelVersions).filter(version=>positiveId(version?.id));
 const cover=versions.find(version=>array(version.images).some(exampleURL));
 return {id:model.id,name:text(model.name),type:text(model.type,60),creator:text(model.creator?.username,100),
  downloads:Number.isSafeInteger(model.stats?.downloadCount)?model.stats.downloadCount:0,
  tags:array(model.tags).filter(tag=>typeof tag==='string').slice(0,40).map(tag=>text(tag,100)),
  baseModels:[...new Set(versions.map(version=>text(version.baseModel)).filter(Boolean))],
  guide:ruleGuide(model),triggers:array(versions[0]?.trainedWords).some(word=>typeof word==='string'&&word.trim()),
  versionCount:versions.length,cover:cover?array(cover.images).map(exampleURL).find(Boolean):null,
  ...(detail?{description:plainText(model.description),versions:versions.map(versionInfo)}:{})};
}
export function createCivitaiCatalog(fetcher=fetch){
 let enumsCache;
 // 最近看过的公开说明，生成中文说明时不必再请求一次 Civitai
 const sources=new Map();
 function remember(model){
  const source=guideSource(model);
  sources.delete(model.id);sources.set(model.id,source);
  if(sources.size>600)sources.delete(sources.keys().next().value);
  return source;
 }
 async function get(path,params){
  const url=new URL('/api/v1/'+path,origin);
  if(params)url.search=params;
  let r;
  try{r=await fetcher(url,{redirect:'error',headers:{Accept:'application/json'},signal:AbortSignal.timeout(20000)});}
  catch{throw Object.assign(Error('无法连接 Civitai，或请求已超时'),{status:502});}
  if(!r.ok){
   await r.body?.cancel().catch(()=>{});
   const status=[400,404,429].includes(r.status)?r.status:502;
   throw Object.assign(Error(status===429?'Civitai 请求频率受限，请稍后重试':status===404?'该模型不可见或已下架':'Civitai 请求失败（HTTP '+r.status+'）'),{status});
  }
  try{return JSON.parse((await limitedBody(r,16*1024*1024)).toString('utf8'));}
  catch{throw Object.assign(Error('无法读取 Civitai 返回的数据'),{status:502});}
 }
 return {
  async enums(){
   if(enumsCache&&Date.now()<enumsCache.expires)return enumsCache.value;
   const result=await get('enums');
   const value={types:array(result.ModelType).filter(x=>typeof x==='string'),baseModels:array(result.BaseModel).filter(x=>typeof x==='string')};
   enumsCache={value,expires:Date.now()+3600000};
   return value;
  },
  async list(input){
   const fields={types:60,baseModels:120,tag:100,cursor:2000,query:120};
   const params=new URLSearchParams({limit:'12',nsfw:'false'});
   for(const [name,max] of Object.entries(fields)){
    const value=(input.get(name)||'').trim();
    if(value.length>max)throw Error('筛选值过长');
    if(value)params.set(name,value);
   }
   const period=input.get('period')||'AllTime',sort=input.get('sort')||'Most Downloaded';
   if(!periods.has(period)||!sorts.has(sort))throw Error('时间范围或排序无效');
   params.set('period',period);params.set('sort',sort);
   const result=await get('models',params);
   if(!Array.isArray(result.items))throw Object.assign(Error('Civitai 未返回模型列表'),{status:502});
   return {items:result.items.filter(item=>positiveId(item?.id)).map(item=>({...modelInfo(item),sourceHash:remember(item).hash})),nextCursor:text(result.metadata?.nextCursor,2000)||null};
  },
  async detail(id){
   if(!positiveId(id))throw Error('无效的模型 ID');
   const result=await get('models/'+id);
   if(result?.id!==id)throw Object.assign(Error('Civitai 未返回该模型'),{status:502});
   return {...modelInfo(result,true),sourceHash:remember(result).hash};
  },
  async source(id){
   if(!sources.has(id))await this.detail(id);
   return sources.get(id);
  }
 };
}
