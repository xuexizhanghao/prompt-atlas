import {$,el,btn,iconBtn,api,fileData} from './dom.js';
import {icon} from './icons.js';
import {toast,confirmDialog} from './feedback.js';
import {leave} from './motion.js';
import {poseTypes,guessPoseType,poseFragment} from './pose-types.js';

let hooks,poses=null,type='',query='',drafts=[],editing=null,saving=false;
const MAX_FILE=5*1024*1024,accepted=/^image\/(png|jpeg|webp)$/;
const matches=p=>(!type||p.category===type)&&[p.name,p.prompt,p.category].join(' ').toLowerCase().includes(query.trim().toLowerCase());

function card(p,i){
 const node=el('article',{class:'gallery-card pose-card enter'},
  el('button',{type:'button',class:'gallery-photo','aria-label':'编辑 '+p.name,onclick:()=>openEditor(p)},el('img',{src:p.image,loading:'lazy',decoding:'async',alt:''})),
  iconBtn('trash','删除姿势',()=>remove(p,node),'small gallery-trash'),
  el('div',{class:'gallery-card-body'},el('div',{class:'pose-title'},el('strong',{title:p.name},p.name),el('span',{class:'metadata'},p.category)),
   el('p',{class:'pose-prompt'+(p.prompt?'':' is-missing')},p.prompt||'还没有描述，将使用名称'),hooks.addButton(poseFragment(p))));
 node.style.setProperty('--i',Math.min(i,12));node.addEventListener('animationend',()=>node.classList.remove('enter'),{once:true});
 return node;
}
function paint(){
 const count=name=>poses.filter(p=>p.category===name).length,used=poseTypes.filter(count);
 if(type&&!used.includes(type))type='';
 const tab=(value,label,n)=>el('button',{type:'button','aria-pressed':String(type===value),onclick:()=>{type=value;paint();}},label,' ',el('span',{class:'badge'},String(n)));
 $('poseTabs').hidden=!poses.length;
 $('poseTabs').replaceChildren(tab('','全部',poses.length),...used.map(name=>tab(name,name,count(name))));
 const shown=poses.filter(matches),results=$('results');
 $('status').textContent=shown.length+' 个姿势';
 results.classList.remove('is-loading');results.classList.toggle('gallery-grid',shown.length>0);
 results.replaceChildren(...(shown.length?shown.map(card):[poses.length?
  hooks.empty('没有匹配的姿势','换个关键词，或选择其他分类。',btn('显示全部',()=>{type='';hooks.clearQuery();})):
  hooks.empty('还没有姿势图','放入你收集的姿势图，写上动作描述，就能一键加进提示词。',btn('上传姿势图',()=>openUpload(),'primary'))]));
}
// 切到姿势页或搜索词变化时调用；isCurrent 用来丢弃过期的请求
export async function showPoses(search,isCurrent,reload=false){
 query=search;
 if(!poses||reload){const list=await api('poses');if(!isCurrent())return;poses=list;}
 paint();
}
const reload=()=>showPoses(query,hooks.isActive,true);
async function remove(p,node){
 if(!await confirmDialog('删除“'+p.name+'”？图片和描述会一起删除，无法恢复。',{confirm:'删除',danger:true}))return;
 try{await api('poses/'+p.id,'DELETE');poses=poses.filter(x=>x.id!==p.id);await leave(node);if(hooks.isActive())paint();toast('已删除');}catch(e){toast(e.message);}
}

