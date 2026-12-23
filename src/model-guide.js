import {el,btn,api,fill,$} from './dom.js';

const storageKey='atlas-auto-explain';
const kindLabel=guide=>guide.kind==='未分类'?'LoRA':guide.kind;
// 卡片上只放最有用的一句话：优先 AI 整理的中文，其次是按标签推断的用途和作者原话
function cardContent(model){
 const {guide,note}=model;
 const facts=[guide?.strength?'建议强度 '+guide.strength.value:null,guide?(model.triggers?'需要触发词':'未标触发词'):null].filter(Boolean).join(' · ');
 return [
  el('p',{class:'online-purpose'},guide?el('span',{class:'online-kind'},kindLabel(guide)):null,note?.purpose||guide?.purpose||(guide?'作者没有写明用途':'')),
  !note&&guide?.intro?el('p',{class:'online-intro',title:guide.intro},guide.intro):null,
  facts?el('p',{class:'metadata'},facts):null
 ];
}
export function cardGuide(model,explainer){
 const node=el('div',{class:'online-guide'});
 const draw=()=>fill(node,cardContent(model));
 draw();explainer.watch(model.id,note=>{model.note=note;draw();});
 return node;
}
const row=(label,value)=>value?[el('dt',{},label),el('dd',{},value)]:null;
export function detailGuide(model,explainer){
 const node=el('section',{class:'online-detail-guide','aria-label':'用途说明'});
 const {guide}=model;
 let busy=false,failed='';
 async function explain(){
  busy=true;failed='';draw();
  try{model.note=await explainer.explain(model.id);}catch(error){failed=error.message;}
  busy=false;draw();
 }
 function draw(){
  const {note}=model,basis=note?(note.basis==='tags'?'AI 按名称和标签推断，作者没有写明用途':'AI 根据作者说明整理'):guide?'按名称和标签推断':'';
  const action=!note&&explainer.enabled()?btn(busy?'正在整理':'整理成中文',explain,'small'+(busy?' is-busy':'')):null;
  if(action)action.disabled=busy;
  fill(node,
   note||guide?el('p',{class:'online-lead'},note?.purpose||guide.purpose||'作者没有写明用途'):null,
   basis?el('p',{class:'metadata'},basis):null,
   el('dl',{class:'online-facts'},
    row('类型',guide?kindLabel(guide):''),
    row('效果',note?.effects.join('、')),
    row('适合',note?.suits),
    row('适用底模',model.baseModels.join('、')),
    guide?row('建议强度',guide.strength?guide.strength.value:'作者未注明'):null,
    guide?.strength?row('强度原文',guide.strength.quote):null,
    row('注意',note?.caution)),
   action,failed?el('p',{class:'error',role:'alert'},failed):null,
   model.description?el('details',{class:'online-author'},el('summary',{},'作者说明原文'),el('p',{class:'online-author-text'},model.description)):null);
 }
 draw();
 if(guide&&!model.note)void explainer.ready.then(()=>{if(!model.note)draw();});
 return node;
}
// 每次请求 4 个，顺序执行；结果由服务端保存，同一模型不会重复调用 AI
export function createExplainer(){
 const input=$('autoExplainInput'),watchers=new Map();
 let ready=false,waiting=[],loaded=[],running=false;
 async function explainMany(ids){
  const {notes}=await api('civitai/explain','POST',{ids});
  for(const id of ids)if(notes[id])watchers.get(id)?.(notes[id]);
  return notes;
 }
 async function run(){
  if(running)return;
  running=true;
  try{while(ready&&input.checked&&waiting.length)await explainMany(waiting.splice(0,4));}
  catch(error){
   waiting=[];input.checked=false;$('explainHint').textContent=error.message;$('explainHint').hidden=false;
  }finally{running=false;}
 }
 const pending=()=>loaded.filter(model=>model.guide&&!model.note).map(model=>model.id);
 input.addEventListener('change',()=>{
  localStorage.setItem(storageKey,input.checked?'1':'0');
  $('explainHint').hidden=true;waiting=input.checked?pending():[];void run();
 });
 const status=api('ai-status').then(({parser})=>{
  ready=Boolean(parser);$('autoExplain').hidden=!ready;$('explainHint').hidden=ready;
  input.checked=ready&&localStorage.getItem(storageKey)==='1';
  if(input.checked){waiting=pending();void run();}
 }).catch(()=>{});
 return {
  ready:status,enabled:()=>ready,
  watch:(id,fn)=>watchers.set(id,fn),
  queue(models){loaded.push(...models);if(ready&&input.checked){waiting.push(...models.filter(m=>m.guide&&!m.note).map(m=>m.id));void run();}},
  clear(){watchers.clear();waiting=[];loaded=[];},
  async explain(id){const note=(await explainMany([id]))[id];if(!note)throw Error('没有返回说明');return note;}
 };
}
