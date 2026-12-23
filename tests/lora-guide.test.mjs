import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createAI} from '../server/ai.mjs';
import {createCivitaiCatalog} from '../server/civitai-catalog.mjs';
import {createHandler} from '../server/handler.mjs';
import {createStore} from '../server/store.mjs';
import {findStrength,introLine,plainText,ruleGuide} from '../server/lora-guide.mjs';

const model=(id,extra={})=>({id,name:'Film Look '+id,type:'LORA',nsfw:false,tags:['style','cinematic'],creator:{username:'author'},stats:{downloadCount:9},
 description:'<p>This LoRA is designed to capture the look of old movies.</p><p>Recommended weight: 0.7-1.0</p>',
 modelVersions:[{id:id*10,name:'v1',baseModel:'Krea 2',trainedWords:['filmlook'],description:'<b>First</b> release',images:[]}],...extra});
async function call(handler,url,method='GET',body){
 const req=Readable.from(body===undefined?[]:[Buffer.from(JSON.stringify(body))]);
 Object.assign(req,{url,method,headers:{host:'localhost',...(body===undefined?{}:{'content-type':'application/json'})}});
 let status,bytes;
 await handler(req,{writeHead(s){status=s;},end(b){bytes=b;}});
 return {status,data:JSON.parse(bytes)};
}
const handlerFor=(db,ai,catalog)=>createHandler(db,process.cwd(),ai,null,null,undefined,undefined,null,catalog);

