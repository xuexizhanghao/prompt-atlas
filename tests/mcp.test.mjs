import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createStore} from '../server/store.mjs';
import {createHandler} from '../server/handler.mjs';

function setup(options={}){
 const db=createStore(':memory:');
 let embeds=0;
 const ai={status:()=>({embedding:true,indexKey:'test',batchSize:20}),embed:async texts=>{embeds++;if(options.failEmbedding)throw Error('provider failure');return texts.map(()=>[1,0]);}};
 const handler=createHandler(db,process.cwd(),ai,null,null,undefined,{enabled:options.enabled??true,token:options.token??''});
 let next=1;
 async function request(message,{method='POST',path='/mcp',headers={},raw}={}){
  const req=Readable.from(raw!==undefined?[raw]:message===undefined?[]:[JSON.stringify(message)]);
  Object.assign(req,{method,url:path,headers:{host:'localhost:8765','content-type':'application/json',accept:'application/json, text/event-stream',...headers}});
  let status,responseHeaders,body;
  await handler(req,{writeHead(s,h){status=s;responseHeaders=h;},end(b){body=b?JSON.parse(b):null;}});
  return {status,headers:responseHeaders,body};
 }
 const rpc=(method,params={},options={})=>request({jsonrpc:'2.0',id:next++,method,params},options);
 const call=(name,args={},options={})=>rpc('tools/call',{name,arguments:args},options);
 return {db,ai,request,rpc,call,embeds:()=>embeds};
}
const data=r=>JSON.parse(r.body.result.content[0].text);

test('MCP 旧版握手、工具发现、通知、ping 与只读声明',async()=>{
 const {db,rpc,request}=setup();
 try{
  const init=await rpc('initialize',{protocolVersion:'2025-11-25',clientInfo:{name:'codex',version:'test'},capabilities:{}});
  assert.equal(init.status,200);assert.equal(init.body.result.protocolVersion,'2025-11-25');assert.equal(init.body.result.serverInfo.name,'prompt-atlas');
  const notification=await request({jsonrpc:'2.0',method:'notifications/initialized'});
  assert.equal(notification.status,202);assert.equal(notification.body,null);
  assert.deepEqual((await rpc('ping')).body.result,{});
  const tools=(await rpc('tools/list',{}, {headers:{'mcp-protocol-version':'2025-11-25'}})).body.result.tools;
  assert.equal(tools.length,8);assert.ok(tools.every(t=>t.annotations.readOnlyHint&&t.inputSchema.type==='object'));
  assert.ok(!tools.some(t=>/delete|update|save|write/.test(t.name)));
  assert.equal((await request(undefined,{method:'GET'})).status,405);
 }finally{db.close();}
});

test('MCP 2026 stateless discover、现代协议工具调用与请求头一致性',async()=>{
 const {db,rpc}=setup();
 const meta={'io.modelcontextprotocol/protocolVersion':'2026-07-28','io.modelcontextprotocol/clientCapabilities':{}};
 const headers={'mcp-protocol-version':'2026-07-28','mcp-method':'server/discover'};
 try{
  const discovered=await rpc('server/discover',{_meta:meta},{headers});
  assert.equal(discovered.body.result.resultType,'complete');assert.ok(discovered.body.result.supportedVersions.includes('2026-07-28'));assert.equal(discovered.body.result.cacheScope,'private');
  const list=await rpc('tools/list',{_meta:meta},{headers:{...headers,'mcp-method':'tools/list'}});
  assert.equal(list.body.result.tools.length,8);assert.equal(list.body.result.ttlMs,0);
  const call=await rpc('tools/call',{name:'library_overview',arguments:{},_meta:meta},{headers:{...headers,'mcp-method':'tools/call','mcp-name':'library_overview'}});
  assert.equal(call.body.result.resultType,'complete');assert.equal(data(call).read_only,true);
  const bad=await rpc('tools/call',{name:'library_overview',arguments:{},_meta:meta},{headers:{...headers,'mcp-method':'tools/call','mcp-name':'unrelated'}});
  assert.equal(bad.status,400);assert.equal(bad.body.error.code,-32020);
  const wrong=await rpc('tools/list',{_meta:{...meta,'io.modelcontextprotocol/protocolVersion':'2099-01-01'}},{headers:{...headers,'mcp-protocol-version':'2099-01-01','mcp-method':'tools/list'}});
  assert.equal(wrong.body.error.code,-32022);
 }finally{db.close();}
});

