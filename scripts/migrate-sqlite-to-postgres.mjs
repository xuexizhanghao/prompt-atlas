import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import pg from 'pg';

const {ATLAS_POSTGRES_URL,ATLAS_DB='/app/data/atlas.sqlite'}=process.env;
if(!ATLAS_POSTGRES_URL)throw Error('ATLAS_POSTGRES_URL is required');
const sqlite=new DatabaseSync(ATLAS_DB,{readOnly:true});
const postgres=new pg.Client({connectionString:ATLAS_POSTGRES_URL,connectionTimeoutMillis:10000,application_name:'atlas-sqlite-migration'});
const tables=[
 ['prompts',['id','title','original_text','source','image','image_mime','hash','created_at','generation','workflow','duplicate_of','image_hash'],5],
 ['fragments',['id','prompt_id','text','start','end','category','tags','favorite','metadata'],300],
 ['batch_jobs',['id','created_at'],300],
 ['batch_items',['id','job_id','input','status','attempts','message','prompt_id'],5],
 ['fragment_embeddings',['fragment_id','index_key','vector'],100],
];
const identifier=name=>'"'+name+'"';

async function copy(table,columns,batchSize){
 const input=columns.filter(name=>name!=='image_mime');
 const rows=sqlite.prepare('SELECT '+input.map(identifier).join(',')+' FROM '+identifier(table)+(table==='prompts'?' ORDER BY id':'')).iterate();
 let values=[],count=0,images=0,bytes=0;
 const checksum=createHash('sha256');
 async function flush(){
  if(!values.length)return;
  const tupleCount=values.length/columns.length;
  const placeholders=Array.from({length:tupleCount},(_,row)=>'('+columns.map((_,col)=>'$'+(row*columns.length+col+1)).join(',')+')');
  await postgres.query('INSERT INTO '+identifier(table)+' ('+columns.map(identifier).join(',')+') VALUES '+placeholders.join(','),values);
  values=[];
 }
 for(const row of rows){
  if(table==='prompts'){
   const data=row.image;
   if(data===null)row.image_mime=null;
   else{
    const match=/^data:(image\/(?:png|jpeg|webp|gif));base64,/.exec(data);
    if(!match)throw Error('Unsupported image on prompt '+row.id);
    row.image=Buffer.from(data.slice(match[0].length),'base64');
    row.image_mime=match[1];
    images++;
    bytes+=row.image.length;
    checksum.update(row.id+':'+createHash('sha256').update(row.image).digest('hex')+'\n');
   }
  }
  for(const column of columns)values.push(row[column]);
  count++;
  if(count%batchSize===0)await flush();
  if(table==='prompts'&&count%100===0)console.log('Copied '+count+' prompts');
 }
 await flush();
 const result=await postgres.query('SELECT count(*)::integer AS count FROM '+identifier(table));
 assert.equal(result.rows[0].count,count,table+' row count');
 if(table==='prompts'){
  const copied=await postgres.query("SELECT id,octet_length(image) AS bytes,encode(sha256(image),'hex') AS hash FROM prompts WHERE image IS NOT NULL ORDER BY id");
  const migratedChecksum=createHash('sha256');
  for(const row of copied.rows)migratedChecksum.update(row.id+':'+row.hash+'\n');
  assert.equal(copied.rows.length,images,'image count');
  assert.equal(copied.rows.reduce((total,row)=>total+row.bytes,0),bytes,'image byte count');
  assert.equal(migratedChecksum.digest('hex'),checksum.digest('hex'),'image checksums');
 }
 if(columns.includes('id'))await postgres.query(
  'SELECT setval(pg_get_serial_sequence($1,$2),COALESCE(MAX(id),1),MAX(id) IS NOT NULL) FROM '+identifier(table),[table,'id']);
 console.log(JSON.stringify({table,count,...(table==='prompts'?{images,bytes}:{})}));
}

try{
 sqlite.exec('BEGIN');
 await postgres.connect();
 await postgres.query(await readFile(new URL('../server/postgres-schema.sql',import.meta.url),'utf8'));
 await postgres.query('BEGIN');
 try{
  await postgres.query('LOCK TABLE '+tables.map(([table])=>identifier(table)).join(',')+' IN ACCESS EXCLUSIVE MODE');
  for(const [table] of tables){
   const {rows}=await postgres.query('SELECT EXISTS(SELECT 1 FROM '+identifier(table)+') AS populated');
   if(rows[0].populated)throw Error('PostgreSQL target is not empty: '+table);
  }
  for(const definition of tables)await copy(...definition);
  await postgres.query('COMMIT');
 }catch(error){await postgres.query('ROLLBACK');throw error;}
}finally{
 sqlite.close();
 await postgres.end();
}
