// Titles describe a prompt; the original text is never changed.
const limit=40;
export function normalizeAutoTitle(value){
 if(typeof value!=='string')return '';
 const clean=value.trim().replace(/^["“”'「『]+|["“”'」』]+$/gu,'').trim();
 if(!clean||/[\r\n]/u.test(clean)||Array.from(clean).length>limit)return '';
 return clean;
}

const priorities=['pose','lighting','scene','composition','hair','style','face','expression','clothing','mood','subject','body','skin','makeup','color','quality','other','constraint'];
const concepts=[
 ['托腮',/托腮|托下巴|托住下巴|撑着下巴|撑下巴|轻托下巴|hand on chin|chin rest/iu],
 ['条状光影',/条状(?:日光|光线|光影)|百叶窗|striped light/iu],
 ['风吹发丝',/微风.*发丝|风吹.*发|发丝.*风|windblown hair/iu],
 ['窗边',/窗边|窗旁|靠窗|window side/iu],
 ['极近特写',/极近特写|大特写|extreme close.up/iu],
 ['侧光',/侧光|side light/iu],
 ['逆光',/逆光|背光|backlight/iu],
 ['胶片摄影',/胶片|film grain|film photography/iu]
];
function label(fragment){
 const text=fragment.text||'';
 for(const [name,pattern] of concepts)if(pattern.test(text)){
  if(name==='托腮'&&/左手|left hand/iu.test(text)&&!/右手|right hand/iu.test(text))return '左手托腮';
  if(name==='托腮'&&/右手|right hand/iu.test(text)&&!/左手|left hand/iu.test(text))return '右手托腮';
  return name;
 }
 const name=normalizeAutoTitle(fragment.name);
 if(name&&Array.from(name).length<=14)return name;
 const clause=text.trim().split(/[，,。！？；;\n]/u)[0].trim();
 if(Array.from(clause).length<=14)return clause;
 // Prefer recognizable tags to a sentence clipped at an arbitrary position.
 const tags=(fragment.tags||[]).filter(t=>typeof t==='string'&&t.trim()&&Array.from(t).length<=10);
 if(tags.length)return tags.filter((t,i)=>!tags.slice(0,i).some(x=>x.includes(t))).slice(0,2).join('');
 return Array.from(clause).slice(0,12).join('');
}
export function suggestTitle(source,fragments=[]){
 const ordered=[...fragments].filter(f=>f.polarity!=='negative'&&f.category!=='constraint').sort((a,b)=>priorities.indexOf(a.category)-priorities.indexOf(b.category));
 const labels=[];
 for(const fragment of ordered){
  const candidate=label(fragment);
  if(!candidate||labels.some(x=>x.includes(candidate)||candidate.includes(x)))continue;
  if(Array.from([...labels,candidate].join(' · ')).length>limit)continue;
  labels.push(candidate);
  if(labels.length===3)break;
 }
 if(labels.length)return labels.join(' · ');
 return Array.from(String(source||'').trim().split(/[。！？；;\n]/u)[0]).slice(0,limit).join('')||'未命名提示词';
}
