import {$,el,btn,api} from './dom.js';

let onSaved=()=>{};
const collectionFields=['collectProvider','collectChannel','collectStartPage','collectLanguage','collectUrls','collectLimit','collectPages','collectSort','collectPeriod','collectModel','collectComfy','collectPG','collectKrea'];
let collectionTimer=null,lastCollectionEnd=null,collectionBusy=false,collectionPolling=false;
const collectionStatusLabels={running:'采集中',cancelling:'正在停止',completed:'已达到新增目标',cancelled:'已停止（保留已入库数据）',incomplete:'扫描结束，未达到目标',failed:'任务失败'};
function configureCollection(provider,reset=false){
 const zzai=provider==='zzai',open=provider==='opennana',web=open&&$('collectChannel').value==='website';
 for(const n of document.querySelectorAll('.zzai-field'))n.hidden=!zzai;
 for(const n of document.querySelectorAll('.civitai-field'))n.hidden=zzai||open;
 for(const n of document.querySelectorAll('.opennana-field'))n.hidden=!open;
 for(const n of document.querySelectorAll('.language-field'))n.hidden=!zzai&&!open;
 for(const n of document.querySelectorAll('.url-field'))n.hidden=!zzai&&!web;
 $('collectPagesLabel').hidden=open&&!web;$('collectPagesText').textContent=web?'最大详情扫描数':'最大扫描页数';
 if(reset){$('collectLimit').value=100;$('collectPages').value=open?200:zzai?10:30;$('collectModel').value='';}
 for(const id of collectionFields)$(id).disabled=!!$(id).closest('[hidden]');
 $('collectHelp').textContent=open?(web?'只采集公开可见的图片提示词，跳过付费及无公开提示词的案例。可指定详情链接；留空则从公开图库首页或 robots 声明的 sitemap 发现链接，不猜测内部 API。':'直接扫描 GitHub 公开数据集，保留原始数据、中英文提示词、示例图片及网站链接。重复记录不计入新增数量。'):zzai?'采集公开画廊图片，保留中英文提示词与原始 HTML。模型按作品详情匹配；指定链接时不扫描归档。遵守 robots.txt，不支持热门排序或工作流筛选。':'自动保存图片、原文、源数据和可用工作流。每页最多扫描 50 条；达到目标、页数上限或作品耗尽即停止。';
}
$('collectProvider').onchange=e=>configureCollection(e.target.value,true);
$('collectChannel').onchange=()=>configureCollection('opennana',true);
const collectionName=p=>({zzai:'ZZAI',opennana:'OpenNana',civitai:'Civitai'}[p]||'Civitai');
const isActiveJob=j=>['running','cancelling'].includes(j.state),refreshedJobs=new Set();
const dupKeys=['existing_id','existing_prompt','existing_image','duplicate'];
function taskRow(job){
 const skips=job.skipped||{},dup=dupKeys.reduce((n,key)=>n+(skips[key]||0),0),other=Object.values(skips).reduce((a,b)=>a+b,0)-dup;
 const reason={page_limit_reached:'达到最大扫描页数，可增加页数重试。',no_next_cursor:'没有更多作品。',request_failure:'网络或保存失败。'}[job.stop_reason]||'';
 const extra=job.provider==='opennana'&&job.channel==='github'?' · 已处理 '+(job.attempted||0)+' 条':' · 已扫描 '+job.pages+' / '+job.maxPages+' 页';
 const detail=[job.baseModel||job.profile?.baseModel,job.provider==='opennana'?(job.channel==='github'?'GitHub':'网站'):null,job.urls?.length?job.urls.length+' 个指定链接':null].filter(Boolean).join(' · ');
 const stop=isActiveJob(job)?btn(job.state==='cancelling'?'正在停止':'停止',()=>cancelCollection(job.id),'small'):null;
 if(stop&&job.state==='cancelling')stop.disabled=true;
 return el('li',{class:'collector-task state-'+job.state},
  el('div',{class:'collector-task-head'},el('strong',{},collectionName(job.provider)+' · '+(collectionStatusLabels[job.state]||job.state)),stop),
  detail?el('p',{class:'metadata'},detail):null,
  el('progress',{max:job.limit||100,value:job.collected||0}),
  el('p',{class:'metadata'},'成功新增 '+job.collected+' / '+job.limit+' · 重复跳过 '+dup+' · 其他跳过 '+other+extra),
  el('p',{class:'metadata'},'图片 ID 重复 '+(skips.existing_id||0)+' · 完全相同原文 '+(skips.existing_prompt||0)+' · 相同图片 '+(skips.existing_image||0)+(job.with_workflow!=null?' · 已保存工作流 '+job.with_workflow:'')),
  job.error?el('p',{class:'error'},[reason,job.error].filter(Boolean).join(' ')):null);
}
function paintCollection(jobs){
 jobs=Array.isArray(jobs)?jobs:jobs?[jobs]:[];
 const running=jobs.filter(isActiveJob),list=$('collectorTasks');
 $('collectorState').textContent=jobs.length?'任务列表（运行中 '+running.length+' / 共 '+jobs.length+'）':'尚未启动任务';
 list.replaceChildren(...jobs.map(taskRow));
 $('collectStart').disabled=collectionBusy;$('collectCancel').disabled=!running.some(j=>j.state==='running')||collectionBusy;
 for(const id of collectionFields)$(id).disabled=collectionBusy||!!$(id).closest('[hidden]');
 $('openCollector').textContent=running.length?'采集中 · 新增 '+running.reduce((n,j)=>n+j.collected,0):'网站采集';
 let finished=false;for(const j of jobs)if(!isActiveJob(j)&&j.finished_at&&!refreshedJobs.has(j.id)){refreshedJobs.add(j.id);finished=true;}
 if(finished)onSaved();
}
async function pollCollection(){
 if(collectionPolling)return;collectionPolling=true;clearTimeout(collectionTimer);let again=false,interval=1000;
 try{const jobs=await api('collections');paintCollection(jobs);again=jobs.some(isActiveJob);}
 catch(e){$('collectorError').textContent=e.message;interval=3000;}
 finally{collectionPolling=false;if(again||$('collectorDialog').open||collectionBusy)collectionTimer=setTimeout(pollCollection,interval);}
}
async function cancelCollection(id){
 try{await api('collection/cancel','POST',id?{id}:{});}catch(e){$('collectorError').textContent=e.message;}
 pollCollection();
}
$('openCollector').onclick=()=>{$('collectorDialog').showModal();pollCollection();};
$('closeCollector').onclick=()=>$('collectorDialog').close();
$('collectKrea').onclick=()=>{$('collectModel').value='Krea 2';$('collectSort').value='Most Collected';$('collectPeriod').value='Year';$('collectComfy').value='prefer';$('collectPG').checked=true;};
$('collectorForm').onsubmit=async e=>{
 e.preventDefault();if(collectionBusy)return;collectionBusy=true;$('collectStart').disabled=true;$('collectorError').textContent='';
 try{await api('collection','POST',{provider:$('collectProvider').value,limit:Number($('collectLimit').value),maxPages:Number($('collectPages').value),startPage:Number($('collectStartPage').value),preferredLanguage:$('collectLanguage').value,channel:$('collectChannel').value,urls:$('collectProvider').value==='zzai'||$('collectProvider').value==='opennana'&&$('collectChannel').value==='website'?$('collectUrls').value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean):[],sort:$('collectSort').value,period:$('collectPeriod').value,baseModel:$('collectModel').value,comfyPolicy:$('collectComfy').value,includePG13:$('collectPG').checked});}
 catch(err){$('collectorError').textContent=err.message;}
 collectionBusy=false;$('collectStart').disabled=false;pollCollection();
};
$('collectCancel').onclick=()=>cancelCollection();
export function initCollector(refresh){onSaved=refresh;configureCollection($('collectProvider').value);pollCollection();}
