import {inflateSync} from 'node:zlib';
const MAX=4*1024*1024;
function decoded(buf){return buf.toString('utf8');}
function split(buf){const i=buf.indexOf(0);if(i<0)throw Error('PNG 文本块格式无效');return [buf.subarray(0,i),buf.subarray(i+1)];}
export function pngMetadata(bytes){
 if(!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw Error('不是有效的 PNG 文件');
 const fields={};
 for(let p=8;p+12<=bytes.length;){
  const length=bytes.readUInt32BE(p),type=bytes.toString('ascii',p+4,p+8),end=p+12+length;
  if(end>bytes.length)throw Error('PNG 文件不完整');
  const body=bytes.subarray(p+8,end-4);p=end;
  if(type==='IEND')break;
  if(!['tEXt','zTXt','iTXt'].includes(type))continue;
  const [key,rest]=split(body),name=key.toString('latin1');
  if(!['prompt','workflow'].includes(name))continue;
  let value=rest;
  if(type==='zTXt'){if(rest[0]!==0)throw Error('不支持的 PNG 压缩方式');value=inflateSync(rest.subarray(1),{maxOutputLength:MAX});}
  if(type==='iTXt'){if(rest.length<2||rest[0]>1||rest[1]!==0)throw Error('PNG 文本块格式无效');const [,tail]=split(rest.subarray(2));const [,payload]=split(tail);value=rest[0]===1?inflateSync(payload,{maxOutputLength:MAX}):payload;}
  if(value.length>MAX)throw Error('工作流元数据过大');
  try{fields[name]=JSON.parse(decoded(value));}catch{throw Error('PNG 中的工作流 JSON 无效');}
 }
 return fields;
}
const isLink=v=>Array.isArray(v)&&v.length===2&&['string','number'].includes(typeof v[0])&&Number.isInteger(v[1]);
const unique=a=>[...new Set(a.filter(x=>typeof x==='string'&&x.trim()))];
function apiGraph(graph){
 const nodes=Object.entries(graph).filter(([,n])=>n&&typeof n.class_type==='string'&&n.inputs&&typeof n.inputs==='object');
 if(nodes.length>5000)throw Error('工作流节点超过 5000 个');
 let visits=0;
 const map=new Map(nodes.map(([id,n])=>[String(id),n]));
 function trace(v,seen=new Set(),depth=0){
  if(++visits>20000)throw Error('工作流连线过于复杂，无法安全解析');
  if(typeof v==='string')return [v];
  if(!isLink(v)||depth>40||seen.has(String(v[0])))return [];
  const id=String(v[0]),n=map.get(id);if(!n)return [];
  const next=new Set(seen).add(id),i=n.inputs;
  if(/CLIPTextEncode|TextEncode|TextConditioning/i.test(n.class_type)){
   return unique(Object.entries(i).filter(([k])=>/^(text(?:_g|_l)?|clip_l|t5xxl|prompt|positive_prompt|negative_prompt)$/i.test(k)).flatMap(([,x])=>trace(x,next,depth+1)));
  }
  if(/PrimitiveString|StringLiteral|Text Multiline|^String$/i.test(n.class_type))return unique([i.value,i.text,i.string]);
  return unique(Object.entries(i).filter(([k])=>/conditioning|^positive$|^negative$|^text(?:_\d+)?$|^string(?:_\d+)?$|^input(?:_\d+)?$/i.test(k)).flatMap(([,x])=>trace(x,next,depth+1)));
 }
 const stages=[];
 for(const [id,n] of nodes){
  const i=n.inputs;if(!('positive' in i)&&!('negative' in i))continue;
  const positive=unique(trace(i.positive)),negative=unique(trace(i.negative));if(!positive.length&&!negative.length)continue;
  const params={};for(const k of ['seed','noise_seed','steps','cfg','sampler_name','scheduler','denoise','start_at_step','end_at_step'])if(['string','number','boolean'].includes(typeof i[k]))params[k]=i[k];
  stages.push({node_id:id,node_type:n.class_type,positive:positive.join('\n'),negative:negative.join('\n'),parameters:params});
 }
 const models=unique(nodes.flatMap(([,n])=>Object.entries(n.inputs).filter(([k])=>/^(ckpt_name|unet_name|model_name|lora_name|vae_name|clip_name\d*)$/.test(k)).map(([,v])=>v)));
 return {stages,models};
}
function visualGraph(graph){
 const nodes=Array.isArray(graph.nodes)?graph.nodes:[],links=new Map();
 if(nodes.length>5000)throw Error('工作流节点超过 5000 个');
 for(const l of graph.links||[]){
  if(Array.isArray(l))links.set(String(l[0]),[String(l[1]),l[2]]);
  else if(l&&l.id!=null)links.set(String(l.id),[String(l.origin_id),l.origin_slot]);
 }
 const api={};
 for(const n of nodes){
  if(n.id==null||typeof n.type!=='string')continue;
  const i={},w=Array.isArray(n.widgets_values)?n.widgets_values:[];
  for(const input of n.inputs||[])if(input.link!=null&&links.has(String(input.link)))i[input.name]=links.get(String(input.link));
  if(n.type==='CLIPTextEncode'&&typeof w[0]==='string'&&!('text' in i))i.text=w[0];
  if(n.type==='CLIPTextEncodeFlux'){if(typeof w[0]==='string'&&!('clip_l' in i))i.clip_l=w[0];if(typeof w[1]==='string'&&!('t5xxl' in i))i.t5xxl=w[1];}
  if(n.type==='KSampler'&&typeof w[0]==='number')for(const [k,j] of Object.entries({seed:0,steps:2,cfg:3,sampler_name:4,scheduler:5,denoise:6}))if(w[j]!=null)i[k]=w[j];
  if(/CheckpointLoader|UNETLoader|LoraLoader/.test(n.type)&&typeof w[0]==='string')i[/Lora/.test(n.type)?'lora_name':/UNET/.test(n.type)?'unet_name':'ckpt_name']=w[0];
  api[String(n.id)]={class_type:n.type,inputs:i};
 }
 return apiGraph(api);
}
export function inspectComfy(input){
 let fields;
 if(typeof input.png==='string'){
  if(input.png.length>7_000_000)throw Error('PNG 不能超过 5 MB');
  const b64=input.png.replace(/^data:image\/png;base64,/,'');if(!/^[A-Za-z0-9+/=]+$/.test(b64))throw Error('PNG 编码无效');
  fields=pngMetadata(Buffer.from(b64,'base64'));
 }else if(input.workflow&&typeof input.workflow==='object')fields=input.workflow;
 else throw Error('请选择 ComfyUI PNG 或工作流 JSON');
 if(!fields||Array.isArray(fields)||typeof fields!=='object')throw Error('工作流格式无效');
 const api=fields.prompt||fields,visual=fields.workflow||fields;
 let result=apiGraph(api);
 if(!result.stages.length)result=visualGraph(visual);
 const {stages,models}=result;
 if(!stages.some(s=>s.positive.trim()))throw Error('未找到可关联到采样节点的正向提示词。可能是元数据已清除或工作流使用不支持的自定义节点。');
 if(stages.length>50)throw Error('工作流包含过多采样阶段');
 if(stages.some(s=>s.positive.length>30000||s.negative.length>30000))throw Error('采样阶段提示词超过 30000 字');
 const bundle={};
 if(fields.prompt&&typeof fields.prompt==='object'&&!Array.isArray(fields.prompt))bundle.prompt=fields.prompt;
 if(fields.workflow&&typeof fields.workflow==='object'&&!Array.isArray(fields.workflow))bundle.workflow=fields.workflow;
 if(!Object.keys(bundle).length){if(Array.isArray(fields.nodes))bundle.workflow=fields;else bundle.prompt=fields;}
 const workflow=Buffer.byteLength(JSON.stringify(bundle))<=4*1024*1024?bundle:null;
 const warnings=[stages.length>1?'检测到多阶段工作流，请选择需要入库的采样阶段。':null,!workflow?'完整工作流超过 4 MB，仅保留提示词与参数。':null].filter(Boolean);
 return {stages,models,workflow,warning:warnings.join(' ')||null};
}
