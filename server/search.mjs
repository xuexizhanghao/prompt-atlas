import {fragmentEvidence} from './concepts.mjs';
// Rank fusion prevents mixing raw lexical scores with cosine similarities.
export function hybridRank(lexical,semantic,limit=100,query=''){
 const values=new Map();
 for(const [rows,weight] of [[lexical,1],[semantic,1]]){
  for(const [i,row] of rows.entries()){
   const existing=values.get(row.id)||{row,score:0,match:[]};
   if(typeof row.similarity==='number')existing.row={...existing.row,similarity:row.similarity};
   existing.score+=weight/(60+i+1);
   existing.match.push(rows===lexical?'keyword':'semantic');
   values.set(row.id,existing);
  }
 }
 for(const item of values.values())if(query){
  const evidence=fragmentEvidence(query,item.row);
  // Bounded local reranking: reward directly covered visual concepts without
  // comparing raw keyword scores to raw cosine scores.
  item.score+=evidence.coverage*.012+(evidence.exact?.006:0)+Math.min(2,evidence.direction)*.004;
  item.row={...item.row,matched_concepts:evidence.labels,coverage:evidence.coverage};
 }
 return [...values.values()].sort((a,b)=>b.score-a.score||b.row.id-a.row.id).slice(0,limit).map(x=>({...x.row,score:x.score,match:x.match}));
}
export function semanticRank(rows,vector,threshold=.35){
 return rows.map(({embedding,...row})=>{
  if(!Array.isArray(embedding)||embedding.length!==vector.length)return null;
  const similarity=embedding.reduce((s,n,i)=>s+n*vector[i],0);
  return similarity>=threshold?{...row,similarity}:null;
 }).filter(Boolean).sort((a,b)=>b.similarity-a.similarity||b.id-a.id);
}
export function embeddingText(row){return [row.text,row.category_label,row.name,...row.tags,...row.body_parts,...Object.entries(row.attributes).map(([k,v])=>k+' '+v)].filter(Boolean).join('\n');}

// Shared read-only retrieval used by the web API and MCP.
export async function retrieveFragments(store,ai,{q='',mode='hybrid',...filters}={}){
 const lexical=store.search({q,...filters});
 const status=ai.status(),index=store.indexStatus(status.indexKey);
 if(mode==='keyword')return {items:lexical,mode:'keyword',warning:null,index};
 if(!q||!status.embedding||!index.indexed)return {items:lexical,mode:'keyword',warning:q?'向量模型未配置或尚未建立索引，已使用关键词搜索。':null,index};
 try{
  const [vector]=await ai.embed([q]);
  const semantic=store.semanticSearch(status.indexKey,vector,filters,q);
  return {items:hybridRank(lexical.slice(0,100),semantic.slice(0,100),100,q),mode:'hybrid',warning:index.indexed<index.total?'部分片段尚未建立向量索引。':null,index};
 }catch{return {items:lexical,mode:'keyword',warning:'语义检索失败，已回退关键词搜索。',index};}
}