test('MCP 读取知识库原文、分页、片段及参考图，不泄漏图片 blob 或配置',async()=>{
 const {db,call,embeds}=setup();
 try{
  const first=db.add({title:'测试图',text:'Left hand on chin. Soft side lighting. no distorted hands.',image:'data:image/png;base64,iVBORw0KGgo=',generation:{negative:'blurry',parameters:{seed:42}}});
  db.add({title:'其他',text:'森林'},);
  const list=data(await call('list_prompts',{query:'测试',limit:1}));
  assert.equal(list.total,1);assert.equal(list.items[0].id,first.id);assert.equal(list.items[0].image,undefined);
  const full=data(await call('get_prompt',{prompt_id:first.id,fragment_limit:1}));
  assert.equal(full.original_text,'Left hand on chin. Soft side lighting. no distorted hands.');
  assert.equal(full.generation.negative,'blurry');assert.equal(full.image_url,'http://localhost:8765/api/images/'+first.id);
  assert.equal(full.fragment_count,3);assert.equal(full.next_fragment_offset,1);
  assert.equal(data(await call('get_fragment',{fragment_id:full.fragments[0].fragment_id})).text,'Left hand on chin');
  const image=await call('get_reference_image',{prompt_id:first.id});assert.equal(image.body.result.content[1].type,'image');assert.equal(image.body.result.content[1].mimeType,'image/png');
  assert.equal(embeds(),0);
  const overview=data(await call('library_overview'));assert.equal(overview.stats.prompts,2);assert.equal(overview.apiKey,undefined);
 }finally{db.close();}
});

test('MCP 推荐、双语方向检索、精确正负向组合与云 API 控制',async()=>{
 const {db,call,embeds}=setup();
 try{
  db.add({text:'Left hand on chin. Right hand on chin. Soft side lighting. no distorted hands.'});
  const local=data(await call('search_fragments',{query:'左手托腮',body_part:'hand',polarity:'positive'}));
  assert.equal(local.mode,'keyword');assert.equal(local.items[0].text,'Left hand on chin');assert.ok(!local.items.some(f=>f.text.includes('Right hand')));
  assert.equal(embeds(),0);
  const rows=db.pendingEmbeddings('test');db.saveEmbeddings('test',rows,rows.map(()=>[1,0]));
  const hybrid=data(await call('search_fragments',{query:'左手托腮',mode:'hybrid',body_part:'hand',polarity:'positive'}));
  assert.equal(hybrid.mode,'hybrid');assert.equal(embeds(),1);assert.equal(hybrid.items.length,1);
  const desired=data(await call('recommend_prompt',{intent:'左手托腮，柔和侧光，森林',model:'sdxl'}));
  assert.ok(desired.positive_prompt.includes('Left hand on chin'));assert.ok(desired.positive_prompt.includes('Soft side lighting'));assert.ok(desired.missing_intents.includes('森林'));
  assert.equal(embeds(),1);
  const negative=db.search({polarity:'negative'})[0];
  const final=data(await call('compose_prompt',{fragment_ids:[desired.sources[0].fragment_id,negative.id],model:'flux'}));
  assert.ok(final.positive_prompt);assert.equal(final.negative_prompt,'no distorted hands');assert.equal(embeds(),1);
  assert.equal((await call('compose_prompt',{fragment_ids:[99999]})).body.result.isError,true);
  assert.equal(db.stats().prompts,1);
 }finally{db.close();}
});

test('MCP 混合检索失败安全降级，本地接口拒绝恶意来源、错误认证与非法请求',async()=>{
 const {db,call,rpc,request}=setup({token:'test-secret',failEmbedding:true});
 const auth={headers:{authorization:'Bearer test-secret'}};
 try{
  db.add({text:'Soft side lighting.'});
  const rows=db.pendingEmbeddings('test');db.saveEmbeddings('test',rows,rows.map(()=>[1,0]));
  assert.equal((await call('library_overview')).status,401);
  assert.equal((await call('library_overview',{}, {headers:{authorization:'Bearer wrong'}})).status,401);
  assert.equal((await call('library_overview',{}, {headers:{...auth.headers,host:'evil.example'}})).status,403);
  assert.equal((await call('library_overview',{}, {headers:{...auth.headers,origin:'https://evil.example'}})).status,403);
  assert.equal((await call('search_fragments',{query:'侧光',limit:99},auth)).body.result.isError,true);
  assert.equal((await call('library_overview',{extra:true},auth)).body.result.isError,true);
  assert.equal((await call('delete_prompt',{id:1},auth)).body.error.code,-32602);
  const fallback=data(await call('search_fragments',{query:'侧光',mode:'hybrid'},auth));assert.equal(fallback.mode,'keyword');assert.ok(fallback.warning);
  assert.equal((await request(undefined,{...auth,raw:'not json'})).body.error.code,-32700);
  assert.equal((await request(undefined,{...auth,raw:'x'.repeat(128*1024+1)})).status,413);
  assert.equal((await rpc('unrecognized',{},auth)).body.error.code,-32601);
  assert.equal(db.stats().prompts,1);
 }finally{db.close();}
});

test('MCP 可禁用，状态不暴露 bearer token',async()=>{
 const {db,request,call}=setup({enabled:false,token:'test-secret'});
 try{
  assert.equal((await call('library_overview',{}, {headers:{authorization:'Bearer test-secret'}})).status,404);
  const r=await request(undefined,{method:'GET',path:'/api/mcp-status'});
  assert.deepEqual(r.body,{enabled:false,authentication:'bearer',endpoint:'/mcp',version:'0.6.0',tools:8});
 }finally{db.close();}
});
