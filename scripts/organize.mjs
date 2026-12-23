// 整理已入库的老数据：统一中文标签、按新规则归类、识别负向描述、清除网页杂项。
//   node scripts/organize.mjs                 预览，不写数据库
//   node scripts/organize.mjs --check         是否还需要整理：0 已完成，10 需要整理
//   node scripts/organize.mjs --apply         执行整理并记录完成
//   node scripts/organize.mjs --ai            预览剩余未归类片段需要多少次 AI 请求
//   node scripts/organize.mjs --ai --apply    用已配置的解析 API 归类剩余片段（会发送片段文字，产生用量）
//   --limit=N 限制 AI 处理的条数；PostgreSQL 写入前需自行备份并加 --backed-up
import {resolve} from 'node:path';
import {createStore} from '../server/store.mjs';
import {createAI} from '../server/ai.mjs';
import {protect} from './backup-sqlite.mjs';

// 归类规则有大改动时换一个名字，Windows 下次启动会再整理一次
const TASK='organize-2026-12';
const BATCH=25,PARALLEL=3,MAX_FAILED=3;
const args=process.argv.slice(2),limitArg=args.find(a=>a.startsWith('--limit=')),flags=new Set(args.filter(a=>a!==limitArg));
const limit=limitArg?Number(limitArg.slice(8)):Infinity;
const unknown=[...flags].filter(a=>!['--check','--apply','--ai','--backed-up'].includes(a));
if(unknown.length||(limitArg&&!(Number.isInteger(limit)&&limit>0))){console.error('参数无效：'+(unknown.join(' ')||limitArg));process.exit(2);}
const apply=flags.has('--apply'),postgresUrl=process.env.ATLAS_POSTGRES_URL,dbPath=process.env.ATLAS_DB||resolve('data/atlas.sqlite');
const store=createStore(dbPath,{postgresUrl,recoverBatches:false});
const guard=()=>protect(dbPath,{postgresUrl,backedUp:flags.has('--backed-up'),label:'organize'});
try{
 if(flags.has('--check')){
  if(!store.maintenance.done(TASK)){
   if(store.stats().prompts>0)process.exitCode=10;
   else store.maintenance.finish(TASK,{empty:true});// 全新的空库没有老数据
  }
 }else if(flags.has('--ai'))await organizeWithAI();
 else{
  if(apply)await guard();
  const report=store.reclassify({apply,removeNoise:true});
  if(apply)store.maintenance.finish(TASK,report);
  const rows=[['片段总数',report.fragments],['分类有变化',report.paths_changed],['标签改为统一中文',report.tags_changed],['新识别为负向描述',report.marked_negative],
   [apply?'已删除网页杂项、编号和小标题':'将删除网页杂项、编号和小标题',apply?report.noise_removed:report.noise],['手动或 AI 归类，保持不变',report.kept_manual_or_ai],['未归类',report.unclassified_before+' → '+report.unclassified_after]];
  console.log(apply?'整理完成':'整理预览（未写入）');for(const [name,value] of rows)console.log('  '+name+'：'+value);
  if(!apply)console.log('加 --apply 执行。');
 }
}finally{store.close();}

async function organizeWithAI(){
 const ai=createAI(),all=store.looseFragments(),todo=all.slice(0,limit),batches=[];
 for(let i=0;i<todo.length;i+=BATCH)batches.push(todo.slice(i,i+BATCH));
 console.log('规则未能归类：'+all.length+' 条不同的文字；本次处理 '+todo.length+' 条，约 '+batches.length+' 次 AI 请求');
 if(!todo.length)return;
 if(!ai.status().parser){console.error('未配置解析 API：请在 .env 设置 ATLAS_AI_ENABLED=1 和 ATLAS_AI_BASE_URL、ATLAS_AI_API_KEY、ATLAS_AI_MODEL。');process.exitCode=3;return;}
 if(!apply){console.log('使用模型 '+ai.status().model+'。加 --apply 执行，片段文字会发送给该服务。');return;}
 await guard();
 let next=0,classified=0,skipped=0,failed=0,inRow=0;
 async function work(){
  while(next<batches.length&&inRow<MAX_FAILED){
   const batch=batches[next++];let result;
   try{result=await ai.classify(batch.map(b=>b.text));inRow=0;}
   catch(e){failed++;inRow++;console.error('  一批失败，未改动：'+e.message);continue;}
   // 每批单独保存，中途停止后再次运行会从剩余的继续
   store.saveAIPaths(batch.map((b,i)=>({ids:b.ids,...result[i]})));
   for(const r of result)r.paths.length?classified++:skipped++;
   console.log('  已处理 '+(classified+skipped)+' / '+todo.length);
  }
 }
 await Promise.all(Array.from({length:PARALLEL},work));
 console.log('AI 归类 '+classified+' 条，'+skipped+' 条没有合适的分类，'+failed+' 批失败');
 if(failed){if(inRow>=MAX_FAILED)console.error('连续失败，已停止。请检查 API 配置或额度，之后重新运行会继续处理剩余部分。');process.exitCode=1;}
}
