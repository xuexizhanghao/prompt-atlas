export const outputSections=['Composition','Camera','Blade finish','Character','Face','Body','Hair','Makeup','Expression','Outfit','Weapon','Pose','Subject','Objects','Scene','Light','Materials','Color','Style','Typography','Mood','Details','Constraints'];
const groups={'主体与关系':'Subject','人物整体特征':'Character','面部特征':'Face','身体与局部部位':'Body','发型与头发':'Hair','妆容与皮肤':'Makeup','表情与视线':'Expression','姿势与动作':'Pose','服装与配饰':'Outfit','非人物主体':'Objects','场景与环境':'Scene','构图与空间':'Composition','摄影与镜头':'Camera','光线与阴影':'Light','色彩与影调':'Color','艺术风格与质感':'Style','文字与平面设计':'Typography','氛围与叙事':'Mood','提示词控制':'Constraints'};
const legacy={subject:'Character',face:'Face',body:'Body',hair:'Hair',skin:'Makeup',makeup:'Makeup',expression:'Expression',pose:'Pose',clothing:'Outfit',scene:'Scene',lighting:'Light',composition:'Composition',color:'Color',style:'Style',mood:'Mood',quality:'Details',constraint:'Constraints'};
export const validSection=s=>typeof s==='string'&&s.trim().length>0&&s.trim().length<=80&&!/[\[\]\r\n]/.test(s);
export function sectionFor(f){
 if(validSection(f.output_section))return f.output_section.trim();
 const paths=f.taxonomy_paths||[];
 const oldLabels={'主体':'subject','面部与五官':'face','身体':'body','发型':'hair','皮肤':'skin','妆容':'makeup','表情与视线':'expression','动作姿态':'pose','服装与配饰':'clothing','环境场景':'scene','光影':'lighting','构图与镜头':'composition','色彩':'color','艺术与摄影风格':'style','情绪氛围':'mood','画质与后期':'quality','约束':'constraint'};
 const category=f.category||oldLabels[f.category_label];
 if(f.taxonomy_origin==='manual'&&paths.length&&groups[paths[0].split(' / ')[0]])return groups[paths[0].split(' / ')[0]];
 const k=paths.find(k=>groups[k.split(' / ')[0]]===legacy[category])||paths[0];
 if(k?.endsWith(' / 材质表现')||k?.endsWith(' / 表面纹理'))return 'Materials';
 return legacy[category]||groups[k?.split(' / ')[0]]||'Details';
}
export function parseSections(value){
 const t=String(value||'').trim(),hits=[...t.matchAll(/^\[([^\[\]\r\n]{1,80})\][ \t]+(?=\S)/gm)];
 if(!hits.length||hits[0].index!==0)return [];
 return hits.map((m,i)=>({section:m[1].trim(),content:t.slice(m.index+m[0].length,hits[i+1]?.index??t.length).trim()})).filter(r=>r.content);
}
const negativeHeader=s=>/^(negative(?: prompt| prompts)?|负向提示词|负向描述)$/i.test(s.trim());
const paragraph=parts=>parts.reduce((acc,t)=>acc?acc+(/[.!?;。！？；]$/.test(acc)?' ':'. ')+t:t,'');
// 负向提示词里直接写不想要的东西，去掉句首的否定词，避免“no 水印”变成双重否定
const plainNegative=text=>text.replace(/(^|[,，、\n]\s*)(?:no|without|avoid|不要|避免|禁止|没有|无任何)\s*(?=\S)/giu,(m,lead,offset,whole)=>/^[a-z]+$/i.test(m.slice(lead.length))?m:lead).trim();
export function composeSections(items,model='structured'){
 const unique=[...new Map(items.map(f=>[f.id??f.text,f])).values()];
 if(model!=='structured'){const sep=model==='flux'?'. ':model==='sdxl'?', ':'，';return {positive:unique.filter(f=>f.polarity!=='negative').map(f=>f.text).join(sep),negative:unique.filter(f=>f.polarity==='negative').map(f=>plainNegative(f.text)).join(sep)};}
 const rows=new Map(),neg=new Set();let explicit=false;
 const add=(section,text)=>{if(!text.trim())return;const k=section.toLowerCase();if(!rows.has(k))rows.set(k,{section,parts:new Set()});rows.get(k).parts.add(text.trim());};
 for(const f of unique){const sections=parseSections(f.text);
  if(f.polarity==='negative'){for(const t of sections.length?sections.map(r=>r.content):[f.text])neg.add(plainNegative(t));continue;}
  if(sections.length){explicit=true;for(const r of sections)if(negativeHeader(r.section))neg.add(r.content);else add(r.section,r.content);}
  else add(sectionFor(f),f.text);
 }
 const sorted=[...rows.values()];if(!explicit){const rank=x=>outputSections.indexOf(x)<0?outputSections.length:outputSections.indexOf(x);sorted.sort((a,b)=>rank(a.section)-rank(b.section));}
 return {positive:sorted.map(r=>'['+r.section+'] '+paragraph([...r.parts])).join('\n\n'),negative:[...neg].join(', ')};
}
