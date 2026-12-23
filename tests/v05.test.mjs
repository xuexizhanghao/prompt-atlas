import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore} from '../server/store.mjs';
import {createHandler} from '../server/handler.mjs';
import {composeFromLibrary,promptSimilarity} from '../server/recommend.mjs';
import {directionConflict,detectConcepts,fragmentEvidence} from '../server/concepts.mjs';
import {hybridRank} from '../server/search.mjs';
import {Readable} from 'node:stream';

test('跨语言概念、动作与英文左右方向均可识别',()=>{
 assert.ok(detectConcepts('left hand on chin').some(c=>c.id==='hand_chin'));
 assert.ok(!detectConcepts('neighborhood').some(c=>c.id==='hair'));
 assert.equal(directionConflict('左手托腮',{text:'right hand on chin'}),true);
 assert.equal(directionConflict('left hand on chin',{text:'右手轻托下巴'}),true);
 assert.equal(directionConflict('左手托腮',{text:'right leg raised'}),false);
 assert.equal(directionConflict('左腿',{text:'right leg raised'}),true);
 assert.equal(directionConflict('左手托腮',{text:'双手托腮'}),false);
 assert.ok(fragmentEvidence('左手托腮',{text:'left hand on chin',category:'pose'}).score>fragmentEvidence('左手托腮',{text:'hand on chin',category:'pose'}).score);
});
test('跨语言过滤身体部位、正负向及方向，避免标题污染其他片段',()=>{
 const db=createStore(':memory:');
 try{
  db.add({title:'左手托腮',text:'Left hand on chin. Right hand on chin. Soft side lighting. no distorted hands.'});
  const q=db.search({q:'左手托腮',part:'hand',polarity:'positive'});
  assert.ok(q.length);assert.equal(q[0].text,'Left hand on chin');assert.ok(!q.some(f=>f.text.includes('Right hand')));
  assert.equal(db.search({part:'hand',polarity:'negative'}).length,1);
  assert.ok(!db.search({q:'左手托腮'}).some(f=>f.category==='lighting'));
  assert.equal(db.search({q:'柔和侧光'})[0].text,'Soft side lighting');
  const rows=db.pendingEmbeddings('test');db.saveEmbeddings('test',rows,rows.map(()=>[1,0]));
  const sem=db.semanticSearch('test',[1,0],{part:'hand',polarity:'positive'},'左手托腮');
  assert.equal(sem.length,1);assert.equal(sem[0].text,'Left hand on chin');
 }finally{db.close();}
});
test('本地重排序优先匹配具体方向与概念，保留向量分数',()=>{
 const left={id:1,text:'left hand on chin',category:'pose'};
 const unknown={id:2,text:'hand on chin',category:'pose'};
 const r=hybridRank([unknown,left],[{...unknown,similarity:.95},{...left,similarity:.9}],100,'左手托腮');
 assert.equal(r[0].id,1);assert.equal(r[0].similarity,.9);assert.ok(r[0].matched_concepts.includes('托腮'));
});
test('相似原文建议不自动删除或覆盖，归组可解除且备份可恢复',()=>{
 const a=createStore(':memory:'),b=createStore(':memory:');
 try{
  const one=a.add({title:'一个',text:'portrait with natural light and soft shadows',image:'data:image/png;base64,AAAA'});
  const two=a.add({title:'两个',text:'portrait with natural light and soft shadow',image:'data:image/png;base64,BBBB'});
  assert.equal(a.similar(a.promptText(one.id),{id:one.id})[0].id,two.id);
  assert.equal(a.prompts().length,2);a.relate(two.id,one.id);
  assert.equal(a.prompts().find(p=>p.id===two.id).duplicate_of,one.id);
  assert.equal(a.prompts().find(p=>p.id===one.id).variant_count,1);
  assert.throws(()=>a.relate(one.id,two.id));assert.throws(()=>a.relate(two.id,two.id));
  b.importBackup({version:1,prompts:a.prompts({includeWorkflow:true}),fragments:a.search()});
  const bp=b.prompts().find(p=>p.title==='两个');assert.equal(b.prompts().find(p=>p.id===bp.duplicate_of).title,'一个');
  a.relate(two.id,null);assert.equal(a.prompts().find(p=>p.id===two.id).duplicate_of,null);
  a.relate(two.id,one.id);a.delete(one.id);assert.equal(a.prompts()[0].duplicate_of,null);assert.equal(a.image(two.id),'data:image/png;base64,BBBB');
 }finally{a.close();b.close();}
});
test('完整索引记录的语义相似度使用归一化中心向量，无额外请求',()=>{
 const db=createStore(':memory:');
 try{
  const a=db.add({text:'自然侧光。胶片颗粒。'}),b=db.add({text:'soft side lighting. film grain.'}),c=db.add({text:'森林场景。站姿。'});
  const rows=db.pendingEmbeddings('key');const vectors=rows.slice(0,4).map(()=>[1,0]);db.saveEmbeddings('key',rows.slice(0,4),vectors);
  const centroids=db.centroids('key');assert.equal(centroids.size,2);assert.ok(!centroids.has(c.id));
  const results=db.similar(db.promptText(a.id),{id:a.id,vector:centroids.get(a.id),centroids});
  assert.equal(results[0].id,b.id);assert.equal(results[0].semantic,1);
 }finally{db.close();}
});
test('推荐组合只使用真实正向片段、不补写未知意图',()=>{
 const db=createStore(':memory:');
 try{
  db.add({text:'Right hand on chin. Left hand on chin. Soft side lighting. no distorted hands.'});
  const result=composeFromLibrary('左手托腮，柔和侧光，森林',(q,category)=>db.search({q,category,polarity:'positive'}),{model:'sdxl'});
  assert.equal(result.items.length,2);assert.ok(result.items.some(f=>f.text==='Left hand on chin'));assert.ok(!result.items.some(f=>f.text.includes('Right hand')));
  assert.ok(result.missing.includes('森林'));assert.equal(result.text,result.items.map(f=>f.text).join(', '));
  assert.ok(result.items.every(f=>db.promptText(f.prompt_id).includes(f.text)));
 }finally{db.close();}
});
test('V0.5 HTTP 相似检测、非破坏性归组及推荐 API',async()=>{
 const db=createStore(':memory:');const a=db.add({text:'自然侧光'}),b=db.add({text:'自然侧光，柔和光线'});let embeds=0;
 const ai={status:()=>({embedding:false,indexKey:null}),embed:async()=>{embeds++;throw Error('unexpected');}};
 const handler=createHandler(db,process.cwd(),ai);
 async function call(method,url,body){
  const req=Readable.from(body?[JSON.stringify(body)]:[]);Object.assign(req,{method,url});
  let status,data;await handler(req,{writeHead(s){status=s;},end(v){data=JSON.parse(v);}});return {status,data};
 }
 try{
  const parts=await call('GET','/api/body-parts');assert.ok(parts.data.some(p=>p.id==='hand'));
  const result=await call('POST','/api/similar',{id:a.id,semantic:true});assert.equal(result.status,200);assert.ok(result.data.warning);assert.equal(embeds,0);
  assert.equal((await call('PATCH','/api/prompts/'+b.id+'/related',{canonical_id:a.id})).status,200);
  const recommendation=await call('POST','/api/recommend',{q:'侧光',model:'flux'});assert.equal(recommendation.status,200);assert.ok(recommendation.data.items.length);
  assert.equal((await call('POST','/api/recommend',{q:''})).status,400);
 }finally{db.close();}
});
