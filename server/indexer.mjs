// A single shared writer for background and manual indexing.
export function createIndexer(store,ai,{auto=true}={}){
 let running=false,queued=false,stopped=false,paused=false,error=null;
 function status(){return {auto,running,paused,error};}
 async function one(){
  const config=ai.status();
  if(!config.embedding)throw Error('未配置向量模型');
  const rows=store.pendingEmbeddings(config.indexKey,config.batchSize);
  if(!rows.length)return {...store.indexStatus(config.indexKey),saved:0};
  const vectors=await ai.embed(rows.map(r=>r.text));
  if(stopped)return {...store.indexStatus(config.indexKey),saved:0};
  const saved=store.saveEmbeddings(config.indexKey,rows,vectors);
  return {...store.indexStatus(config.indexKey),saved};
 }
 async function run(all){
  if(running||stopped)throw Error('索引任务正在执行，请稍后再试');
  running=true;let count=0,stale=0;
  try{
   let r;
   do{
    r=await one();count+=r.saved;
    if(r.indexed>=r.total||stopped||!all)break;
    if(!r.saved&&++stale>=3)throw Error('索引数据持续变化，请稍后重试');
    if(r.saved)stale=0;
    await new Promise(resolve=>setImmediate(resolve));
   }while(!stopped);
   paused=false;error=null;
   return {...r,saved:count};
  }catch(e){paused=true;error='向量索引生成失败，已暂停自动任务。请检查配置后手动重试。';throw e;}
  finally{running=false;}
 }
 function wake(){
  if(!auto||stopped||paused||running||queued||!ai.status().embedding)return;
  queued=true;setImmediate(()=>{queued=false;if(!running&&!stopped&&!paused)run(true).catch(()=>{});});
 }
 return {status,wake,stop(){stopped=true;},async manual(){
  if(running)throw Error('索引任务正在执行，请稍后再试');
  paused=false;error=null;
  const result=await run(false);wake();return result;
 },async drain(){if(!ai.status().embedding)return;return run(true);}};
}
