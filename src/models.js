import {hydrateIcons} from './icons.js';
import {initTheme} from './theme.js';
import {cardGuide,detailGuide,createExplainer} from './model-guide.js';
import {copy} from './feedback.js';
hydrateIcons();initTheme(document.getElementById('themeToggle'));
const form=document.getElementById('modelFilters');
const list=document.getElementById('modelList');
const more=document.getElementById('moreModels');
const status=document.getElementById('catalogStatus');
const dialog=document.getElementById('modelDialog');
const title=document.getElementById('modelTitle');
const versionsPanel=document.getElementById('versionPanel');
const formatNumber=new Intl.NumberFormat('zh-CN');
let current,detailRequest;
const seen=new Set();
const explainer=createExplainer();

function element(tag,attributes={},...children){
 const node=document.createElement(tag);
 for(const [name,value] of Object.entries(attributes))node.setAttribute(name,value);
 node.append(...children.flat().filter(child=>child!=null));
 return node;
}
function button(label,action,attributes={}){
 const node=element('button',{type:'button',...attributes},label);
 node.addEventListener('click',action);
 return node;
}
async function api(path,signal){
 const response=await fetch('/api/civitai/'+path,{signal});
 const data=await response.json();
 if(!response.ok)throw Error(data.error||'请求失败');
 return data;
}
function image(url,alt,className=''){
 return element('img',{src:url,alt,class:className,loading:'lazy',decoding:'async',referrerpolicy:'no-referrer'});
}
function card(model){
 const label=model.name||'模型 #'+model.id;
 const preview=button('',()=>showModel(model),{class:'online-card-photo','aria-label':'查看 '+label});
 const cover=model.cover?image(model.cover,label):null;
 preview.replaceChildren(cover||'暂无示例图');
 cover?.addEventListener('error',()=>preview.replaceChildren('示例图暂不可用'),{once:true});
 return element('article',{class:'online-model-card'},preview,
  element('div',{class:'online-card-body'},
   element('h2',{},button(label,()=>showModel(model))),
   cardGuide(model,explainer),
   element('p',{class:'metadata'},[model.type,model.creator].filter(Boolean).join(' · ')),
   model.baseModels.length?element('p',{class:'metadata'},model.baseModels.join(' · ')):null,
   element('p',{class:'metadata'},formatNumber.format(model.downloads)+' 次下载 · '+model.versionCount+' 个版本')));
}
async function load(page){
 if(page.loading)return;
 const appending=page.cursor!==null;
 const params=new URLSearchParams(page.params);
 if(appending)params.set('cursor',page.cursor);
 page.loading=true;
 more.disabled=true;
 status.textContent='正在加载模型…';
 try{
  const data=await api('models?'+params,page.controller.signal);
  if(current!==page)return;
  if(!appending)list.replaceChildren();
  const fresh=data.items.filter(model=>{
   if(seen.has(model.id))return false;
   seen.add(model.id);
   return true;
  });
  explainer.queue(fresh);
  list.append(...fresh.map((model,i)=>{const node=card(model);node.classList.add('enter');node.style.setProperty('--i',Math.min(i,12));return node;}));
  page.cursor=data.nextCursor===page.cursor?null:data.nextCursor;
  more.hidden=!page.cursor;
  status.textContent=seen.size?'已加载 '+seen.size+' 个模型':'未找到符合条件的模型';
 }catch(error){
  if(current===page&&!page.controller.signal.aborted){
   if(!appending)list.replaceChildren();
   status.textContent=error.message;
   if(!appending)status.append(' ',button('重试',()=>load(page)));
  }
 }finally{
  page.loading=false;
  if(current===page)more.disabled=false;
 }
}
function search(){
 current?.controller.abort();
 const params=new URLSearchParams();
 for(const [key,value] of new FormData(form))if(value.trim())params.set(key,value.trim());
 current={params,cursor:null,loading:false,controller:new AbortController()};
 list.replaceChildren(...Array.from({length:8},()=>element('div',{class:'bone model-bone'})));
 seen.clear();
 explainer.clear();
 more.hidden=true;
 void load(current);
}
function versionSection(model,version,opened){
 const section=element('details',{class:'online-version'},
  element('summary',{},[version.name||'版本 #'+version.id,version.baseModel].filter(Boolean).join(' · ')),
  element('p',{class:'metadata'},version.publishedAt?'发布日期 '+version.publishedAt.slice(0,10):''),
  version.trainedWords.length?element('div',{class:'online-triggers'},element('span',{class:'metadata'},'触发词，点按复制'),
   ...version.trainedWords.map(word=>button(word,()=>copy(word),{class:'tag'}))):null,
  version.note?element('p',{class:'online-author-text'},version.note):null,
  element('a',{class:'online-original-link',href:'https://civitai.com/models/'+model.id+'?modelVersionId='+version.id,target:'_blank',rel:'noopener noreferrer'},'查看 Civitai 版本'));
 function appendImages(){
  section.removeEventListener('toggle',onToggle);
  if(!version.images.length){section.append(element('p',{class:'muted'},'这个版本没有公开示例图'));return;}
  section.append(element('div',{class:'online-version-grid'},version.images.map(url=>{
   const preview=image(url,version.name||model.name,'online-version-image');
   const link=element('a',{href:url,target:'_blank',rel:'noopener noreferrer'},preview);
   preview.addEventListener('error',()=>{link.replaceChildren('示例图暂不可用');},{once:true});
   return link;
  })));
 }
 function onToggle(){if(section.open)appendImages();}
 if(opened){section.open=true;appendImages();}
 else section.addEventListener('toggle',onToggle);
 return section;
}
async function showModel(model){
 detailRequest?.abort();
 const controller=new AbortController();
 detailRequest=controller;
 title.textContent=model.name||'模型 #'+model.id;
 versionsPanel.replaceChildren(element('p',{role:'status'},'正在加载版本…'));
 if(!dialog.open)dialog.showModal();
 try{
  const result=await api('models/'+model.id,controller.signal);
  if(detailRequest!==controller||!dialog.open)return;
  versionsPanel.replaceChildren(
   detailGuide(result,explainer),
   element('a',{class:'online-original-link',href:'https://civitai.com/models/'+model.id,target:'_blank',rel:'noopener noreferrer'},'在 Civitai 查看模型'),
   ...(result.tags.length?[element('p',{class:'metadata'},result.tags.join(' · '))]:[]),
   ...result.versions.map((version,i)=>versionSection(result,version,i===0)),
   ...(!result.versions.length?[element('p',{class:'muted'},'这个模型没有可查看的公开版本')]:[])
  );
 }catch(error){
  if(!controller.signal.aborted)versionsPanel.replaceChildren(element('p',{role:'alert'},error.message),button('重试',()=>showModel(model)));
 }
}
form.addEventListener('submit',event=>{event.preventDefault();search();});
form.addEventListener('reset',()=>setTimeout(search,0));
more.addEventListener('click',()=>load(current));
dialog.addEventListener('close',()=>detailRequest?.abort());
api('model-filters').then(config=>{
 const select=document.getElementById('modelTypes');
 const types=new Set([...Array.from(select.options).map(option=>option.value),...config.types]);
 const selected=select.value;
 select.replaceChildren(...[...types].map(value=>element('option',{value},value==='LORA'?'LoRA':value||'全部类型')));
 select.value=selected;
 document.getElementById('baseModels').replaceChildren(...config.baseModels.map(value=>element('option',{value})));
}).catch(()=>{});
search();
