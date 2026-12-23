import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore} from '../server/store.mjs';
import {parsePrompt} from '../server/parser.mjs';
test('原始文本片段保留位置及动作依赖',()=>{
 const text='左手手肘自然支撑在桌面上，掌根轻托下巴。微风吹动细碎发丝。';
 const p=parsePrompt(text);
 assert.equal(p[0].category,'pose');
 assert.match(p[0].text,/轻托下巴/);
 for(const f of p)assert.equal(text.slice(f.start,f.end),f.text);
});
test('入库、原文去重、检索、收藏、删除级联',()=>{
 const db=createStore(':memory:');
 try{const input={title:'样例',text:'柔和的日光斜向落在面部。平静而略显疏离的目光。'};
 const r=db.add(input);assert.equal(r.count,2);
 assert.equal(db.add(input).duplicate,true);
 assert.equal(db.prompts()[0].original_text,input.text);
 assert.ok(db.search({q:'距离感'}).some(f=>f.text.includes('疏离')));
 const f=db.search({category:'lighting'})[0]; assert.ok(f);
 assert.equal(db.favorite(f.id,true),true);assert.equal(db.search({favorite:true}).length,1);
 assert.equal(db.delete(r.id),true);assert.equal(db.stats().fragments,0);
 }finally{db.close();}
});
test('拒绝模型或客户端伪造的原文片段',()=>{
 const db=createStore(':memory:');try{
 assert.throws(()=>db.add({text:'自然光',fragments:[{text:'伪造',start:0,end:2,category:'lighting',tags:[]}]}),/片段必须/);
 assert.equal(db.stats().prompts,0);
 }finally{db.close();}
});
test('数据文件跨连接持久化',async()=>{
 const {mkdtemp,rm}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
 const dir=await mkdtemp(join(tmpdir(),'atlas-'));const path=join(dir,'test.sqlite');try{let db=createStore(path);db.add({text:'写实摄影。微风吹动发丝。'});db.close();db=createStore(path);assert.equal(db.stats().prompts,1);assert.equal(db.stats().fragments,2);db.close();}finally{await rm(dir,{recursive:true,force:true});}
});
test('保留原文首尾空白与换行',()=>{
 const db=createStore(':memory:');try{const text='  写实摄影。\n微风吹动发丝。\n';db.add({text});assert.equal(db.prompts()[0].original_text,text);for(const f of db.search())assert.equal(text.slice(f.start,f.end),f.text);}finally{db.close();}
});
test('JSON 备份合并恢复元数据、收藏及图片，重复原文跳过',()=>{
 const a=createStore(':memory:'),b=createStore(':memory:');
 try{
  a.add({title:'照片',text:'左手轻托下巴。',image:'data:image/png;base64,aGVsbG8='});
  const f=a.search()[0];a.updateFragment(f.id,{name:'左手托腮',tags:['托腮'],body_parts:['左手','下巴'],attributes:{方向:'左侧'}});
  a.favorite(f.id,true);
  const backup={version:1,prompts:a.prompts(),fragments:a.search()};
  assert.deepEqual(b.importBackup(backup),{imported:1,duplicates:0,fragments:1});
  const restored=b.search()[0];assert.equal(restored.name,'左手托腮');assert.equal(restored.favorite,true);assert.equal(restored.attributes.方向,'左侧');assert.equal(b.image(restored.prompt_id),'data:image/png;base64,aGVsbG8=');
  assert.deepEqual(b.importBackup(backup),{imported:0,duplicates:1,fragments:0});
 }finally{a.close();b.close();}
});
test('损坏备份必须整批回滚',()=>{
 const db=createStore(':memory:');
 try{
  const backup={version:1,prompts:[{id:1,original_text:'自然光'},{id:2,original_text:'短发'}],fragments:[{prompt_id:1,text:'自然光',start:0,end:3,category:'lighting',tags:[]},{prompt_id:2,text:'伪造',start:0,end:2,category:'hair',tags:[]}]};
  assert.throws(()=>db.importBackup(backup),/片段必须/);assert.equal(db.stats().prompts,0);
 }finally{db.close();}
});
test('v0.1 数据库原地增量迁移，原文和收藏保留',async()=>{
 const {mkdtemp,rm}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path'),{DatabaseSync}=await import('node:sqlite');
 const dir=await mkdtemp(join(tmpdir(),'atlas-legacy-'));const path=join(dir,'old.sqlite');
 try{
  const old=new DatabaseSync(path);
  old.exec(`CREATE TABLE prompts(id INTEGER PRIMARY KEY,title TEXT NOT NULL,original_text TEXT NOT NULL,source TEXT NOT NULL DEFAULT '',image TEXT,hash TEXT UNIQUE NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE fragments(id INTEGER PRIMARY KEY,prompt_id INTEGER NOT NULL REFERENCES prompts(id) ON DELETE CASCADE,text TEXT NOT NULL,start INTEGER NOT NULL,end INTEGER NOT NULL,category TEXT NOT NULL,tags TEXT NOT NULL,favorite INTEGER NOT NULL DEFAULT 0);`);
  old.prepare('INSERT INTO prompts(id,title,original_text,hash) VALUES(?,?,?,?)').run(10,'旧数据','自然光','old-hash');
  old.prepare('INSERT INTO fragments(id,prompt_id,text,start,end,category,tags,favorite) VALUES(?,?,?,?,?,?,?,?)').run(20,10,'自然光',0,3,'lighting','["自然光"]',1);old.close();
  const db=createStore(path);try{assert.equal(db.prompts()[0].id,10);assert.equal(db.search({favorite:true})[0].id,20);assert.equal(db.search()[0].parser,'rule');assert.equal(db.indexStatus('test').total,1);db.updateFragment(20,{name:'自然光'});assert.equal(db.search()[0].name,'自然光');}finally{db.close();}
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('英文提示词分类与中英文跨语言同义词召回',()=>{
 const db=createStore(':memory:');try{
  db.add({title:'Portrait',text:'Windblown hair. Soft side lighting. Hand on chin.'});
  assert.equal(db.search({category:'hair'}).length,1);
  assert.equal(db.search({category:'lighting'}).length,1);
  assert.equal(db.search({category:'pose'}).length,1);
  assert.ok(db.search({q:'头发凌乱'})[0].text.includes('Windblown hair'));
  assert.ok(db.search({q:'左手托腮'})[0].text.includes('Hand on chin'));
 }finally{db.close();}
});
test('明确左手或右手搜索排除相反方向，向量召回同样遵守过滤',()=>{
 const db=createStore(':memory:');try{
  db.add({text:'右手轻托下巴。左手轻托下巴。'});
  const results=db.search({q:'左手托腮'});assert.equal(results.length,1);assert.ok(results[0].text.includes('左手'));
  const pending=db.pendingEmbeddings('key');db.saveEmbeddings('key',pending,pending.map(()=>[1,0]));
  assert.equal(db.semanticSearch('key',[1,0],{},'左手托腮').length,1);
 }finally{db.close();}
});
