import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createServer} from 'node:http';
import {mkdtemp,readdir,rm} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createStore} from '../server/store.mjs';
import {normalizeTags} from '../src/tag-words.js';

const script=fileURLToPath(new URL('../scripts/organize.mjs',import.meta.url));
const run=(env,...args)=>new Promise(done=>execFile(process.execPath,[script,...args],{env:{...process.env,ATLAS_POSTGRES_URL:'',ATLAS_AI_ENABLED:'0',...env}},(e,stdout,stderr)=>done({code:e?.code||0,out:stdout+stderr})));
async function sandbox(work){const dir=await mkdtemp(join(tmpdir(),'atlas-org-'));try{await work(dir,join(dir,'a.sqlite'));}finally{await rm(dir,{recursive:true,force:true});}}
// 模拟旧版本写入的标签与分类
function makeOld(file){
 const db=createStore(file);
 const id=db.add({text:'a young woman smiling, blorptastic zindle, no plastic skin'}).id;
 const manual=db.search().find(f=>/smiling/.test(f.text));db.close();
 const raw=new DatabaseSync(file);
 raw.prepare("UPDATE fragments SET tags=?,taxonomy_keys=? WHERE text LIKE '%woman%'").run(JSON.stringify(['woman','person','我的标签']),'\n主体与关系 / 主体类型\n');
 raw.prepare("UPDATE fragments SET metadata=json_set(metadata,'$.polarity','positive') WHERE text LIKE 'no %'").run();raw.close();
 return {id,manual:manual.id};
}
test('标签合并同义词、去掉泛词、保留自定义标签',()=>assert.deepEqual(normalizeTags(['woman','少女','person','long hair','我的标签']),['女性','长发','我的标签']));
test('整理只执行一次：检查、预览不写入、备份、整理、标记完成',()=>sandbox(async(dir,file)=>{
 const env={ATLAS_DB:file};makeOld(file);
 const tags=()=>{const db=createStore(file);try{return db.search().find(f=>/woman/.test(f.text)).tags;}finally{db.close();}};
 assert.equal((await run(env,'--check')).code,10);
 const preview=await run(env);assert.equal(preview.code,0);assert.match(preview.out,/未写入/);assert.deepEqual(tags(),['woman','person','我的标签']);
 const done=await run(env,'--apply');assert.equal(done.code,0,done.out);assert.match(done.out,/整理完成/);
 assert.deepEqual(tags(),['女性','我的标签']);assert.equal((await readdir(join(dir,'backups'))).length,1);
 const db=createStore(file);assert.equal(db.search({polarity:'negative'}).length,1);assert.equal(db.reclassify().tags_changed,0);db.close();
 assert.equal((await run(env,'--check')).code,0);
 assert.equal((await run(env,'--wrong')).code,2);assert.equal((await run({...env,ATLAS_DB:join(dir,'new.sqlite')},'--check')).code,0);
}));
test('AI 只处理规则认不出的片段：先预览、校验分类、不重复请求，失败不改动',()=>sandbox(async(dir,file)=>{
 makeOld(file);let requests=[],reply;
 const server=createServer(async(req,res)=>{let body='';for await(const c of req)body+=c;const sent=JSON.parse(JSON.parse(body).messages[1].content);requests.push(sent);res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(reply(sent))}}]}));});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{
  const env={ATLAS_DB:file,ATLAS_AI_ENABLED:'1',ATLAS_AI_BASE_URL:'http://127.0.0.1:'+server.address().port,ATLAS_AI_API_KEY:'test',ATLAS_AI_MODEL:'m',NODE_USE_ENV_PROXY:'0'};
  assert.equal((await run({ATLAS_DB:file},'--ai')).code,3);
  const loose=()=>{const db=createStore(file);try{return db.looseFragments().map(f=>f.text);}finally{db.close();}};
  assert.deepEqual(loose(),['blorptastic zindle']);
  assert.equal((await run(env,'--ai')).code,0);assert.equal(requests.length,0);
  reply=()=>({items:[]});assert.equal((await run(env,'--ai','--apply')).code,1);assert.equal(loose().length,1);
  reply=sent=>({items:sent.map(x=>({i:x.i,category:'scene',paths:['场景与环境 / 天气','不存在 / 分类']}))});
  const ok=await run(env,'--ai','--apply');assert.equal(ok.code,0,ok.out);assert.equal(loose().length,0);
  const db=createStore(file),f=db.search().find(f=>/blorp/.test(f.text));db.close();
  assert.deepEqual([f.taxonomy_paths,f.taxonomy_origin,f.category],[['场景与环境 / 天气'],'llm','scene']);
  const before=requests.length;await run(env,'--ai','--apply');assert.equal(requests.length,before);
 }finally{server.close();}
}));
