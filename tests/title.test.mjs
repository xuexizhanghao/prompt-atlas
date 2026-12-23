import test from 'node:test';
import assert from 'node:assert/strict';
import {createAI,parseLocal} from '../server/ai.mjs';
import {createStore} from '../server/store.mjs';
import {suggestTitle,normalizeAutoTitle} from '../server/title.mjs';
import {createHandler} from '../server/handler.mjs';
import {Readable} from 'node:stream';
import {resolve} from 'node:path';

const source='左手轻托下巴。条状日光斜向落在眉眼上。靠近窗边。';
const fragments=[{text:'左手轻托下巴',category:'pose',tags:['托腮']},{text:'条状日光斜向落在眉眼上',category:'lighting',tags:['日光']},{text:'靠近窗边',category:'scene',tags:['窗边']}];
const config={ATLAS_AI_ENABLED:'1',ATLAS_AI_BASE_URL:'https://provider.invalid/v1',ATLAS_AI_API_KEY:'test',ATLAS_AI_MODEL:'test'};
test('本地规则标题提取画面要素，避免直接截取长原文',()=>{
 const title=suggestTitle(source,parseLocal(source));
 assert.equal(title,'左手托腮 · 条状光影 · 窗边');
 assert.ok(!title.includes('。'));
});
test('解析请求一次生成标题，不增加额外模型调用',async()=>{
 let calls=0;
 const ai=createAI(config,async()=>{calls++;return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({title:'窗边条状光影托腮写真',fragments})}}]})};});
 const r=await ai.parse(source);
 assert.equal(r.mode,'llm');assert.equal(r.title,'窗边条状光影托腮写真');assert.equal(calls,1);
});
test('标题缺失或异常时不影响有效片段，自动使用本地标题',async()=>{
 const ai=createAI(config,async()=>({ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({title:'标题\n额外内容',fragments})}}]})}));
 const r=await ai.parse(source);assert.equal(r.mode,'llm');assert.equal(r.title,'左手托腮 · 条状光影 · 窗边');
 assert.equal(normalizeAutoTitle('字'.repeat(41)),'');
 const offline=await createAI({}).parse(source);assert.equal(offline.title,r.title);
});
test('手动标题优先，留空使用模型标题，重复记录保留原有标题',()=>{
 const db=createStore(':memory:');
 try{
  const result=db.add({text:source,title:'  ',generated_title:'室内窗边托腮'});
  assert.equal(result.title,'室内窗边托腮');assert.equal(db.prompts()[0].title,result.title);
  assert.equal(db.add({text:source,title:'改名'}).duplicate,true);assert.equal(db.prompts()[0].title,result.title);
  const manual=db.add({text:'微风吹过碎发。',title:'我的标题',generated_title:'自动标题'});
  assert.equal(manual.title,'我的标题');
  const fallback=db.add({text:'人物极近特写。',generated_title:'x\ny'});assert.ok(fallback.title.includes('极近特写'));
 }finally{db.close();}
});
test('无需预览的 API 录入也在单次解析请求生成并保存标题',async()=>{
 let calls=0;const ai=createAI(config,async()=>{calls++;return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({title:'窗边托腮',fragments})}}]})};});
 const db=createStore(':memory:');const handler=createHandler(db,resolve('.'),ai);
 try{
  const req=Readable.from([JSON.stringify({text:source})]);Object.assign(req,{method:'POST',url:'/api/prompts',headers:{host:'localhost:8765','content-type':'application/json'}});
  let status,data;await handler(req,{writeHead(s){status=s;},end(d){data=JSON.parse(d);}});
  assert.equal(status,201);assert.equal(data.title,'窗边托腮');assert.equal(db.prompts()[0].title,'窗边托腮');assert.equal(calls,1);
 }finally{db.close();}
});
