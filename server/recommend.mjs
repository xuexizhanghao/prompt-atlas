import {composeSections} from '../src/compose.js';
import {detectConcepts,normalizeText,fragmentEvidence,directionConflict} from './concepts.mjs';

export function similarityTokens(value){
 const text=normalizeText(value);
 const tokens=new Set(text.match(/[a-z][a-z0-9']*|\d+(?:\.\d+)?/g)||[]);
 for(const run of text.match(/\p{Script=Han}+/gu)||[]){
  if(run.length===1)tokens.add(run);
  for(let i=0;i<run.length-1;i++)tokens.add(run.slice(i,i+2));
 }
 return tokens;
}
function jaccard(a,b){if(!a.size||!b.size)return 0;let n=0;for(const x of a)if(b.has(x))n++;return n/(a.size+b.size-n);}
export function promptSimilarity(text,row){
 const a=normalizeText(text),b=normalizeText(row.original_text);
 const normalized=a===b;
 const overlap=jaccard(similarityTokens(a),similarityTokens(b));
 const ca=new Set(detectConcepts(a).map(c=>c.id)),cb=new Set(detectConcepts(b).map(c=>c.id));
 const conceptOverlap=jaccard(ca,cb);
 const score=normalized?1:Math.max(overlap,.7*overlap+.3*conceptOverlap);
 return {id:row.id,title:row.title,preview:row.original_text.slice(0,300),canonical_id:row.duplicate_of??null,normalized,overlap,conceptOverlap,score};
}
export function similarPrompts(text,rows,vector=null,centroids=new Map()){
 return rows.map(row=>{
  const result=promptSimilarity(text,row),centroid=centroids.get(row.id);
  const semantic=vector&&centroid&&vector.length===centroid.length?vector.reduce((sum,n,i)=>sum+n*centroid[i],0):null;
  return {...result,semantic,rank:Math.max(result.score,semantic===null?0:semantic*.9)};
 }).filter(r=>r.score>=.42||(r.semantic!==null&&r.semantic>=.76)).sort((a,b)=>b.rank-a.rank||b.id-a.id).slice(0,12);
}
const order=['subject','face','body','hair','skin','makeup','expression','pose','clothing','scene','lighting','composition','color','style','mood','quality','other','constraint'];
// Use exact stored fragments only. Each requested clause gets at most one choice.
export function composeFromLibrary(query,search,{model='generic'}={}){
 const clauses=query.split(/[，,。；;\n]+/).map(s=>s.trim()).filter(Boolean).slice(0,12);
 const selected=[],missing=[],parts=[],seen=new Set(),seenText=new Set();
 for(const clause of clauses){
  const requested=detectConcepts(clause);
  // Separate different requested categories, but keep action + associated body parts together.
  const groups=new Map();
  for(const c of requested){
   const key=requested.some(x=>x.category==='pose')&&['pose','face','body'].includes(c.category)?'pose':c.category;
   if(!groups.has(key))groups.set(key,[]);
   groups.get(key).push(c.label);
  }
  const facets=groups.size>1?[...groups].map(([category,labels])=>({category,query:labels.join(' ')})):[{category:groups.has('pose')?'pose':'',query:clause}];
  for(const facet of facets){
   if(parts.length>=12)break;
   const candidates=search(facet.query,facet.category).filter(f=>f.polarity!=='negative'&&f.category!=='constraint'&&!directionConflict(clause,f));
   const best=candidates.find(f=>{
    const e=fragmentEvidence(facet.query,f);
    if(detectConcepts(facet.query).length)return e.coverage>=.5&&(facet.category!=='pose'||f.category==='pose');
    return normalizeText(f.text).includes(normalizeText(facet.query));
   });
   if(!best){missing.push(facet.query);parts.push({query:facet.query,fragment:null});continue;}
   const norm=normalizeText(best.text);
   if(!seen.has(best.id)&&!seenText.has(norm)){seen.add(best.id);seenText.add(norm);selected.push(best);}
   parts.push({query:facet.query,fragment:best.id});
  }
 }
 selected.sort((a,b)=>order.indexOf(a.category)-order.indexOf(b.category));
 const separator=model==='flux'?'. ':model==='sdxl'?', ':'，';
 return {items:selected,missing:[...new Set(missing)],facets:parts,model,text:model==='structured'?composeSections(selected,model).positive:selected.map(f=>f.text).join(separator)};
}
