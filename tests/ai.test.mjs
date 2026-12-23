import test from 'node:test';
import assert from 'node:assert/strict';
import {createAI,validateModelFragments} from '../server/ai.mjs';
import {createStore} from '../server/store.mjs';
import {hybridRank,semanticRank} from '../server/search.mjs';
import {createHandler} from '../server/handler.mjs';
import {Readable} from 'node:stream';
import {resolve} from 'node:path';

const config={ATLAS_AI_ENABLED:'1',ATLAS_AI_BASE_URL:'https://provider.invalid/v1',ATLAS_AI_MODEL:'chat-test',ATLAS_AI_API_KEY:'chat-test-key',ATLAS_EMBED_BASE_URL:'https://embed.invalid/v1',ATLAS_EMBED_API_KEY:'embedding-test-key',ATLAS_EMBED_MODEL:'embed-test'};
const source='左手轻托下巴。微风吹过碎发。';
const modelFragments={fragments:[{text:'左手轻托下巴',category:'pose',name:'托腮',tags:['托腮'],body_parts:['左手','下巴'],attributes:{方向:'左侧'}},{text:'微风吹过碎发',category:'hair',tags:['微风']}]};
const response=data=>({ok:true,json:async()=>data});
test('默认完全离线，规则解析标注关联部位',async()=>{
 const ai=createAI({},()=>{throw Error('Unexpected network call')});
 const r=await ai.parse(source);assert.equal(r.mode,'rule');assert.ok(r.fragments[0].body_parts.includes('左手'));assert.equal(ai.status().embedding,false);
});
test('AI 正常输出经过原文位置校验；模型输出漏词、改写、重叠均被拒绝',async()=>{
 const ai=createAI(config,async(url,opts)=>{assert.equal(url,'https://provider.invalid/v1/chat/completions');assert.equal(JSON.parse(opts.body).messages[1].content,source);return response({choices:[{message:{content:JSON.stringify(modelFragments)}}]});});
 const r=await ai.parse(source);assert.equal(r.mode,'llm');assert.equal(r.fragments[0].name,'托腮');assert.equal(r.fragments[0].parser,'llm');
 for(const f of r.fragments)assert.equal(source.slice(f.start,f.end),f.text);
 assert.throws(()=>validateModelFragments(source,{fragments:modelFragments.fragments.slice(1)}));
 assert.throws(()=>validateModelFragments(source,{fragments:[{...modelFragments.fragments[0],text:'右手轻托下巴'},modelFragments.fragments[1]]}));
 assert.throws(()=>validateModelFragments(source,{fragments:[modelFragments.fragments[0],modelFragments.fragments[0],modelFragments.fragments[1]]}));
});
test('请求失败与模型伪造片段均回退规则，不泄漏服务商错误详情',async()=>{
 for(const f of [async()=>{throw Error('private key should not be exposed')},async()=>response({choices:[{message:{content:'{"fragments":[{"text":"虚构","category":"pose"}]}'}}]})]){
  const ai=createAI(config,f);const r=await ai.parse(source);assert.equal(r.mode,'rule');assert.ok(r.warning);assert.ok(!r.warning.includes('private key'));
 }
});
test('Embedding 批量结果顺序校验、归一化、异常维度拦截',async()=>{
 const ai=createAI(config,async()=>response({data:[{index:1,embedding:[0,2]},{index:0,embedding:[3,4]}]}));
 assert.deepEqual(await ai.embed(['a','b']),[[.6,.8],[0,1]]);
 const bad=createAI(config,async()=>response({data:[{index:0,embedding:[0,1]},{index:0,embedding:[2,0]}]}));
 await assert.rejects(()=>bad.embed(['a','b']));
});
test('向量索引、混合检索、元数据编辑失效、原始文本不可修改',()=>{
 const db=createStore(':memory:');
 try{
  db.add({text:source,fragments:validateModelFragments(source,modelFragments)});const key='test';
  const pending=db.pendingEmbeddings(key);assert.equal(pending.length,2);
  const vectors=pending.map(p=>p.text.includes('左手')?[1,0]:[0,1]);
  assert.equal(db.saveEmbeddings(key,pending,vectors),2);
  assert.equal(db.indexStatus(key).indexed,2);
  const semantic=db.semanticSearch(key,[1,0],{});assert.equal(semantic.length,1);assert.equal(semantic[0].category,'pose');
  const lexical=db.search({q:'托腮'});assert.equal(hybridRank(lexical,semantic)[0].id,semantic[0].id);
  const id=semantic[0].id;assert.throws(()=>db.updateFragment(id,{text:'伪造'}),/不可修改/);
  db.updateFragment(id,{name:'左手托腮',tags:['靠脸'],attributes:{动作:'托腮'}});assert.equal(db.indexStatus(key).indexed,1);
  assert.ok(db.search({q:'靠脸'}).some(f=>f.id===id));
  assert.equal(db.saveEmbeddings(key,pending,vectors),1,'不能保存被编辑后的旧向量');
  assert.equal(db.indexStatus(key).indexed,1);
  assert.equal(db.semanticSearch(key,[0,1],{category:'pose'}).length,0);
  db.delete(1);assert.equal(db.indexStatus(key).indexed,0);
 }finally{db.close();}
});
test('不同维度向量不会参与检索',()=>assert.deepEqual(semanticRank([{id:1,embedding:[1,0,0]}],[1,0]),[]));
test('AI API 完整闭环（模拟服务商）',async()=>{
 const ai=createAI(config,async(url,opts)=>{
  if(url.endsWith('/chat/completions'))return response({choices:[{message:{content:JSON.stringify(modelFragments)}}]});
  const {input}=JSON.parse(opts.body);
  return response({data:input.map((text,index)=>({index,embedding:text.includes('左手')||text.includes('手靠近脸')?[1,0]:[0,1]}))});
 });
 const db=createStore(':memory:');const handler=createHandler(db,resolve('.'),ai);
 async function call(method,url,body){const req=Readable.from(body?[JSON.stringify(body)]:[]);req.method=method;req.url=url;let status,data;await handler(req,{writeHead(s){status=s;},end(d){data=JSON.parse(d);}});return {status,data};}
 try{
  const preview=await call('POST','/api/parse-preview',{text:source});assert.equal(preview.data.mode,'llm');
  await call('POST','/api/prompts',{text:source,fragments:preview.data.fragments});
  assert.equal((await call('GET','/api/ai-status')).data.index.total,2);
  assert.equal((await call('POST','/api/search',{q:'手靠近脸'})).data.mode,'keyword');
  const indexed=await call('POST','/api/index',{});assert.equal(indexed.data.saved,2);
  const search=await call('POST','/api/search',{q:'手靠近脸',category:'pose'});assert.equal(search.data.mode,'hybrid');assert.equal(search.data.items[0].category,'pose');
  const edit=await call('PATCH','/api/fragments/'+search.data.items[0].id,{name:'新名称'});assert.equal(edit.data.ok,true);
  assert.equal((await call('GET','/api/ai-status')).data.index.indexed,1);
 }finally{db.close();}
});
const cloudConfig={ATLAS_AI_ENABLED:'1',ATLAS_AI_BASE_URL:'https://api.deepseek.com',ATLAS_AI_MODEL:'deepseek-flash',ATLAS_AI_API_KEY:'deepseek-test',ATLAS_EMBED_BASE_URL:'https://dashscope.aliyuncs.com/compatible-mode/v1',ATLAS_EMBED_MODEL:'qwen3.7-text-embedding-flash',ATLAS_EMBED_API_KEY:'bailian-test',ATLAS_EMBED_BATCH_SIZE:'32'};
test('DeepSeek JSON 模式和非思考请求、百炼独立密钥和批量上限',async()=>{
 const ai=createAI(cloudConfig,async(url,opts)=>{
  const body=JSON.parse(opts.body);assert.equal(opts.redirect,'error');
  if(url.includes('api.deepseek.com')){
   assert.equal(opts.headers.Authorization,'Bearer deepseek-test');assert.deepEqual(body.thinking,{type:'disabled'});assert.deepEqual(body.response_format,{type:'json_object'});
   return response({choices:[{message:{content:JSON.stringify(modelFragments)}}]});
  }
  assert.equal(url,'https://dashscope.aliyuncs.com/compatible-mode/v1/embeddings');
  assert.equal(opts.headers.Authorization,'Bearer bailian-test');assert.equal(body.encoding_format,'float');
  assert.ok(body.input.length<=20);return response({data:body.input.map((_,index)=>({index,embedding:[1,0]}))});
 });
 assert.equal(ai.status().batchSize,20);assert.equal((await ai.parse(source)).mode,'llm');
 assert.equal((await ai.embed(Array(20).fill(source))).length,20);
 await assert.rejects(()=>ai.embed(Array(21).fill(source)),/batch/);
 assert.equal(createAI({...cloudConfig,ATLAS_EMBED_MODEL:'text-embedding-v4'}).status().batchSize,10);
});
test('配置缺失时不调用 API，不跨服务继承密钥',async()=>{
 const ai=createAI({...cloudConfig,ATLAS_AI_API_KEY:'',ATLAS_EMBED_API_KEY:''},()=>{throw Error('Unexpected network call');});
 assert.equal(ai.status().parser,false);assert.equal(ai.status().embedding,false);assert.ok((await ai.parse(source)).warning);
 const separate=createAI({...cloudConfig,ATLAS_EMBED_API_KEY:''});assert.equal(separate.status().parser,true);assert.equal(separate.status().embedding,false);
 await assert.rejects(()=>separate.embed(['text']),/未配置/);
 assert.equal(createAI({...cloudConfig,ATLAS_EMBED_BASE_URL:''}).status().embedding,false);
});
test('连接测试只使用固定示例，不读写知识库，不暴露密钥',async()=>{
 const ai=createAI(cloudConfig,async(url,opts)=>{
  const body=JSON.parse(opts.body);
  if(url.endsWith('/chat/completions')){assert.equal(body.messages[1].content,'柔和的侧光。');return response({choices:[{message:{content:JSON.stringify({fragments:[{text:'柔和的侧光',category:'lighting'}]})}}]});}
  assert.deepEqual(body.input,['自然光人像摄影']);return response({data:[{index:0,embedding:[1,0]}]});
 });
 const db=createStore(':memory:'),handler=createHandler(db,resolve('.'),ai);
 try{
  db.add({text:'私有提示词'});
  const req=Readable.from(['{}']);Object.assign(req,{method:'POST',url:'/api/test-connection',headers:{host:'localhost:8765','content-type':'application/json'}});
  let status,data;await handler(req,{writeHead(s){status=s;},end(d){data=JSON.parse(d);}});
  assert.equal(status,200);assert.equal(data.parser.ok,true);assert.equal(data.embedding.ok,true);assert.equal(db.stats().prompts,1);assert.ok(!JSON.stringify(data).includes('test-key'));
 }finally{db.close();}
});
