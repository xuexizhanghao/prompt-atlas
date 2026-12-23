import {MessageChannel,Worker,receiveMessageOnPort} from 'node:worker_threads';
import {readFileSync} from 'node:fs';

function postgresSQL(sql){
 let index=0;
 return sql
  .replace(/\?/g,()=>'$'+ ++index)
  .replace(/\$(\d+) IS NULL/g,(_,parameter)=>'$'+parameter+'::integer IS NULL')
  .replace(/\bjson_(extract|type|array_length|set)\(/g,'atlas_json_$1(')
  .replace(/,json\((\$\d+)\)/g,',$1')
  .replace(/\binstr\(/g,'strpos(')
  .replace(/\bBEGIN IMMEDIATE\b/g,'BEGIN')
  .replace(/INSERT OR REPLACE INTO fragment_embeddings\(fragment_id,index_key,vector\) VALUES \(([^)]+)\)/,
   'INSERT INTO fragment_embeddings(fragment_id,index_key,vector) VALUES ($1) ON CONFLICT(fragment_id,index_key) DO UPDATE SET vector=EXCLUDED.vector');
}

export function openPostgres(url){
 const {port1,port2}=new MessageChannel();
 const done=new Int32Array(new SharedArrayBuffer(4));
 const worker=new Worker(new URL('./postgres-worker.mjs',import.meta.url),{workerData:{url,port:port2,done},transferList:[port2],execArgv:[]});
 worker.unref();
 let closed=false;
 function query(sql,values=[]){
  if(closed)throw Error('PostgreSQL connection is closed');
  Atomics.store(done,0,0);
  port1.postMessage({sql,values});
  if(Atomics.wait(done,0,0,120000)==='timed-out'){
   close();
   throw Error('PostgreSQL did not respond');
  }
  const result=receiveMessageOnPort(port1)?.message;
  if(!result||result.error)throw Error(result?.error||'PostgreSQL response missing');
  return result;
 }
 function close(){closed=true;port1.close();void worker.terminate();}
 try{query(readFileSync(new URL('./postgres-schema.sql',import.meta.url),'utf8'));}
 catch(error){close();throw error;}
 return {
  exec:sql=>query(postgresSQL(sql)),
  prepare(sourceSQL){
   const sql=postgresSQL(sourceSQL);
   const returnsId=/^INSERT INTO (prompts|batch_jobs)\b/i.test(sql);
   return {
    sourceSQL,
    all:(...values)=>query(sql,values).rows,
    get:(...values)=>query(sql,values).rows[0],
    iterate:(...values)=>query(sql,values).rows.values(),
    run:(...values)=>{
     const {rows,rowCount}=query(returnsId?sql+' RETURNING id':sql,values);
     return {changes:rowCount,lastInsertRowid:rows[0]?.id};
    },
   };
  },
  close,
 };
}
