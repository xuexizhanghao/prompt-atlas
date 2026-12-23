// 统计有多少片段重复或近似。只读：不写数据库、不生成文件、不调用任何外部接口。
//   node scripts/analyze-duplicates.mjs                     文字报告
//   node scripts/analyze-duplicates.mjs --examples=30       每部分显示更多样例
//   node scripts/analyze-duplicates.mjs --text=0.8          文字相似度门槛（0.5–1）
//   node scripts/analyze-duplicates.mjs --semantic=0.92     语义相似度门槛（0.5–1）
//   node scripts/analyze-duplicates.mjs --semantic-limit=8000  参与语义比较的上限
//   node scripts/analyze-duplicates.mjs --json              输出 JSON
import {DatabaseSync} from 'node:sqlite';
import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {categories,isNoise} from '../server/parser.mjs';
import {isNegation} from '../src/taxonomy.js';
import {exactGroups,textGroups,semanticGroups} from '../server/duplicates.mjs';

const fail=message=>{console.error(message);process.exit(2);};
const options={examples:12,text:.8,semantic:.92,'semantic-limit':8000,json:false};
for(const arg of process.argv.slice(2)){
 const [,name,value]=arg.match(/^--([a-z-]+)(?:=(.+))?$/)||[];
 if(!(name in options)||(name==='json')!==(value===undefined))fail('未知参数：'+arg);
 const number=Number(value),ratio=['text','semantic'].includes(name);
 if(name!=='json'&&!(ratio?number>=.5&&number<=1:Number.isInteger(number)&&number>=0))fail('参数值无效：'+arg);
 options[name]=name==='json'?true:number;
}
const url=process.env.ATLAS_POSTGRES_URL,path=process.env.ATLAS_DB||resolve('data/atlas.sqlite');
async function connect(){
 if(url){
  const {default:pg}=await import('pg');
  const client=new pg.Client({connectionString:url,connectionTimeoutMillis:10000,application_name:'atlas-analyze-duplicates'});
  await client.connect();await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
  return {name:'PostgreSQL',all:async(sql,values=[])=>{let i=0;return (await client.query(sql.replace(/\?/g,()=>'$'+ ++i),values)).rows;},close:()=>client.end()};
 }
 if(!existsSync(path))fail('找不到数据库：'+path);
 const db=new DatabaseSync(path,{readOnly:true});
 return {name:'SQLite',all:async(sql,values=[])=>db.prepare(sql).all(...values),close:()=>db.close()};
}
const db=await connect();
try{
 const originals=new Map((await db.all('SELECT id,original_text FROM prompts')).map(p=>[p.id,p.original_text]));
 const all=(await db.all('SELECT id,prompt_id,text,start,category,metadata FROM fragments ORDER BY id'));
 // 网页按钮文字、单独编号和小标题不是描述，单独计数，避免虚增重复率
 const rows=all.filter(f=>!isNoise(f.text,originals.get(f.prompt_id)||'',f.start)).map(({metadata,...row})=>{
  let info={};try{info=JSON.parse(metadata)||{};}catch{}
  return {...row,polarity:info.polarity==='negative'||isNegation(row.text)?'negative':'positive'};
 });
 const exact=exactGroups(rows),text=textGroups(exact,options.text);

 // 语义比较使用已经建好的向量，片段最多的那一套索引
 const [index]=await db.all('SELECT index_key,count(*) AS n FROM fragment_embeddings GROUP BY index_key ORDER BY count(*) DESC,index_key LIMIT 1');
 let semantic=null,compared=0;
 if(index){
  const picked=text.slice(0,options['semantic-limit']),vectors=new Map();
  for(let i=0;i<picked.length;i+=500){
   const ids=picked.slice(i,i+500).map(g=>g.ids[0]);
   for(const row of await db.all('SELECT fragment_id,vector FROM fragment_embeddings WHERE index_key=? AND fragment_id IN ('+ids.map(()=>'?').join(',')+')',[index.index_key,...ids])){
    try{const v=JSON.parse(row.vector);if(Array.isArray(v)&&v.length)vectors.set(row.fragment_id,Float32Array.from(v));}catch{}
   }
  }
  compared=vectors.size;semantic=[...semanticGroups(picked,vectors,options.semantic),...text.slice(picked.length)];
 }
 const label=new Map(categories.map(c=>[c.id,c.label])),final=semantic||text;
 const byCategory=new Map();
 for(const g of final){const c=byCategory.get(g.category)||{category:label.get(g.category)||g.category,fragments:0,groups:0};c.fragments+=g.ids.length;c.groups++;byCategory.set(g.category,c);}
 const example=g=>({count:g.ids.length,prompts:g.prompts.size,category:label.get(g.category)||g.category,ids:g.ids.slice(0,20),variants:[...g.variants].sort((a,b)=>b.count-a.count).slice(0,6)});
 const pick=(groups,test)=>groups.filter(test).slice(0,options.examples).map(example);
 const textSizes=new Map(text.map(g=>[g.ids[0],g.variants.length]));
 const report={
  database:db.name,prompts:originals.size,fragments:rows.length,noise:all.length-rows.length,
  thresholds:{text:options.text,semantic:options.semantic},
  after_exact:exact.length,after_text:text.length,after_semantic:semantic?semantic.length:null,
  semantic_compared:compared,semantic_eligible:text.length,
  used_once:final.filter(g=>g.ids.length===1).length,
  by_category:[...byCategory.values()].sort((a,b)=>(b.fragments-b.groups)-(a.fragments-a.groups)),
  examples:{
   exact:pick(exact,g=>g.ids.length>1),
   text:pick(text,g=>g.variants.length>1),
   semantic:semantic?semantic.filter(g=>g.variants.length>(textSizes.get(g.ids[0])||1)).sort((a,b)=>a.lowest-b.lowest).slice(0,options.examples).map(g=>({...example(g),lowest:Number(g.lowest.toFixed(3))})):[]
  }
 };
 if(options.json)console.log(JSON.stringify(report,null,2));
 else print(report);
}finally{await db.close();}

