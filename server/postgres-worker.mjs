import {workerData} from 'node:worker_threads';
import pg from 'pg';

const {url,port,done}=workerData;
pg.types.setTypeParser(20,value=>Number(value));
const client=new pg.Client({connectionString:url,connectionTimeoutMillis:10000,statement_timeout:90000,application_name:'prompt-atlas'});
client.on('error',()=>{});
const connected=client.connect();
connected.catch(()=>{});
port.on('message',async ({sql,values})=>{
 let reply;
 try{
  await connected;
  const result=await client.query(sql,values);
  reply={rows:result.rows||[],rowCount:result.rowCount||0};
 }catch(error){reply={error:error.message};}
 port.postMessage(reply);
 Atomics.store(done,0,1);
 Atomics.notify(done,0);
});