test('说明只取纯文本，去掉脚本和标签并还原实体',()=>{
 assert.equal(plainText('<p>A &amp; B</p><script>alert(1)</script><ul><li>one</li><li>two &#39;x&#39;</li></ul>'),"A & B\n\n- one\n- two 'x'");
 assert.equal(plainText(null),'');assert.equal(plainText('&lt;img onerror=1&gt;'),'<img onerror=1>');
});
test('建议强度只认作者写明的数值，不误取版本号、CFG、步数和上限提醒',()=>{
 for(const [line,value] of [['Recommended weight: 0.7~1.0!','0.7 – 1'],['Usable weight: from -3 to 3+','-3 – 3'],['- use lora at 0.7-1','0.7 – 1'],['权重：0.5-1.2','0.5 – 1.2'],['Strength: 1','1'],['Works with weights [-3, 3]','-3 – 3'],['Use with 0.7 strength','0.7']])assert.equal(findStrength(line)?.value,value,line);
 for(const line of ['CFG vs LoRA strength (V4, 12 Steps)','great starting strength, with 2.0 cfg','Distortions may occur at strengths above 1.3','strength for 8 steps','weights are large','weight up to 2 is fine','weight -1',"change the weight (by default it's :1 which is usually too high)",'any weight up/down to 2/-2!','推荐权重为0.85以下','use 8 steps with 2 cfg'])assert.equal(findStrength(line),null,line);
});
test('按名称和标签推断用途；非 LoRA 不推断；没有依据时如实留空',()=>{
 const guide=ruleGuide(model(1));
 assert.equal(guide.kind,'画风');assert.match(guide.purpose,/电影感/);assert.equal(guide.strength.value,'0.7 – 1');assert.match(guide.intro,/look of old movies/);
 assert.equal(ruleGuide(model(1,{name:'[KREA 2] Detail Slider'})).purpose,'用强度大小调节画面细节');
 assert.equal(ruleGuide(model(1,{name:'Turbo LoRA 8 steps'})).kind,'加速');
 assert.equal(ruleGuide(model(1,{type:'Checkpoint'})),null);
 const empty=ruleGuide({type:'LORA',name:'x1',tags:['constructor']});
 assert.deepEqual(empty,{kind:'未分类',purpose:null,strength:null,intro:null});
 assert.equal(introLine('Join my Discord to support this LoRA style project'),null);
});
test('中文说明：整理后保存，不重复调用 AI；作者改了说明才重新整理',async()=>{
 const db=createStore(':memory:');let calls=0,details=0,current=model(1);
 const catalog=createCivitaiCatalog(async url=>{if(/models\/\d+$/.test(url.pathname)){details++;return Response.json(url.pathname.endsWith('/1')?current:model(Number(url.pathname.split('/').pop())));}return Response.json({items:[current,model(2)],metadata:{}});});
 const ai={status:()=>({parser:true}),describeModels:async models=>{calls++;assert.ok(models.every(m=>!/<p>/.test(m.description)));return models.map(m=>({purpose:'说明'+m.id,effects:[],suits:'',caution:'',basis:'description'}));}};
 try{
  const h=handlerFor(db,ai,catalog);
  const first=(await call(h,'/api/civitai/models')).data.items;
  assert.equal(first[0].note,null);assert.equal(first[0].sourceHash,undefined);assert.equal(first[0].triggers,true);
  const made=await call(h,'/api/civitai/explain','POST',{ids:[1,2]});
  assert.equal(made.data.notes[1].purpose,'说明1');assert.equal(details,0);
  await call(h,'/api/civitai/explain','POST',{ids:[1,2]});assert.equal(calls,1);
  assert.equal((await call(h,'/api/civitai/models')).data.items[1].note.purpose,'说明2');
  const detail=(await call(h,'/api/civitai/models/1')).data;
  assert.equal(detail.note.purpose,'说明1');assert.equal(detail.versions[0].note,'First release');assert.match(detail.description,/old movies/);
  current=model(1,{description:'<p>Rewritten.</p>'});
  assert.equal((await call(h,'/api/civitai/models/1')).data.note,null);
  await call(h,'/api/civitai/explain','POST',{ids:[1]});assert.equal(calls,2);
  await call(h,'/api/civitai/explain','POST',{ids:[3]});assert.equal(details,3);
  for(const ids of [undefined,[],[0],['1'],[1,2,3,4,5]])assert.equal((await call(h,'/api/civitai/explain','POST',{ids})).status,400);
 }finally{db.close();}
});
test('没有配置 AI 或 AI 出错时给出提示，不保存残缺结果',async()=>{
 const db=createStore(':memory:'),catalog=createCivitaiCatalog(async()=>Response.json(model(1)));
 try{
  assert.equal((await call(handlerFor(db,createAI({}),catalog),'/api/civitai/explain','POST',{ids:[1]})).status,503);
  const failing={status:()=>({parser:true}),describeModels:async()=>{throw Error('secret detail');}};
  const failed=await call(handlerFor(db,failing,catalog),'/api/civitai/explain','POST',{ids:[1]});
  assert.equal(failed.status,502);assert.doesNotMatch(failed.data.error,/secret/);
  assert.equal((await call(handlerFor(db,failing,catalog),'/api/civitai/models/1')).data.note,null);
 }finally{db.close();}
});
test('AI 返回按序号对应，缺项、重复或空说明整批作废',async()=>{
 const env={ATLAS_AI_ENABLED:'1',ATLAS_AI_BASE_URL:'https://ai.example/v1',ATLAS_AI_MODEL:'m',ATLAS_AI_API_KEY:'k'};
 let items,sent;const ai=createAI(env,async(_,options)=>{sent=JSON.parse(options.body);return Response.json({choices:[{message:{content:'```json\n'+JSON.stringify({items})+'\n```'}}]});});
 const input=[{id:1,hash:'h',name:'A'},{id:2,hash:'h',name:'B'}];
 items=[{i:1,purpose:'乙'},{i:0,purpose:'甲',effects:['颗粒',3],basis:'description'}];
 const notes=await ai.describeModels(input);
 assert.deepEqual(notes[0],{purpose:'甲',effects:['颗粒'],suits:'',caution:'',basis:'description'});assert.equal(notes[1].basis,'tags');
 assert.doesNotMatch(sent.messages[1].content,/hash/);
 for(const bad of [[{i:0,purpose:'甲'}],[{i:0,purpose:'甲'},{i:0,purpose:'乙'}],[{i:0,purpose:'甲'},{i:1,purpose:''}]]){items=bad;await assert.rejects(ai.describeModels(input));}
});
