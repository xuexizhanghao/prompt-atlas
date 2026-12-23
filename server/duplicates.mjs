import {normalizeText,directionConflict} from './concepts.mjs';
import {similarityTokens} from './recommend.mjs';

// 只差标点、大小写、冠词或 (文字:1.2) 权重的写法视为同一条
export function duplicateKey(text){
 return normalizeText(text).replace(/:\s*\d+(?:\.\d+)?\s*(?=\))/g,'').replace(/(?<!\d)\.|\.(?!\d)|[^\p{L}\p{N}.%/\s]/gu,' ')
  .replace(/\b(?:a|an|the)\b/g,' ').replace(/\s+/g,' ').trim();
}
// 每行一个含义。两段文字涉及的含义不一致时不算近似，避免把红裙和蓝裙、长发和短发归到一起
const contrasts=['红|red|crimson|scarlet','橙|orange','黄|yellow','金色|金发|gold|golden|blonde|blond','绿|green','青|cyan|teal','蓝|blue','紫|purple|violet','粉|pink','黑|black','白|white','灰|gray|grey','银|silver','棕|褐|brown',
 '左|left','右|right','前|front','后|back|behind','上方|above|high angle|俯拍|俯视','下方|below|low angle|仰拍|仰视','长发|long hair|长袖|long sleeve|long sleeves','短发|short hair|短袖|short sleeve|short sleeves|sleeveless|无袖',
 '男|man|male|boy|men','女|woman|female|girl|women','冷|cool|cold','暖|warm','白天|日间|day|daylight','夜|night','日出|晨|sunrise|dawn|morning','日落|黄昏|sunset|dusk','晴|sunny','雨|rain|rainy','雪|snow|snowy','雾|fog|mist',
 '站|standing','坐|sitting|seated','躺|卧|lying|reclining','跪|kneeling','蹲|squatting|crouching','睁|open','闭|closed','柔|soft','硬|hard|harsh','直发|straight','卷|curly|wavy','特写|close up|closeup','全身|full body','半身|half body|upper body','侧|side|profile'
].map(line=>{
 const words=line.split('|'),han=words.filter(w=>/\p{Script=Han}/u.test(w)),latin=words.filter(w=>!/\p{Script=Han}/u.test(w));
 const re=new RegExp([...han,...(latin.length?['(?<![a-z])(?:'+latin.join('|')+')(?![a-z])']:[])].join('|'));
 return text=>re.test(text);
});
const signature=text=>contrasts.map(has=>has(text)?1:0).join('')+'|'+(text.match(/\d+(?:\.\d+)?/g)||[]).sort().join(',');

const comparable=(a,b)=>a.polarity===b.polarity&&a.signature===b.signature&&!directionConflict(a.text,{text:b.text});
function merge(target,node){target.ids.push(...node.ids);target.variants.push(...node.variants);for(const p of node.prompts)target.prompts.add(p);}
const bySize=(a,b)=>b.ids.length-a.ids.length||a.ids[0]-b.ids[0];
const copy=n=>({...n,ids:[...n.ids],variants:[...n.variants],prompts:new Set(n.prompts)});

export function exactGroups(rows){
 const groups=new Map();
 for(const row of rows){
  const text=duplicateKey(row.text)||normalizeText(row.text),key=row.polarity+'\0'+text;
  let g=groups.get(key);
  if(!g)groups.set(key,g={text,display:row.text,category:row.category,polarity:row.polarity,signature:signature(text),ids:[],variants:[{text:row.text,count:0}],prompts:new Set()});
  g.ids.push(row.id);g.variants[0].count++;g.prompts.add(row.prompt_id);
 }
 return [...groups.values()].sort(bySize);
}
// 只和各组的代表比较，不会出现 A 像 B、B 像 C 就把 A 和 C 连成一组
export function textGroups(nodes,threshold=.8){
 const tokens=new Map(nodes.map(n=>[n,similarityTokens(n.text)])),frequency=new Map();
 for(const set of tokens.values())for(const t of set)frequency.set(t,(frequency.get(t)||0)+1);
 const index=new Map(),leaders=[];
 for(const node of nodes){
  const set=tokens.get(node),sorted=[...set].sort((a,b)=>frequency.get(a)-frequency.get(b)||(a<b?-1:1));
  // 相似度达标的两段文字，最少见的几个词里必有相同的，只需比较这些候选
  const prefix=sorted.slice(0,sorted.length-Math.ceil(threshold*sorted.length-1e-9)+1),seen=new Set();
  let best=null,score=0;
  for(const t of prefix)for(const leader of index.get(t)||[]){
   if(seen.has(leader))continue;seen.add(leader);
   const other=tokens.get(leader.source);
   if(Math.min(set.size,other.size)<threshold*Math.max(set.size,other.size)||!comparable(node,leader))continue;
   let same=0;for(const x of set)if(other.has(x))same++;
   const value=same/(set.size+other.size-same);
   if(value>=threshold&&value>score){best=leader;score=value;}
  }
  if(best){merge(best,node);continue;}
  const leader={...copy(node),source:node};leaders.push(leader);
  for(const t of prefix){if(!index.has(t))index.set(t,[]);index.get(t).push(leader);}
 }
 return leaders.map(({source,...g})=>g).sort(bySize);
}
export function semanticGroups(nodes,vectors,threshold=.92){
 const leaders=[],rest=[],buckets=new Map();
 for(const node of nodes){
  const raw=vectors.get(node.ids[0]),norm=raw?Math.hypot(...raw):0;
  if(!norm||!Number.isFinite(norm)){rest.push(copy(node));continue;}
  const vector=Float32Array.from(raw,n=>n/norm),key=node.polarity+node.signature+raw.length,bucket=buckets.get(key)||[];
  let best=null,score=threshold;
  for(const leader of bucket){let s=0;const v=leader.vector;for(let i=0;i<v.length;i++)s+=v[i]*vector[i];if(s>=score&&comparable(node,leader)){best=leader;score=s;}}
  if(best){merge(best,node);best.lowest=Math.min(best.lowest,score);continue;}
  const leader={...copy(node),vector,lowest:1};leaders.push(leader);bucket.push(leader);buckets.set(key,bucket);
 }
 return [...leaders.map(({vector,...g})=>g),...rest].sort(bySize);
}
