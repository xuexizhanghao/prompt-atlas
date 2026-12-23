// Only requests the official public API and its documented image CDN.
// User-supplied URLs are parsed for numeric IDs, never fetched directly.
const API='https://civitai.com/api/v1/images';
const MAX_IMAGE=5*1024*1024;
export function civitaiId(value){
 if(typeof value!=='string'||value.length>2000)throw Error('请输入 Civitai 图片链接');
 let u;try{u=new URL(value.trim());}catch{throw Error('请输入完整 Civitai 图片链接');}
 const m=u.pathname.match(/^\/images\/(\d+)\/?$/);
 if(u.protocol!=='https:'||!['civitai.com','www.civitai.com'].includes(u.hostname)||u.username||u.password||u.port||!m||!Number.isSafeInteger(Number(m[1]))||Number(m[1])<1)throw Error('仅支持 https://civitai.com/images/数字ID 格式的图片链接');
 return m[1];
}
export async function limitedBody(response,limit){
 if(Number(response.headers.get('content-length'))>limit)throw Error('响应文件过大');
 if(!response.body)throw Error('远程服务返回空内容');
 const reader=response.body.getReader();let size=0;const parts=[];
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>limit)throw Error('响应文件过大');parts.push(Buffer.from(value));}
  return Buffer.concat(parts);
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
export function imageMime(b){
 if(b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'image/png';
 if(b[0]===255&&b[1]===216&&b[2]===255)return 'image/jpeg';
 if(b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP')return 'image/webp';
 if(['GIF87a','GIF89a'].includes(b.toString('ascii',0,6)))return 'image/gif';
 return null;
}
export function civitaiTags(item){
 if(!Array.isArray(item?.tags))return undefined;
 return [...new Map(item.tags.filter(tag=>Number.isSafeInteger(tag?.id)&&tag.id>0&&typeof tag.name==='string'&&tag.name.trim()).map(({id,name})=>[id,{id,name}])).values()];
}
export function createCivitai(fetcher=fetch){
 async function get(url){
  let r;try{r=await fetcher(url,{redirect:'error',signal:AbortSignal.timeout(15000),headers:{Accept:'application/json, image/*'}});}catch{throw Error('无法连接 Civitai，请检查网络后重试');}
  if(!r.ok)throw Error(r.status===429?'Civitai 请求频率受限，请稍后重试':'Civitai 请求失败（HTTP '+r.status+'）');
  return r;
 }
 return async function inspect(value,includeImage=false){
  const id=civitaiId(value),url=new URL(API);
  url.search=new URLSearchParams({imageId:id,withTags:'true',withMeta:'true',flatMeta:'true',limit:'1',type:'image'});
  const response=await get(url.toString());let result;
  try{result=JSON.parse((await limitedBody(response,2*1024*1024)).toString('utf8'));}catch{throw Error('Civitai 返回的数据无法读取');}
  const item=Array.isArray(result.items)?result.items.find(x=>String(x.id)===id):null;
  const meta=item?.meta;
  if(!item||!meta||typeof meta.prompt!=='string'||!meta.prompt.trim())throw Error('该图片没有公开可用的正向提示词，或当前 API 无法访问');
  if(meta.prompt.length>30000||typeof meta.negativePrompt==='string'&&meta.negativePrompt.length>30000)throw Error('正向或负向提示词超过 30000 字');
  const parameters={};
  for(const k of ['seed','steps','cfgScale','sampler','scheduler','denoise','Size','size','clipSkip','Model','Model hash'])if(['number','boolean','string'].includes(typeof meta[k]))parameters[k]=typeof meta[k]==='string'?meta[k].slice(0,500):meta[k];
  const rawResources=[...(Array.isArray(meta.resources)?meta.resources:[]),...(Array.isArray(meta.civitaiResources)?meta.civitaiResources:[])];
  const resources=rawResources.slice(0,50).flatMap(r=>{
   if(!r||typeof r!=='object')return [];
   const fields=Object.fromEntries(Object.entries(r).filter(([k,v])=>['name','type','hash','modelVersionId','weight','strength','modelStrength','model_strength','strength_model','clipStrength','clip_strength','strength_clip'].includes(k)&&['string','number'].includes(typeof v)).map(([k,v])=>[k,typeof v==='string'?v.slice(0,300):v]));
   return Object.keys(fields).length?[fields]:[];
  });
  const generation={format:'civitai',image_id:id,civitai_tags:civitaiTags(item),author:typeof item.username==='string'?item.username.slice(0,200):'',negative:typeof meta.negativePrompt==='string'?meta.negativePrompt.slice(0,30000):'',parameters,base_model:typeof item.baseModel==='string'?item.baseModel.slice(0,200):'',resources,models:[...new Set([meta.Model,meta.model,...resources.map(r=>r.name)].filter(v=>typeof v==='string'&&v.trim()).map(v=>v.slice(0,300)))]};
  let image=null,warning=null;
  if(includeImage){
   try{
    const cdn=new URL(item.url);
    if(cdn.protocol!=='https:'||cdn.hostname!=='image.civitai.com'||cdn.username||cdn.password||cdn.port)throw Error('非支持的 CDN');
    const bytes=await limitedBody(await get(cdn.toString()),MAX_IMAGE),mime=imageMime(bytes);
    if(!mime)throw Error('不支持的图片类型');
    image='data:'+mime+';base64,'+bytes.toString('base64');
   }catch{warning='提示词已提取，但效果图下载失败或超过 5 MB；可以手动添加图片。';}
  }
  return {text:meta.prompt,source:'https://civitai.com/images/'+id,generation,image,warning};
 };
}
