import {taxonomy,technicalEntries} from './taxonomy.js';
import {composeSections,sectionFor,parseSections,validSection,outputSections} from './compose.js';
const $=id=>document.getElementById(id);
const state={generation:{},workflow:null,comfyImage:null,categories:[],category:'',part:'',polarity:'',provider:'',theme:'',addedSort:'newest',galleryModel:'',galleryLora:'',model:'structured',concept:'',view:'library',query:'',items:[],visibleCount:40,total:0,pagePath:'',loadingMore:false,selected:[],parsed:[],parsedText:'',suggestedTitle:'',stats:{},request:0,mode:'keyword',warning:null,ai:{},editId:null};
const el=(tag,props={},...children)=>{const n=document.createElement(tag);for(const [k,v] of Object.entries(props)){if(k==='class')n.className=v;else if(k.startsWith('on'))n.addEventListener(k.slice(2),v);else if(k==='text')n.textContent=v;else n.setAttribute(k,v);} for(const c of children.flat(Infinity))if(c!=null)n.append(c instanceof Node?c:document.createTextNode(c));return n;};
const btn=(text,fn,cls='',title='')=>el('button',{type:'button',class:cls,title:title||text,onclick:fn},text);
async function api(path,method='GET',data){const r=await fetch('/api/'+path,{method,headers:{'Content-Type':'application/json'},...(data!==undefined?{body:JSON.stringify(data)}:{})});const result=await r.json();if(!r.ok)throw Error(result.error||'请求失败');return result;}
let noticeTimer;function toast(msg){$('toast').textContent=msg;$('toast').hidden=false;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$('toast').hidden=true,2800);}
async function copy(text){if(!text.trim())return toast('没有可复制的内容');try{await navigator.clipboard.writeText(text);toast('已复制到剪贴板');}catch{toast('复制失败，请手动选中文本复制');}}
function nav(){const links=[['library','▱','知识库'],['gallery','▧','图库'],['prompts','▤','原始提示词'],['favorites','☆','我的收藏'],['trash','♲','垃圾箱']];$('nav').replaceChildren(...links.map(([id,icon,label])=>el('button',{type:'button',class:state.view===id?'active':'',onclick:()=>{state.view=id;state.category='';state.concept='';state.query='';state.part='';state.polarity='';$('partFilter').value='';$('polarityFilter').value='';$('query').value='';refresh();}},el('span',{class:'ico'},icon),label)));
 renderTree();
 const tabs=state.view==='gallery'?[['','全部图片']]:[['','全部'],['lighting','光影'],['pose','动作'],['face','面部'],['style','风格']];
 $('tabs').replaceChildren(...tabs.map(([id,label])=>btn(label,()=>filter(id),state.category===id?'active':'')));
 $('heading').textContent={library:'提示词知识库',gallery:'图库',prompts:'原始提示词',favorites:'我的收藏',trash:'垃圾箱'}[state.view];
 $('subtitle').textContent={library:'收集、整理并复用高质量的图像提示词片段。',gallery:'查看已入库的图片、完整描述及生成参数。',prompts:'完整原文、来源及效果图，随时追溯。',favorites:'你收藏的高质量描述片段。',trash:'查看已移除的图片和原始提示词。'}[state.view];
 $('searchbox').hidden=['prompts','trash'].includes(state.view);
 $('sourceFilter').parentElement.hidden=state.view==='trash';
 $('addedSortField').hidden=!['prompts','gallery'].includes(state.view);
 $('galleryModelField').hidden=$('galleryLoraField').hidden=state.view!=='gallery';
 $('themeField').hidden=!['prompts','gallery'].includes(state.view)||Boolean(state.provider&&!['civitai','zzai','opennana'].includes(state.provider));
}
function filter(id){state.concept='';state.category=id;refresh(false,true);}
function empty(title,desc,action){return el('div',{class:'empty'},el('h2',{},title),el('p',{},desc),action||null);}
function choose(f){if(state.selected.some(x=>x.id===f.id))return toast('该片段已在工作台中');state.selected.push(f);renderComposer(true);renderResults();}
let fusing=false;
function composerText(polarity){return composeSections(state.selected,state.model)[polarity];}
function renderComposer(updateText=false){
 $('selectedCount').textContent='已选片段（'+state.selected.length+'）';
 if(updateText){const out=composeSections(state.selected,state.model);$('combined').value=out.positive;$('negativeCombined').value=out.negative;}
 $('selected').replaceChildren(...(state.selected.length?state.selected.map((f,i)=>{
  const group=state.model==='structured'&&f.polarity!=='negative'&&!parseSections(f.text).length?el('label',{class:'output-group'},'输出段落',el('input',{list:'outputSections',value:sectionFor(f),onchange:e=>{const v=e.target.value.trim();if(v&&!validSection(v)){toast('段落标题不能含方括号或换行');renderComposer(false);return;}f.output_section=v;renderComposer(true);}})):null;
  return el('div',{class:'chosen'},el('div',{class:'chosen-body'},el('span',{class:'text',title:f.text},(f.polarity==='negative'?'[负向] ':'')+f.text),group),btn('↑',()=>move(i,-1),'','上移'),btn('↓',()=>move(i,1),'','下移'),btn('×',()=>{state.selected.splice(i,1);renderComposer(true);renderResults();},'','移除'));
 }):[el('div',{class:'empty'},'从知识库添加描述片段')]));
 $('sectionCopy').replaceChildren(...(state.model==='structured'?parseSections($('combined').value).map(r=>btn('['+r.section+'] 复制',()=>copy('['+r.section+'] '+r.content),'section-copy')):[]));
 $('fusePrompt').disabled=state.model!=='structured'||!state.ai.parser||!$('combined').value.trim()||fusing;
 $('clear').disabled=!state.selected.length&&!$('combined').value&&!$('negativeCombined').value;$('copyAll').disabled=!$('combined').value.trim();$('copyNegative').disabled=!$('negativeCombined').value.trim();
 try{localStorage.setItem('atlas-composer',JSON.stringify({items:state.selected.map(({id,prompt_id,text,category,category_label,polarity,taxonomy_paths,taxonomy_origin,output_section})=>({id,prompt_id,text,category,category_label,polarity,taxonomy_paths,taxonomy_origin,output_section})),text:$('combined').value,negative:$('negativeCombined').value,model:state.model}));}catch{}
}
function move(i,d){const j=i+d;if(j<0||j>=state.selected.length)return;[state.selected[i],state.selected[j]]=[state.selected[j],state.selected[i]];renderComposer(true);}
const expanded=new Set();
let taxonomyRows=[],detailRecord=null,detailTab='overview',detailRequest=0,showUnfilled=false;
const taxCount=()=>'';
function treeRow(label,key,count,depth=0,children=null,concept=''){
 const expandedKey=key,open=expanded.has(expandedKey),active=state.category===key&&state.concept===concept;
 const row=el('div',{class:'tax-row tax-depth-'+depth+(active?' active':'')},
  children?.length?btn(open?'▾':'▸',()=>{open?expanded.delete(expandedKey):expanded.add(expandedKey);renderTree();},'tax-arrow',(open?'收起':'展开')+label):el('span',{class:'tax-spacer'},depth===2?'·':''),
  el('button',{type:'button',class:'tax-pick',onclick:()=>{state.concept=concept;state.category=key;if(children?.length)expanded.add(key);refresh(false,true);}},el('span',{},label),el('small',{},String(count??''))));
 return [row,...(children?.length&&open?[el('div',{class:'tax-children'},children.map(c=>treeRow(c.label,c.key,c.count,depth+1,c.children,c.concept)))]:[])];
}
function renderTree(){
 const scroll=$('categories').scrollTop;
 const rows=taxonomyRows.length?taxonomyRows:taxonomy.map(([label,ss])=>({label,count:0,children:ss.map(s=>({label:s,key:label+' / '+s,count:0,concepts:[]}))}));
 $('categories').replaceChildren(...treeRow('全部分类','',taxCount()),...treeRow('待归类片段','tax:unclassified',''),...rows.flatMap(g=>treeRow(g.label,'tax:'+g.label,g.count,0,g.children.map(s=>({label:s.label,key:'tax:'+s.key,count:s.count,children:s.concepts.map(c=>({label:c.label,key:'tax:'+s.key,count:c.count,concept:c.label}))})))));
 $('categories').scrollTop=scroll;
}
function galleryCard(p){
 const tags=p.image_themes||[],loras=p.image_resources?.loras||[];
 const tagButton=name=>btn(name,()=>{state.theme=name.normalize('NFKC').toLowerCase();refresh();},'tag');
 return el('article',{class:'gallery-card','data-prompt-id':p.id},el('button',{type:'button',class:'gallery-photo',onclick:()=>detail(p.id),'aria-label':'查看 '+p.title},el('img',{src:p.image,loading:'lazy',alt:p.title})),el('div',{class:'gallery-card-body'},btn(p.title,()=>detail(p.id),'gallery-title'),el('p',{class:'metadata'},(p.source_label||'未记录来源')+' · '+(p.generation?.base_model||'未提供模型')),el('p',{class:'metadata'},p.fragment_count+' 个片段'),btn('移到垃圾箱',event=>moveToTrash(p,event.currentTarget),'quiet'),
  tags.length?el('div',{class:'tags gallery-tags'},tags.slice(0,5).map(tagButton)):null,
  loras.length?el('details',{class:'gallery-more-tags',...(state.galleryLora?{open:''}:{})},el('summary',{},'LoRA（'+loras.length+'）'),el('div',{class:'tags gallery-tags'},loras.map(lora=>btn(lora.name,()=>{state.galleryLora=lora.id;refresh();},'tag')))):null,
  tags.length>5?el('details',{class:'gallery-more-tags'},el('summary',{},'更多主题（'+(tags.length-5)+'）'),el('div',{class:'tags gallery-tags'},tags.slice(5).map(tagButton))):null));
}
function downloadText(name,value,type='text/plain;charset=utf-8'){const url=URL.createObjectURL(new Blob([value],{type}));el('a',{href:url,download:name}).click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function displayValue(v){return v===null||v===undefined||v===''?'未提供':typeof v==='object'?JSON.stringify(v):String(v);}
function infoGrid(entries){return el('dl',{class:'gallery-info'},entries.map(([k,v])=>el('div',{},el('dt',{},k),el('dd',{},displayValue(v)))));}
function promptBlock(title,text){return text?el('section',{class:'detail-section'},el('div',{class:'parse-header'},el('h3',{},title),btn('复制',()=>copy(text),'quiet')),el('p',{class:'detail-text'},text)):null;}
function pieceCard(f){return el('div',{class:'tax-piece'},el('strong',{},f.name||f.category_label),el('p',{class:'detail-text'},f.text),Object.keys(f.attributes||{}).length?infoGrid(Object.entries(f.attributes)):null,el('p',{class:'metadata'},f.taxonomy_origin==='manual'?'人工归类':f.taxonomy_origin==='llm'?'AI 原文分类':'规则匹配 · 原文依据'),el('div',{class:'gallery-actions'},btn('复制',()=>copy(f.text)),btn('加入工作台',()=>choose(f)),btn('编辑分类',()=>{$('detail').close();openEdit(f);})));}
function classificationPanel(p){
 const fs=p.fragments||[],tech=technicalEntries(p);
 const filled=new Set([...fs.flatMap(f=>f.taxonomy_paths||[]),...tech.map(t=>t.key)]);
 const visual=taxonomy.map(([g,ss])=>{
  const group=fs.filter(f=>f.taxonomy_paths?.includes(g));
  const subs=ss.map(s=>{const k=g+' / '+s,items=fs.filter(f=>f.taxonomy_paths?.includes(k)),fields=tech.filter(t=>t.key===k);
  if(!items.length&&!fields.length&&!showUnfilled)return null;
  return el('section',{class:'tax-sub'},el('h4',{},s),...items.map(pieceCard),...fields.map(t=>el('p',{class:'detail-text'},displayValue(t.value))),!items.length&&!fields.length?el('p',{class:'muted'},'未提供 / 未解析'):null);}).filter(Boolean);
  if(!subs.length&&!group.length)return null;
  const d=el('details',{class:'tax-major'},el('summary',{},g+' · '+ss.filter(s=>filled.has(g+' / '+s)).length+'/'+ss.length),...group.map(pieceCard),...subs);d.open=Boolean(group.length||ss.some(s=>filled.has(g+' / '+s)));return d;
 }).filter(Boolean);
 return el('div',{},el('div',{class:'gallery-stats'},el('div',{},el('strong',{},String(new Set([...filled].map(x=>x.split(' / ')[0])).size)+'/22'),el('small',{},'已有信息的大类')),el('div',{},el('strong',{},String([...filled].filter(x=>x.includes(' / ')).length)+'/218'),el('small',{},'已有信息的二级分类')),el('div',{},el('strong',{},String(fs.length)),el('small',{},'原文片段'))),el('label',{class:'inline-check'},el('input',{type:'checkbox',...(showUnfilled?{checked:''}:{}),onchange:e=>{showUnfilled=e.target.checked;renderDetail();}}),'显示未填写分类'),el('p',{class:'muted'},'按已保存的原文、标签与属性归类；未提供的字段不推断。'),...visual,fs.some(f=>!f.taxonomy_paths?.length)?el('section',{},el('h3',{},'未分类片段'),...fs.filter(f=>!f.taxonomy_paths?.length).map(pieceCard)):null);
}
function paramsPanel(p){
 const g=p.generation||{},resources=[...(Array.isArray(g.resources)?g.resources:[]),...(Array.isArray(g.workflow_resources)?g.workflow_resources:[])],loras=Array.isArray(g.loras)?g.loras:[],models=Array.isArray(g.models)?g.models:[];
 return el('div',{},el('h3',{},'生成参数'),infoGrid([['基础模型',g.base_model],...Object.entries(g.parameters||{}),['图片分辨率',g.width&&g.height?g.width+' × '+g.height:null]]),el('h3',{},'模型资源 / LoRA'),models.length?el('p',{class:'metadata'},models.join(' · ')):null,...[...resources,...loras.map(r=>typeof r==='object'?{type:'LoRA',...r}:{type:'LoRA',name:r})].map(r=>el('article',{class:'resource-card'},el('strong',{},(r.type||'资源')+' · '+(r.name||r.modelVersionId||'未命名')),infoGrid([['通用权重',r.weight??r.strength],['模型权重 (UNet)',r.modelStrength??r.model_strength??r.strength_model],['CLIP 权重',r.clipStrength??r.clip_strength??r.strength_clip],['版本 ID',r.modelVersionId],['哈希',r.hash]]))),!resources.length&&!loras.length?el('p',{class:'muted'},'未提供资源权重。'):null);
}
function renderDetail(){
 const p=detailRecord;if(!p)return;const g=p.generation||{},items=state.view==='gallery'?state.items:[],pos=items.findIndex(x=>x.id===p.id);
 $('detailTitle').textContent=p.title;$('detailSubtitle').textContent=(p.source_label||'来源未记录')+' · '+p.fragment_count+' 个片段';
 const tabs=[['overview','总览'],['analysis','分类解析'],['params','生成参数'],['workflow','工作流'],['raw','原始数据']];
 let panel;
 if(detailTab==='overview')panel=el('div',{},el('h3',{},'图片基本信息'),infoGrid([['来源',p.source_label],['来源链接',p.source],['采集渠道',g.source_channels?.join(' / ')||g.collection_channel],['GitHub 数据集',g.source_urls?.github||g.dataset_url],['基础模型',g.base_model],['分辨率',g.width&&g.height?g.width+' × '+g.height:null],['文件类型',p.image_info?.mime],['文件大小',p.image_info?.bytes!=null?(p.image_info.bytes/1024).toFixed(1)+' KB':null],['入库时间',p.created_at],['工作流',p.has_workflow||p.has_api_workflow?'已保存':'未提供']]),promptBlock('完整正向提示词',p.original_text),promptBlock('负向提示词',g.negative),promptBlock('另一语言提示词',g.alternate_prompt),el('h3',{},'分体提示词（'+p.fragment_count+'）'),...(p.fragments||[]).map(pieceCard));
 else if(detailTab==='analysis')panel=classificationPanel(p);
 else if(detailTab==='params')panel=paramsPanel(p);
 else if(detailTab==='workflow')panel=el('div',{},el('h3',{},'ComfyUI 工作流'),p.has_workflow?el('a',{class:'secondary workflow-link',href:'/api/workflows/'+p.id+'/workflow',download:''},'下载可视化工作流 JSON'):null,p.has_api_workflow?el('a',{class:'secondary workflow-link',href:'/api/workflows/'+p.id+'/prompt',download:''},'下载 API 工作流 JSON'):null,!p.has_workflow&&!p.has_api_workflow?el('p',{class:'muted'},'来源未提供工作流。'):null);
 else panel=el('div',{},el('div',{class:'parse-header'},el('h3',{},'已保存的生成元数据'),btn('复制 JSON',()=>copy(JSON.stringify(g,null,2)),'quiet'),btn('下载',()=>downloadText('metadata-'+p.id+'.json',JSON.stringify(g,null,2),'application/json'))),el('div',{class:'gallery-actions'},...Object.keys(g.source_artifacts||{}).filter(k=>['source','prompt','record','workflow'].includes(k)).map(k=>el('a',{class:'workflow-link',href:'/api/artifacts/'+p.id+'/'+k,download:''},'下载 '+({source:'源数据',prompt:'源提示词',record:'采集记录',workflow:'工作流'}[k])))),el('pre',{class:'raw-json'},JSON.stringify(g,null,2)));
 const prev=btn('‹ 上一张',()=>detail(items[pos-1].id,true)),next=btn('下一张 ›',()=>detail(items[pos+1].id,true));prev.disabled=pos<=0;next.disabled=pos<0||pos>=items.length-1;
 $('detailContent').replaceChildren(el('div',{class:'gallery-detail-grid'},el('aside',{class:'gallery-preview'},p.image?el('img',{class:'gallery-hero',src:p.image,alt:p.title}):el('p',{class:'empty'},'未保存效果图'),pos>=0?el('div',{class:'gallery-actions gallery-nav'},prev,el('span',{},(pos+1)+' / '+items.length),next):null,btn('全部加入工作台',()=>{const ids=new Set(state.selected.map(x=>x.id));for(const f of p.fragments||[])if(!ids.has(f.id)){state.selected.push(f);ids.add(f.id);}renderComposer(true);renderResults();toast('已加入关联片段');},'primary')),el('div',{class:'gallery-detail-side'},el('div',{class:'gallery-tabs'},tabs.map(([id,t])=>btn(t,()=>{detailTab=id;renderDetail();},detailTab===id?'active':''))),panel)));
}
async function detail(id,keepTab=false){
 const token=++detailRequest;try{const p=await api('prompts/'+id);if(token!==detailRequest)return;detailRecord=p;if(!keepTab){detailTab='overview';showUnfilled=false;}renderDetail();if(!$('detail').open)$('detail').showModal();}catch(e){toast(e.message);}
}

function card(f){const first=f.name||(f.text.length>23?f.text.slice(0,23)+'…':f.text);const selected=state.selected.some(x=>x.id===f.id);return el('article',{class:'fragment'},f.image?el('img',{src:f.image,loading:'lazy',class:'thumb',alt:'效果图'}):null,
 el('div',{class:'frag-main'},el('div',{class:'frag-heading'},el('strong',{},first),el('span',{class:'category'},f.category_label)),
 el('div',{class:'frag-text'},f.text),f.body_parts?.length?el('p',{class:'metadata'},'关联部位 · '+f.body_parts.join('、')):null,Object.keys(f.attributes||{}).length?el('p',{class:'metadata'},Object.entries(f.attributes).map(([k,v])=>k+' · '+v).join(' / ')):null,f.polarity==='negative'?el('p',{class:'metadata'},'负向约束'):null,f.matched_concepts?.length?el('p',{class:'metadata'},'匹配概念 · '+f.matched_concepts.join('、')):null,el('div',{class:'tags'},f.tags.slice(0,7).map(t=>btn(t,()=>{$('query').value=t;state.query=t;refresh();},'tag'))),btn((f.source_label||'来源')+' · '+f.title,()=>detail(f.prompt_id),'source-button')),
 el('div',{class:'actions'},btn(f.favorite?'★':'☆',async()=>{try{await api('fragments/'+f.id,'PATCH',{favorite:!f.favorite});await refresh();}catch(e){toast(e.message);}},'star '+(f.favorite?'on':''),'收藏片段'),btn(selected?'已添加':'＋ 添加',()=>choose(f)),btn('编辑',()=>openEdit(f)),btn('复制',()=>copy(f.text))));
}
function promptCard(p){return el('article',{class:'prompt-card','data-prompt-id':p.id},p.image?el('img',{class:'thumb',loading:'lazy',src:p.image,alt:'效果图'}):null,el('div',{class:'frag-main'},el('h3',{},p.title),el('p',{},p.original_text.length>260?p.original_text.slice(0,260)+'…':p.original_text),el('small',{},p.fragment_count+' 个片段 · '+(p.source_label||'未记录来源')+(p.source?' · '+p.source:'')),p.duplicate_of?el('p',{class:'metadata'},'归组至 '+(p.canonical_title||p.duplicate_of)):p.variant_count?el('p',{class:'metadata'},p.variant_count+' 条关联变体'):null),el('div',{class:'actions'},btn('查看',()=>detail(p.id)),btn('相似原文',()=>openSimilar(p)),p.duplicate_of?btn('解除归组',async()=>{try{await api('prompts/'+p.id+'/related','PATCH',{canonical_id:null});await refresh();toast('已解除归组，原文仍保留');}catch(e){toast(e.message);}}):null,btn('复制',()=>copy(p.original_text)),btn('移到垃圾箱',event=>moveToTrash(p,event.currentTarget))));}
const pendingTrash=new Set();
let trashRevision=0;
async function moveToTrash(p,button){
 if(pendingTrash.has(p.id))return;
 pendingTrash.add(p.id);
 trashRevision++;
 button.disabled=true;
 try{
  const {ok}=await api('prompts/'+p.id,'DELETE');
  if(!ok)throw Error('这条记录已不存在');
  const selected=state.selected.filter(f=>f.prompt_id!==p.id);
  if(selected.length!==state.selected.length){state.selected=selected;renderComposer(true);}
  taxonomyCache.clear();
  if(!['gallery','prompts'].includes(state.view)||!state.items.some(item=>item.id===p.id))return;
  state.items=state.items.filter(item=>item.id!==p.id);
  state.total=Math.max(0,state.total-1);
  if(state.view==='gallery')state.galleryCount=state.total;
  const results=$('results');
  const card=results.querySelector('[data-prompt-id="'+p.id+'"]');
  if(!state.items.length){renderResults();return;}
  if(card){
   const focused=card.contains(document.activeElement);
   const next=card.nextElementSibling?.querySelector('button')||card.previousElementSibling?.querySelector('button');
   card.remove();
   if(focused)next?.focus({preventScroll:true});
  }
  renderResultStatus();
  updateLoadMoreButton();
 }catch(error){toast(error.message);}
 finally{pendingTrash.delete(p.id);button.disabled=false;}
}
function trashCard(p){
 return el('article',{class:'prompt-card'},
  p.image?el('a',{href:p.image,target:'_blank',rel:'noopener',title:'查看原图'},el('img',{class:'thumb',loading:'lazy',src:p.image,alt:p.title})):null,
  el('div',{class:'frag-main'},el('h3',{},p.title),p.source?el('p',{class:'metadata'},p.source):null,
   el('p',{class:'metadata'},'入库 '+p.created_at+' · 移入 '+new Date(p.trashed_at).toLocaleString()),
   el('details',{},el('summary',{},'原始提示词'),el('p',{class:'detail-text'},p.original_text))));
}
function renderResultStatus(){
 $('status').textContent=state.view==='trash'?state.total+' 条记录':state.view==='gallery'?state.total+' 张图片':state.view==='prompts'?state.total+' 条原始提示词':state.total+' 个片段 · '+(state.mode==='hybrid'?'混合检索（关键词 + 向量）':'关键词与同义词检索')+(state.warning?' · '+state.warning:'');
}
function loadMoreLabel(){
 return state.loadingMore?'加载中…':'加载更多（'+Math.min(state.visibleCount,state.items.length)+' / '+state.total+'）';
}
function updateLoadMoreButton(){
 const button=$('loadMoreResults');
 if(!button)return;
 if(state.items.length>=state.total)button.remove();
 else button.textContent=loadMoreLabel();
}
function renderResults(){
 renderResultStatus();
 $('results').classList.toggle('gallery-grid',state.view==='gallery'&&state.items.length>0);
 if(state.items.length){const visible=state.items.slice(0,state.visibleCount);$('results').replaceChildren(...visible.map(state.view==='gallery'?galleryCard:state.view==='prompts'?promptCard:state.view==='trash'?trashCard:card),...(visible.length<state.total?[el('button',{id:'loadMoreResults',type:'button',class:'secondary wide',onclick:loadMore},loadMoreLabel())]:[]));return;}
 if(state.total>0&&state.pagePath){$('results').replaceChildren(el('button',{id:'loadMoreResults',type:'button',class:'secondary wide',onclick:loadMore},loadMoreLabel()));return;}
 if(state.view==='trash'){$('results').replaceChildren(empty('垃圾箱为空','移到垃圾箱的记录会显示在这里。'));return;}
 const fresh=state.stats.prompts===0;
 $('results').replaceChildren(fresh?empty('开始建立你的提示词知识库','粘贴一条喜欢的提示词，自动拆解为可检索的描述片段。',el('div',{},btn('添加第一条提示词',openModal,'primary'), ' ',btn('载入示例',seed,'secondary'))):empty('没有匹配的内容',state.view==='favorites'?'收藏喜欢的描述，随后可以在这里查找。':'试试其他关键词或切换分类。',state.view==='favorites'?null:btn('清除筛选',()=>{state.query='';state.provider='';state.theme='';state.galleryModel='';state.galleryLora='';state.part='';state.polarity='';$('sourceFilter').value='';$('partFilter').value='';$('polarityFilter').value='';$('query').value='';filter('');})));
}
async function loadMore(){
 if(state.loadingMore||pendingTrash.size)return;
 if(!state.pagePath){state.visibleCount+=40;renderResults();return;}
 const request=state.request,revision=trashRevision;
 state.loadingMore=true;updateLoadMoreButton();
 try{
  const page=await api(state.pagePath+'&offset='+state.items.length);
  if(request!==state.request||revision!==trashRevision)return;
  state.items.push(...page.items);state.total=page.total;state.visibleCount=state.items.length;
 }catch(error){if(request===state.request)toast(error.message);}
 finally{if(request===state.request){state.loadingMore=false;if(revision===trashRevision)renderResults();else updateLoadMoreButton();}}
}
const taxonomyCache=new Map();
async function loadTaxonomy(key){
 const cached=taxonomyCache.get(key);
 if(cached&&Date.now()<cached.expires)return cached.promise;
 const promise=api('taxonomy?'+key).catch(error=>{if(taxonomyCache.get(key)?.promise===promise)taxonomyCache.delete(key);throw error;});
 taxonomyCache.set(key,{promise,expires:Date.now()+15000});
 return promise;
}
let loadedScope='';
async function refresh(useHybrid=false,resultsOnly=false){
 useHybrid=useHybrid===true;
 const request=++state.request;state.loadingMore=false;state.pagePath='';nav();$('reset').hidden=!state.query;
 $('status').textContent='正在加载筛选结果…';
 $('results').replaceChildren(el('p',{class:'muted',role:'status'},'正在加载…'));
 try{
  const filters={q:state.query,category:state.category,concept:state.concept,favorite:state.view==='favorites',part:state.part,polarity:state.polarity,provider:state.provider};
  const params=new URLSearchParams({...filters,sort:state.addedSort,theme:['prompts','gallery'].includes(state.view)?state.theme:'',favorite:filters.favorite?'1':'0'});
  if(state.view==='gallery'){params.set('model',state.galleryModel);params.set('lora',state.galleryLora);}
  const scope=new URLSearchParams({gallery:state.view==='gallery'?'1':'0',grouped:state.view==='prompts'?'1':'0',provider:state.provider,favorite:filters.favorite?'1':'0'});
  const taxonomyKey=scope.toString();
  const grouped=['prompts','gallery'].includes(state.view);
  const hybrid=useHybrid&&!grouped;
  const pagePath=hybrid?'':(grouped||state.view==='trash'?state.view:'fragments')+'?'+params+'&limit=40';
  const items=await (hybrid?api('search','POST',filters):api(pagePath));
  if(request!==state.request)return;
  state.items=items.items;state.total=hybrid?items.items.length:items.total;state.visibleCount=40;state.pagePath=pagePath;
  state.mode=hybrid?items.mode:'keyword';state.warning=hybrid?items.warning:null;
  if(state.view==='gallery')state.galleryCount=state.total;
  renderResults();
  if(state.view==='trash'||(resultsOnly&&loadedScope===taxonomyKey))return;
  const [stats,ai,themes,resources]=await Promise.all([api('stats'),api('ai-status'),grouped?api('image-themes?'+new URLSearchParams({provider:state.provider,gallery:state.view==='gallery'?'1':'0'})):[],state.view==='gallery'?api('gallery/resources?'+new URLSearchParams({provider:state.provider})):null]);
  if(request!==state.request)return;
  const theme=$('themeFilter');
  theme.replaceChildren(el('option',{value:''},'全部主题'),...themes.map(t=>el('option',{value:String(t.id)},t.name+'（'+t.count+'）')));
  theme.value=state.theme;
  if(resources)for(const [field,options,label] of [['galleryModel',resources.models,'全部模型'],['galleryLora',resources.loras,'全部 LoRA']]){
   const select=$(field);
   select.replaceChildren(el('option',{value:''},label),...options.map(option=>el('option',{value:option.id},option.name+'（'+option.count+'）')));
   select.value=state[field];
  }
  state.stats=stats;if(Array.isArray(stats.sources)){const select=$('sourceFilter');select.replaceChildren(el('option',{value:''},'全部来源（'+stats.prompts+'）'),...stats.sources.map(x=>el('option',{value:x.id},x.label+'（'+x.prompts+'）')));select.value=state.provider;}state.ai=ai;
  paintAI();
  loadTaxonomy(taxonomyKey).then(tree=>{if(request===state.request){loadedScope=taxonomyKey;taxonomyRows=tree;renderTree();}}).catch(()=>{});
 }catch(e){if(request===state.request)$('results').replaceChildren(empty('无法加载知识库',e.message,btn('重试',()=>refresh())));}
}
function paintAI(){
 const ai=state.ai;
 $('fusePrompt').disabled=state.model!=='structured'||!ai.parser||!$('combined').value.trim()||fusing;
 $('semanticSearch').disabled=state.view==='gallery'||!ai.embedding||!state.query.trim()||!ai.index?.indexed;
 $('index').disabled=!ai.embedding||ai.indexer?.running||ai.index?.indexed>=ai.index?.total;
 $('index').textContent=ai.indexer?.running?'正在自动建立索引…':ai.indexer?.paused?'重试向量索引':ai.indexer?.auto?'补建向量索引':'建立向量索引（'+(ai.batchSize||32)+' 条/次）';
 $('testConnection').disabled=!ai.parser&&!ai.embedding;
 $('aiStatus').textContent=(ai.parser?'解析 API · '+ai.model:ai.enabled?'解析 API 未配置':'本地规则解析')+(ai.embedding?' · 向量索引 '+ai.index.indexed+'/'+ai.index.total:' · 向量模型未配置')+(ai.indexer?.running?' · 后台索引中':ai.indexer?.paused?' · 自动索引暂停，请手动重试':ai.indexer?.auto&&ai.embedding?' · 自动索引已开启':'');
}
$('semanticSearch').onclick=async()=>{const b=$('semanticSearch');b.disabled=true;try{await refresh(true);}finally{paintAI();}};
$('index').onclick=async()=>{const b=$('index');b.disabled=true;const label=b.textContent;b.textContent='正在建立索引…';try{const r=await api('index','POST',{});toast('已建立 '+r.saved+' 条，进度 '+r.indexed+'/'+r.total);await refresh();}catch(e){toast(e.message);}finally{b.textContent=label;paintAI();}};
$('testConnection').onclick=async()=>{
 const b=$('testConnection');b.disabled=true;b.textContent='测试中…';
 try{const r=await api('test-connection','POST',{});toast(r.parser.message+'；'+r.embedding.message);}
 catch(e){toast(e.message);}finally{b.textContent='测试 API 连接';paintAI();}
};
function openEdit(f){
 state.editId=f.id;$('editOriginal').textContent=f.text;$('editName').value=f.name||'';$('editTags').value=f.tags.join(', ');$('editParts').value=(f.body_parts||[]).join(', ');
 $('editCategory').replaceChildren(...state.categories.map(c=>el('option',{value:c.id},c.label)));$('editCategory').value=f.category;
 $('editTaxonomy').replaceChildren(...taxonomy.map(([g,ss])=>el('details',{},el('summary',{},g),el('label',{class:'inline-check'},el('input',{type:'checkbox',name:'taxonomyPath',value:g,...(f.taxonomy_paths?.includes(g)?{checked:''}:{})}),'仅一级分类'),...ss.map(sub=>el('label',{class:'inline-check'},el('input',{type:'checkbox',name:'taxonomyPath',value:g+' / '+sub,...(f.taxonomy_paths?.includes(g+' / '+sub)?{checked:''}:{})}),sub)))));
 $('editPolarity').value=f.polarity||'positive';$('editAttributes').value=JSON.stringify(f.attributes||{},null,2);$('editError').textContent='';$('editFragment').showModal();
}
$('closeEdit').onclick=$('cancelEdit').onclick=()=>$('editFragment').close();
const splitList=s=>s.split(/[,，、]/).map(x=>x.trim()).filter(Boolean);
$('editForm').onsubmit=async e=>{
 e.preventDefault();const submit=e.submitter;submit.disabled=true;
 try{
  const attributes=JSON.parse($('editAttributes').value||'{}');
  if(!attributes||typeof attributes!=='object'||Array.isArray(attributes)||Object.values(attributes).some(v=>!['string','number','boolean'].includes(typeof v)))throw Error('属性必须为 JSON 对象，属性值必须为字符串、数字或布尔值');
  await api('fragments/'+state.editId,'PATCH',{name:$('editName').value,category:$('editCategory').value,tags:splitList($('editTags').value),body_parts:splitList($('editParts').value),polarity:$('editPolarity').value,attributes,taxonomy_paths:[...$('editTaxonomy').querySelectorAll('input:checked')].map(x=>x.value)});
  $('editFragment').close();await refresh();toast('片段已更新');
 }catch(e){$('editError').textContent=e.message;}finally{submit.disabled=false;}
};
const sample=[
 ['窗边光影','柔和的自然侧光从画面一侧照亮面部，形成自然的明暗过渡。条状日光穿过百叶窗，斜向落在人物的眉眼、鼻梁与脸颊上。'],
 ['自然动作','左手手肘自然支撑在桌面上，掌根轻托下巴，食指沿脸颊向上自然延伸。身体自然放松地坐在椅子上。头部轻轻回望镜头。'],
 ['面部细节','细长的杏仁眼，眼尾微微上扬。根根分明的自然睫毛，低饱和砖红色唇妆。平静而略显疏离的目光。'],
 ['发丝与风','黑色下巴长度短发，发丝自然蓬松。微风将细碎发丝吹过额头、眉眼、鼻梁与嘴唇。'],
 ['摄影风格','日系生活感人像摄影，细腻胶片颗粒，轻微高光溢出。面部极近特写，浅景深。'],
 ['室内窗边','靠近浅色窗帘的室内窗边。安静、松弛、带有清晨生活气息。']
];
async function seed(){try{for(const [title,text] of sample)await api('prompts','POST',{title,text,source:'内置示例 · 未验证生成效果'});await refresh();toast('示例已载入');}catch(e){toast(e.message);}}
function openModal(){ $('entry').reset();state.generation={};state.workflow=null;state.comfyImage=null;$('comfyFile').value='';$('comfyStatus').textContent='';$('comfyStages').replaceChildren();$('civitaiStatus').textContent='';$('civitaiPreview').replaceChildren();state.parsed=[];state.parsedText='';state.suggestedTitle='';$('title').placeholder='留空时自动生成标题';$('parseMode').textContent='';$('preview').replaceChildren(el('p',{},'点击解析预览，确认分类后保存。'));$('formError').textContent='';$('modal').showModal(); }
let modalGeneration=0;
$('modal').addEventListener('close',()=>modalGeneration++);
function importText(text){
 $('original').value=text;$('original').dispatchEvent(new Event('input'));
 state.parsed=[];state.parsedText='';state.suggestedTitle='';$('title').placeholder='留空时自动生成标题';
 $('preview').replaceChildren(el('p',{},'点击解析预览，确认分类后保存。'));$('parseMode').textContent='';
}
$('civitaiPick').onclick=async()=>{
 const b=$('civitaiPick'),token=modalGeneration;b.disabled=true;$('formError').textContent='';$('civitaiStatus').textContent='正在获取公开元数据…';
 try{
  const result=await api('civitai/inspect','POST',{url:$('civitaiURL').value,includeImage:$('civitaiImage').checked});
  if(token!==modalGeneration||!$('modal').open)return;
  if($('original').value.trim()&&!confirm('用 Civitai 提取的提示词替换当前原文？')){$('civitaiStatus').textContent='已取消替换';return;}
  importText(result.text);state.generation=result.generation;state.workflow=null;state.comfyImage=result.image;
  $('source').value=result.source;$('image').value='';$('comfyStages').replaceChildren();$('comfyStatus').textContent='';
  $('civitaiStatus').textContent=result.warning||'已提取公开提示词与生成参数，请确认后保存。';
  $('civitaiPreview').replaceChildren(result.image?el('img',{class:'import-thumb',src:result.image,alt:'Civitai 效果图'}):null,result.generation.negative?el('p',{class:'metadata'},'负向提示词：'+result.generation.negative):null,el('p',{class:'metadata'},'参数：'+JSON.stringify(result.generation.parameters)));
 }catch(e){if(token===modalGeneration)$('civitaiStatus').textContent=e.message;}finally{b.disabled=false;}
};
function paintPreview(){ $('preview').replaceChildren(...state.parsed.map((p,i)=>{const select=el('select',{ 'aria-label':'片段 '+(i+1)+' 分类',onchange:e=>p.category=e.target.value},state.categories.map(c=>el('option',{value:c.id},c.label)));select.value=p.category;return el('div',{class:'preview-row'},el('div',{},el('span',{},p.text),p.name?el('p',{class:'metadata'},p.name):null,p.tags?.length?el('p',{class:'metadata'},p.tags.join(' · ')):null),select);}));}
async function parse(){
 const value=$('original').value;if(!value.trim())throw Error('请先输入提示词');
 const b=$('parse');b.disabled=true;const label=b.textContent;b.textContent='正在解析…';
 try{
  const result=await api('parse-preview','POST',{text:value});
  if($('original').value!==value)throw Error('原文已修改，请重新解析');
  state.parsed=result.fragments;state.parsedText=value;state.suggestedTitle=result.title||'';
  $('title').placeholder=state.suggestedTitle?'自动标题：'+state.suggestedTitle:'留空时自动生成标题';
  $('parseMode').textContent=(result.mode==='llm'?'AI 结构化解析':'本地规则解析')+' · '+state.parsed.length+' 个片段'+(result.warning?' · '+result.warning:'');
  paintPreview();return state.parsed;
 }finally{b.disabled=false;b.textContent=label;}
}
async function fileData(file){if(!file)return null;if(file.size>5*1024*1024)throw Error('图片不能超过 5 MB');return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('图片读取失败'));reader.readAsDataURL(file);});}
$('add').onclick=openModal;$('closeModal').onclick=$('cancel').onclick=()=>$('modal').close();$('closeDetail').onclick=()=>$('detail').close();
$('parse').onclick=async()=>{try{$('formError').textContent='';await parse();}catch(e){$('formError').textContent=e.message;}};
$('entry').onsubmit=async e=>{e.preventDefault();const submit=e.submitter;if($('parse').disabled)return;submit.disabled=true;try{$('formError').textContent='';const text=$('original').value;if(state.parsedText!==text)await parse();const r=await api('prompts','POST',{title:$('title').value,generated_title:state.suggestedTitle,text,source:$('source').value,image:$('image').files[0]?await fileData($('image').files[0]):state.comfyImage,generation:state.generation,workflow:state.workflow,fragments:state.parsed});$('modal').close();state.view='library';state.category='';state.query='';$('query').value='';await refresh();toast(r.duplicate?'相同原文已存在':'已保存 '+r.count+' 个片段');}catch(e){$('formError').textContent=e.message;}finally{submit.disabled=false;}};
$('original').addEventListener('input',()=>{if($('original').value!==state.parsedText){state.parsedText='';state.suggestedTitle='';$('title').placeholder='留空时自动生成标题';}});
$('comfyPick').onclick=()=>$('comfyFile').click();
$('comfyFile').onchange=async()=>{
 const file=$('comfyFile').files[0];$('comfyFile').value='';if(!file)return;
 const b=$('comfyPick'),token=modalGeneration;b.disabled=true;$('formError').textContent='';
 try{
  if(file.size>5*1024*1024)throw Error('文件不能超过 5 MB');
  const png=/\.png$/i.test(file.name),image=png?await fileData(file):null;
  const result=await api('comfy/inspect','POST',png?{png:image}:{workflow:JSON.parse(await file.text())});
  if(token!==modalGeneration||!$('modal').open)return;
  if($('original').value.trim()&&!confirm('用导入的正向提示词替换当前原文？'))return;
  $('civitaiPreview').replaceChildren();$('civitaiStatus').textContent='';$('image').value='';
  const select=el('select',{'aria-label':'采样阶段'},result.stages.map((s,i)=>el('option',{value:i,...(!s.positive.trim()?{disabled:''}:{})},'节点 '+s.node_id+' · '+s.node_type+' · '+(s.positive.slice(0,45)||'无正向提示词'))));
  const details=el('div',{class:'generation-detail'});
  function apply(){
   const stage=result.stages[Number(select.value)];if(!stage?.positive)return;
   importText(stage.positive);
   state.comfyImage=image;state.workflow=result.workflow;state.generation={format:'comfyui',negative:stage.negative,parameters:stage.parameters,models:result.models,node_id:stage.node_id,node_type:stage.node_type};
   details.replaceChildren(stage.negative?el('p',{class:'detail-text'},'负向提示词：'+stage.negative):null,el('p',{class:'metadata'},JSON.stringify(stage.parameters)),result.models.length?el('p',{class:'metadata'},'模型：'+result.models.join('、')):null);
  }
  select.value=String(result.stages.findIndex(s=>s.positive.trim()));select.onchange=apply;$('comfyStages').replaceChildren(select,details);apply();
  $('comfyStatus').textContent=file.name+' · '+(result.warning||'已提取正向、负向提示词和可识别的生成参数');
  $('source').value='ComfyUI · '+file.name;
 }catch(e){$('formError').textContent=e.message;}finally{b.disabled=false;}
};
let batchFiles=[],batchInspecting=false;
function drawBatchFiles(){
 $('batchFileList').replaceChildren(...batchFiles.map((entry,i)=>{
  if(entry.error)return el('div',{class:'batch-file'},el('strong',{},entry.name),el('p',{class:'error'},entry.error),btn('移除',()=>{batchFiles.splice(i,1);drawBatchFiles();},'quiet'));
  const select=el('select',{'aria-label':entry.name+' 采样阶段'},entry.result.stages.map((s,j)=>el('option',{value:j,...(!s.positive.trim()?{disabled:''}:{})},'节点 '+s.node_id+' · '+s.node_type+' · '+s.positive.slice(0,60))));
  select.value=String(entry.stage);select.onchange=()=>{entry.stage=Number(select.value);drawBatchFiles();};
  const stage=entry.result.stages[entry.stage];
  const check=el('input',{type:'checkbox','aria-label':'包含 '+entry.name});check.checked=entry.selected;check.onchange=()=>{entry.selected=check.checked;};
  return el('div',{class:'batch-file'},el('div',{class:'parse-header'},el('label',{class:'file-selection'},check,entry.name),btn('移除',()=>{batchFiles.splice(i,1);drawBatchFiles();},'quiet')),select,entry.result.warning?el('p',{class:'metadata'},entry.result.warning):null,el('p',{class:'detail-text'},stage.positive.slice(0,300)+(stage.positive.length>300?'…':'')),stage.negative?el('p',{class:'metadata'},'负向：'+stage.negative.slice(0,150)):null);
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
   return el('article',{class:'batch-job'},el('div',{class:'parse-header'},el('strong',{},'任务 #'+j.id),el('span',{class:'muted'},done+'/'+j.total)),el('progress',{max:j.total,value:done}),el('p',{class:'metadata'},'保存 '+c.saved+' · 重复 '+c.duplicate+' · 失败 '+c.failed+' · 等待 '+c.pending+' · 解析中 '+c.running),c.failed?btn('重试失败项',async()=>{try{await api('batches/'+j.id+'/retry','POST',{});await loadBatches();}catch(e){toast(e.message);}},'secondary'):null,detail);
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
let similarTarget=null,similarRequest=0;
function openSimilar(p=null){
 similarTarget=p;
 if(!p&&!$('original').value.trim())return toast('请先填写原始提示词');
 $('similarSemantic').checked=Boolean(p);$('similarResults').replaceChildren();$('similarStatus').textContent='';
 $('similarDialog').showModal();runSimilar();
}
async function runSimilar(){
 const request=++similarRequest,b=$('runSimilar'),target=similarTarget;
 b.disabled=true;$('similarStatus').textContent='正在检查…';$('similarResults').replaceChildren();
 try{
  const result=await api('similar','POST',{...(target?{id:target.id}:{text:$('original').value}),semantic:$('similarSemantic').checked});
  if(request!==similarRequest||!$('similarDialog').open)return;
  $('similarStatus').textContent=(result.mode==='hybrid'?'文字 + 向量相似度':'本地文字与概念相似度')+(result.warning?' · '+result.warning:'');
  const pct=v=>Math.round(Math.min(1,Math.max(0,v))*100)+'%';
  $('similarResults').replaceChildren(...(result.items.length?result.items.map(item=>{
   const canonical=item.canonical_id||item.id;
   return el('article',{class:'similar-item'},el('strong',{},item.title),el('p',{class:'detail-text'},item.preview),el('p',{class:'metadata'},'文字重合 '+pct(item.overlap)+' · 概念重合 '+pct(item.conceptOverlap)+(item.semantic!==null?' · 向量相似 '+pct(item.semantic):'')),
    target&&canonical!==target.id&&canonical!==target.duplicate_of?btn('归组至此主记录',async()=>{
     if(!confirm('将当前原文归组至选中主记录？原文、片段、图片和工作流均保留。'))return;
     try{await api('prompts/'+target.id+'/related','PATCH',{canonical_id:canonical});$('similarDialog').close();await refresh();toast('已归组，可随时解除');}catch(e){$('similarStatus').textContent=e.message;}
    },'secondary'):null);
  }):[el('p',{class:'muted'},'未找到达到相似度阈值的原文。')]));
 }catch(e){if(request===similarRequest)$('similarStatus').textContent=e.message;}finally{if(request===similarRequest)b.disabled=false;}
}
$('checkSimilar').onclick=()=>openSimilar();
$('runSimilar').onclick=runSimilar;$('closeSimilar').onclick=()=>$('similarDialog').close();
$('similarDialog').addEventListener('close',()=>{similarRequest++;$('runSimilar').disabled=false;});
$('sourceFilter').onchange=e=>{state.provider=e.target.value;state.theme='';state.galleryModel='';state.galleryLora='';refresh();};
for(const field of ['galleryModel','galleryLora'])$(field).onchange=e=>{state[field]=e.target.value;refresh();};
$('addedSort').onchange=e=>{state.addedSort=e.target.value;refresh();};
$('themeFilter').onchange=e=>{state.theme=e.target.value;refresh();};
$('partFilter').onchange=e=>{state.part=e.target.value;refresh();};
$('polarityFilter').onchange=e=>{state.polarity=e.target.value;refresh();};
$('modelFormat').onchange=e=>{
 if(state.selected.length&&($('combined').value!==composerText('positive')||$('negativeCombined').value!==composerText('negative'))&&!confirm('切换格式将重新生成已选片段，手动编辑内容会被替换。继续吗？')){e.target.value=state.model;return;}
 state.model=e.target.value;renderComposer(Boolean(state.selected.length));$('recommendResult').replaceChildren();
};
$('recommend').onclick=async()=>{
 const q=$('intent').value.trim(),b=$('recommend');if(!q)return toast('请先输入绘画需求');
 b.disabled=true;$('recommendResult').textContent='正在匹配已收藏的描述…';
 try{
  const result=await api('recommend','POST',{q,model:state.model});
  $('recommendResult').replaceChildren(el('p',{class:'metadata'},'找到 '+result.items.length+' 个可复用原文片段'),...result.items.map(f=>el('div',{class:'recommend-item'},el('strong',{},f.category_label),el('p',{},f.text))),result.missing.length?el('p',{class:'muted'},'未匹配：'+result.missing.join('、')):null,
  result.items.length?btn('添加推荐片段',()=>{
   if(($('combined').value!==composerText('positive')||$('negativeCombined').value!==composerText('negative'))&&!confirm('当前工作台包含手动编辑内容，添加推荐将按已选片段重新生成。继续吗？'))return;
   const existing=new Set(state.selected.map(f=>f.id));for(const f of result.items)if(!existing.has(f.id)){state.selected.push(f);existing.add(f.id);}
   renderComposer(true);renderResults();toast('已添加推荐片段');
  },'secondary wide'):null);
 }catch(e){$('recommendResult').textContent=e.message;}finally{b.disabled=false;}
};
$('openMcp').onclick=async()=>{
 $('mcpDialog').showModal();$('mcpStatus').textContent='检查 MCP 服务状态…';$('copyMcpCommand').disabled=true;
 $('mcpURL').value=location.origin+'/mcp';$('mcpCommand').value='';
 try{
  const status=await api('mcp-status');
  $('mcpStatus').textContent=status.enabled?'服务已启用 · '+status.tools+' 个只读工具 · '+(status.authentication==='bearer'?'Bearer Token 验证':'仅限本机访问'):'MCP 未启用，请检查 ATLAS_MCP_ENABLED 配置。';
  if(status.enabled){$('mcpCommand').value='codex mcp add prompt-atlas --url '+$('mcpURL').value+(status.authentication==='bearer'?' --bearer-token-env-var ATLAS_MCP_TOKEN':'');$('copyMcpCommand').disabled=false;}
 }catch(e){$('mcpStatus').textContent=e.message;}
};
$('closeMcp').onclick=()=>$('mcpDialog').close();
$('copyMcpCommand').onclick=()=>copy($('mcpCommand').value);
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
 const stop=isActiveJob(job)?btn(job.state==='cancelling'?'正在停止':'停止',()=>cancelCollection(job.id),'secondary'):null;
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
 $('openCollector').textContent=running.length?'采集中 · '+running.length+' 个任务 · 新增 '+running.reduce((n,j)=>n+j.collected,0):'网站采集';
 let finished=false;for(const j of jobs)if(!isActiveJob(j)&&j.finished_at&&!refreshedJobs.has(j.id)){refreshedJobs.add(j.id);finished=true;}
 if(finished)refresh();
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
configureCollection($('collectProvider').value);pollCollection();
let debounce;$('query').oninput=e=>{state.query=e.target.value;clearTimeout(debounce);debounce=setTimeout(()=>refresh(),160);};$('reset').onclick=()=>{$('query').value='';state.query='';state.part='';state.polarity='';$('partFilter').value='';$('polarityFilter').value='';refresh();};
$('clear').onclick=()=>{state.selected=[];renderComposer(true);renderResults();};$('combined').oninput=$('negativeCombined').oninput=()=>renderComposer(false);$('copyAll').onclick=()=>copy($('combined').value);$('copyNegative').onclick=()=>copy($('negativeCombined').value);
$('export').onclick=async()=>{try{const data=await api('export');const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=el('a',{href:url,download:'prompt-atlas-backup.json'});a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('知识库已导出');}catch(e){toast(e.message);}};
$('import').onclick=()=>$('importFile').click();
$('importFile').onchange=async()=>{
 const file=$('importFile').files[0];$('importFile').value='';if(!file)return;
 const b=$('import');b.disabled=true;
 try{
  if(file.size>32*1024*1024)throw Error('备份文件不能超过 32 MB，请使用数据库文件备份恢复较大的知识库');
  const backup=JSON.parse(await file.text());
  if(!Array.isArray(backup.prompts)||!Array.isArray(backup.fragments))throw Error('请选择 Prompt Atlas JSON 备份');
  if(!confirm('导入 '+backup.prompts.length+' 条原始提示词？重复原文将跳过，现有数据不会被覆盖。'))return;
  const r=await api('import','POST',backup);await refresh();toast('已导入 '+r.imported+' 条原文、'+r.fragments+' 个片段，跳过 '+r.duplicates+' 条重复原文');
 }catch(e){toast(e.message);}finally{b.disabled=false;}
};
try{const saved=JSON.parse(localStorage.getItem('atlas-composer')||'null');if(saved){state.selected=saved.items||[];$('combined').value=saved.text||'';$('negativeCombined').value=saved.negative||'';state.model=(saved.text||saved.negative||state.selected.length)&&['structured','generic','sdxl','flux'].includes(saved.model)?saved.model:'structured';$('modelFormat').value=state.model;}}catch{}
$('fusePrompt').onclick=async()=>{
 const draft=$('combined').value,negative=$('negativeCombined').value;if(!draft.trim()||fusing)return;
 if(!confirm('将当前正向草稿和绘画需求发送给已配置的 AI API 进行融合？负向提示词保持不变。'))return;
 fusing=true;$('fusePrompt').disabled=true;$('fuseStatus').textContent='正在融合，请稍候…';
 try{const r=await api('compose/fuse','POST',{positive:draft,intent:$('intent').value.trim()});
 if($('combined').value!==draft||$('negativeCombined').value!==negative||state.model!=='structured'){$('fuseStatus').textContent='草稿已改变，未覆盖当前输出。';return;}
 $('combined').value=r.positive;$('fuseStatus').textContent='AI 融合完成，请核对细节。'+(r.warnings?.length?' 冲突：'+r.warnings.join('；'):'');renderComposer(false);
 }catch(e){$('fuseStatus').textContent=e.message;}finally{fusing=false;renderComposer(false);}
};
$('outputSections').replaceChildren(...outputSections.map(x=>el('option',{value:x})));
 $('collapseTax').onclick=()=>{expanded.clear();renderTree();};$('rebuildOutput').onclick=()=>renderComposer(true);
 $('copyBoth').onclick=()=>copy([$('combined').value,$('negativeCombined').value?'[Negative] '+$('negativeCombined').value:''].filter(Boolean).join('\n\n'));
 $('exportPrompt').onclick=()=>{const text=[$('combined').value,$('negativeCombined').value?'[Negative] '+$('negativeCombined').value:''].filter(Boolean).join('\n\n');if(text.trim())downloadText('prompt-atlas-prompt.txt',text);else toast('没有可导出的内容');};
 $('detail').addEventListener('close',()=>{detailRequest++;});
 renderComposer(false);
try{state.categories=await api('categories');const parts=await api('body-parts');$('partFilter').append(...parts.map(p=>el('option',{value:p.id},p.label)));await refresh();}catch(e){$('results').replaceChildren(empty('无法连接本地服务',e.message,btn('重新加载',()=>location.reload())));}

setInterval(async()=>{
 if(document.hidden)return;
 try{state.ai=await api('ai-status');paintAI();}catch{}
},2500);