function print(r){
 const share=n=>r.fragments?(n/r.fragments*100).toFixed(1)+'%':'—',short=t=>{const s=t.replace(/\s+/g,' ');return s.length>90?s.slice(0,90)+'…':s;};
 const line=(name,n)=>console.log('  '+name+'：剩 '+n+' 条，可合并 '+(r.fragments-n)+' 条（'+share(r.fragments-n)+'）');
 console.log('片段重复分析（'+r.database+'，只读）\n\n共 '+r.prompts+' 条提示词，'+r.fragments+' 个描述片段'+(r.noise?'（另有 '+r.noise+' 个网页杂项、编号或小标题，未计入）':''));
 if(!r.fragments)return console.log('没有可分析的片段。');
 console.log('\n累计可合并');
 line('完全相同',r.after_exact);line('加上写法接近（≥ '+r.thresholds.text+'）',r.after_text);
 if(r.after_semantic===null)console.log('  加上意思相同：未分析，还没有向量索引');
 else{
  line('加上意思相同（≥ '+r.thresholds.semantic+'）',r.after_semantic);
  if(r.semantic_compared<r.semantic_eligible)console.log('  注意：语义只比较了 '+r.semantic_compared+' / '+r.semantic_eligible+' 条，其余缺少向量或超出 --semantic-limit，实际重复可能更多');
 }
 console.log('  合并后只出现过一次的片段：'+r.used_once+' 条');
 console.log('\n各分类');
 for(const c of r.by_category)console.log('  '+c.category+'：'+c.fragments+' → '+c.groups);
 const show=(title,list)=>{if(!list.length)return;console.log('\n'+title);for(const g of list){console.log('  ['+g.category+'] '+g.count+' 个片段，来自 '+g.prompts+' 条提示词'+(g.lowest?'，最低相似度 '+g.lowest:''));for(const v of g.variants)console.log('    '+v.count+'× '+short(v.text));}};
 show('完全相同（出现最多的）',r.examples.exact);show('写法接近（请检查是否合理）',r.examples.text);show('意思相同（从最不确定的开始，请检查是否合理）',r.examples.semantic);
}