function draftRow(d){
 const set=key=>e=>{d[key]=e.target.value;};
 const select=el('select',{'aria-label':'分类',onchange:set('category')},poseTypes.map(name=>el('option',{value:name},name)));select.value=d.category;
 const name=el('input',{maxlength:'80','aria-label':'姿势名称',placeholder:'姿势名称',oninput:set('name')});name.value=d.name;
 const prompt=el('textarea',{rows:'2',maxlength:'2000','aria-label':'动作描述',placeholder:'动作描述，例如：standing upright, both hands on hips',oninput:set('prompt')});prompt.value=d.prompt;
 return el('div',{class:'pose-draft'},el('img',{src:d.image,alt:''}),
  el('div',{class:'pose-fields'},el('div',{class:'pose-line'},name,select),prompt,el('p',{class:'error'},d.error||'')),
  editing?null:iconBtn('close','移除 '+d.name,()=>{drafts=drafts.filter(x=>x!==d);paintDrafts();},'small'));
}
function paintDrafts(){
 $('poseDrafts').replaceChildren(...drafts.map(draftRow));
 $('poseSave').disabled=!drafts.length||saving;
 $('poseSave').textContent=editing?'保存修改':drafts.length>1?'保存 '+drafts.length+' 个姿势':'保存';
}
async function addFiles(files){
 $('poseError').textContent='';const skipped=[];
 for(const file of files){
  if(!accepted.test(file.type)||file.size>MAX_FILE){skipped.push(file.name);continue;}
  const name=file.name.replace(/\.[^.]+$/,'').replace(/[-_]+/g,' ').trim().slice(0,80)||'未命名姿势';
  drafts.push({image:await fileData(file),name,category:guessPoseType(name),prompt:''});
 }
 if(skipped.length)$('poseError').textContent='已跳过 '+skipped.length+' 个文件：仅支持 5 MB 以内的 PNG、JPEG、WebP';
 paintDrafts();
}
function open(title,rows,pose){
 editing=pose;drafts=rows;$('poseDialogTitle').textContent=title;$('poseDrop').hidden=Boolean(pose);
 $('poseSource').value=pose?.source||'';$('poseError').textContent='';paintDrafts();$('poseDialog').showModal();
}
const openEditor=p=>open('编辑姿势',[{...p}],p);
export function openUpload(files=[]){open('上传姿势图',[],null);if(files.length)addFiles(files);}
async function save(){
 saving=true;paintDrafts();$('poseError').textContent='';
 const source=$('poseSource').value,failed=[];let added=0,duplicate=0;
 for(const d of drafts){
  const body={name:d.name,category:d.category,prompt:d.prompt,source};
  try{
   if(editing){await api('poses/'+editing.id,'PATCH',body);hooks.updated(poseFragment({...editing,...body,prompt:body.prompt.trim(),name:body.name.trim()}));}
   else (await api('poses','POST',{...body,image:d.image})).duplicate?duplicate++:added++;
  }catch(e){d.error=e.message;failed.push(d);}
 }
 saving=false;drafts=failed;const wasEditing=editing;
 if(failed.length)paintDrafts();else $('poseDialog').close();
 if(hooks.isActive())await reload();else poses=null;
 if(!failed.length)toast(wasEditing?'姿势已更新':'已保存 '+added+' 个姿势'+(duplicate?'，跳过 '+duplicate+' 张重复图片':''));
}
export function initPoses(options){
 hooks=options;const dialog=$('poseDialog'),drop=$('poseDrop');
 $('addPose').onclick=()=>openUpload();
 $('posePick').onclick=()=>$('poseFiles').click();
 $('poseFiles').onchange=async()=>{const files=[...$('poseFiles').files];$('poseFiles').value='';await addFiles(files);};
 // 整个窗口都能接住拖入的图片，避免浏览器直接打开文件
 dialog.addEventListener('dragover',e=>{e.preventDefault();if(!editing)drop.classList.add('is-over');});
 dialog.addEventListener('dragleave',e=>{if(!dialog.contains(e.relatedTarget))drop.classList.remove('is-over');});
 dialog.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('is-over');if(!editing)addFiles([...e.dataTransfer.files]);});
 dialog.addEventListener('paste',e=>{const files=[...e.clipboardData.files];if(files.length&&!editing){e.preventDefault();addFiles(files);}});
 dialog.addEventListener('cancel',async e=>{
  if(e.target!==dialog||(!saving&&(editing||!drafts.length)))return;
  e.preventDefault();if(saving)return;
  if(await confirmDialog('放弃尚未保存的 '+drafts.length+' 张姿势图？',{confirm:'放弃',danger:true}))dialog.close();
 });
 $('closePose').onclick=$('cancelPose').onclick=()=>{if(dialog.dispatchEvent(new Event('cancel',{cancelable:true})))dialog.close();};
 $('poseForm').onsubmit=e=>{e.preventDefault();if(!saving&&drafts.length)save();};
}
