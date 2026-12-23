import {$,el,btn,api,fileData} from './dom.js';
import {toast} from './feedback.js';

let refresh=()=>{};
export function initBatch(onChange){refresh=onChange;}
let batchFiles=[],batchInspecting=false;
function drawBatchFiles(){
 $('batchFileList').replaceChildren(...batchFiles.map((entry,i)=>{
  if(entry.error)return el('div',{class:'batch-file'},el('strong',{},entry.name),el('p',{class:'error'},entry.error),btn('移除',()=>{batchFiles.splice(i,1);drawBatchFiles();},'quiet'));
  const select=el('select',{'aria-label':entry.name+' 采样阶段'},entry.result.stages.map((s,j)=>el('option',{value:j,...(!s.positive.trim()?{disabled:''}:{})},'节点 '+s.node_id+' · '+s.node_type+' · '+s.positive.slice(0,60))));
  select.value=String(entry.stage);select.onchange=()=>{entry.stage=Number(select.value);drawBatchFiles();};
  const stage=entry.result.stages[entry.stage];
  const check=el('input',{type:'checkbox','aria-label':'包含 '+entry.name});check.checked=entry.selected;check.onchange=()=>{entry.selected=check.checked;};
  return el('div',{class:'batch-file'},el('div',{class:'row between'},el('label',{class:'inline-check'},check,entry.name),btn('移除',()=>{batchFiles.splice(i,1);drawBatchFiles();},'quiet')),select,entry.result.warning?el('p',{class:'metadata'},entry.result.warning):null,el('p',{class:'detail-text'},stage.positive.slice(0,300)+(stage.positive.length>300?'…':'')),stage.negative?el('p',{class:'metadata'},'负向：'+stage.negative.slice(0,150)):null);
 }));
}
$('batchFilePick').onclick=()=>$('batchFiles').click();
$('batchFiles').onchange=async()=>{
 const files=Array.from($('batchFiles').files);$('batchFiles').value='';if(!files.length||batchInspecting)return;
 if(files.length+batchFiles.length>20){$('batchFileStatus').textContent='每次最多 20 个文件，请先移除部分文件。';return;}
 if(files.reduce((n,f)=>n+f.size,0)>24*1024*1024){$('batchFileStatus').textContent='本次选择总大小超过 24 MB，请分批选择。';return;}
 batchInspecting=true;$('batchFilePick').disabled=true;
 try{
  for(const [i,file] of files.entries()){
   $('batchFileStatus').textContent='正在提取 '+(i+1)+'/'+files.length+'：'+file.name;
   try{
    if(file.size>5*1024*1024)throw Error('文件超过 5 MB');
    const png=/\.png$/i.test(file.name),image=png?await fileData(file):null;
    const result=await api('comfy/inspect','POST',png?{png:image}:{workflow:JSON.parse(await file.text())});
    batchFiles.push({name:file.name,image,result,stage:result.stages.findIndex(s=>s.positive.trim()),selected:true});
   }catch(e){batchFiles.push({name:file.name,error:e.message});}
   drawBatchFiles();
  }
  $('batchFileStatus').textContent='提取完成，请确认文件和采样阶段。';
 }finally{batchInspecting=false;$('batchFilePick').disabled=false;}
};
let batchTimer,batchLoading=false,batchKnown='';
async function loadBatches(){
 if(batchLoading)return;batchLoading=true;
 try{
  const jobs=await api('batches');
  const fingerprint=JSON.stringify(jobs.map(j=>[j.id,j.counts]));
  if(batchKnown&&fingerprint!==batchKnown)await refresh();
  batchKnown=fingerprint;
  $('batchList').replaceChildren(...(jobs.length?jobs.map(j=>{
   const c=j.counts,done=j.total-c.pending-c.running;
   const detail=el('details',{},el('summary',{},'查看 '+j.total+' 条处理结果'),...j.items.map(i=>el('div',{class:'batch-row'},el('strong',{},({pending:'等待',running:'解析中',saved:'已保存',duplicate:'重复',failed:'失败'})[i.status]),el('span',{},i.preview),i.message?el('small',{},i.message):null)));
   return el('article',{class:'batch-job'},el('div',{class:'row between'},el('strong',{},'任务 #'+j.id),el('span',{class:'muted'},done+'/'+j.total)),el('progress',{max:j.total,value:done}),el('p',{class:'metadata'},'保存 '+c.saved+' · 重复 '+c.duplicate+' · 失败 '+c.failed+' · 等待 '+c.pending+' · 解析中 '+c.running),c.failed?btn('重试失败项',async()=>{try{await api('batches/'+j.id+'/retry','POST',{});await loadBatches();}catch(e){toast(e.message);}},'small'):null,detail);
  }):[el('p',{class:'muted'},'暂无批量任务')]));
 }catch(e){$('batchError').textContent=e.message;}finally{batchLoading=false;}
}
$('openBatch').onclick=()=>{$('batchDialog').showModal();loadBatches();clearInterval(batchTimer);batchTimer=setInterval(loadBatches,1800);};
$('closeBatch').onclick=()=>$('batchDialog').close();
$('batchDialog').addEventListener('close',()=>{clearInterval(batchTimer);refresh();});
$('refreshBatch').onclick=loadBatches;
$('batchForm').onsubmit=async e=>{
 e.preventDefault();const b=e.submitter;b.disabled=true;$('batchError').textContent='';
 try{
  if(batchInspecting)throw Error('请等待文件元数据提取完成');
  const text=$('batchText').value.trim();
  let items=text.startsWith('[')?JSON.parse(text):text.split(/\r?\n\s*\r?\n/).map(x=>x.trim()).filter(Boolean);
  if(!Array.isArray(items))throw Error('请输入 JSON 数组');
  items=items.map(x=>typeof x==='string'?{text:x,source:$('batchSource').value}:{...x,source:x?.source||$('batchSource').value});
  const selected=batchFiles.filter(f=>f.selected&&!f.error);
  for(const entry of selected){
   const stage=entry.result.stages[entry.stage];items.push({text:stage.positive,source:$('batchSource').value||'ComfyUI · '+entry.name,image:entry.image,workflow:entry.result.workflow,generation:{format:'comfyui',negative:stage.negative,parameters:stage.parameters,models:entry.result.models,node_id:stage.node_id,node_type:stage.node_type}});
  }
  if(!items.length)throw Error('请输入待入库提示词或选择已提取文件');
  if(items.length>100)throw Error('每批最多 100 条，请分批提交');
  if(new Blob([JSON.stringify({items})]).size>32*1024*1024)throw Error('总数据超过 32 MB，请减少文件数量后分批提交');
  const r=await api('batches','POST',{items});$('batchText').value='';batchFiles=batchFiles.filter(f=>!selected.includes(f));drawBatchFiles();toast('任务 #'+r.id+' 已提交');await loadBatches();
 }catch(e){$('batchError').textContent=e.message;}finally{b.disabled=false;}
};
