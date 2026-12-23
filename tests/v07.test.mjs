import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createStore} from '../server/store.mjs';
import {createHandler} from '../server/handler.mjs';
import {taxonomy,classifyFragment,workflowResources} from '../src/taxonomy.js';
import {composeSections,parseSections} from '../src/compose.js';
const image='data:image/png;base64,aGVsbG8=';
test('22 / 218 标准分类、明确原文规则、一级回退与多标签',()=>{
 assert.equal(taxonomy.length,22);assert.equal(taxonomy.reduce((n,r)=>n+r[1].length,0),218);
 const paths=classifyFragment({category:'pose',text:'左手托腮，柔和侧光。',tags:[]});
 assert.ok(paths.includes('姿势与动作 / 手部动作'));assert.ok(paths.includes('光线与阴影 / 光线方向'));
 assert.ok(!paths.some(p=>p.startsWith('模型与扩展资源')));
 assert.deepEqual(classifyFragment({category:'pose',text:'unknown',taxonomy_paths:[]}),[]);
});
test('图库唯一原文、来源 + 多标签 + 概念筛选、LoRA 零权重和工作流提取',()=>{
 const db=createStore(':memory:');try{
 const t='左手托腮，柔和侧光。',r=db.add({text:t,image,source:'https://civitai.com/images/1',generation:{base_model:'Krea 2',parameters:{seed:0},resources:[{type:'LoRA',name:'x',weight:0}]},workflow:{prompt:{'1':{class_type:'LoraLoader',inputs:{lora_name:'y',strength_model:0,strength_clip:.5}}}}});
 db.add({text:'深色天空',source:'https://www.zzai.app/prompt-gallery/test'});
 assert.equal(db.gallery().length,1);
 assert.equal(db.gallery({category:'tax:光线与阴影 / 光线方向',provider:'civitai'})[0].id,r.id);
 assert.equal(db.gallery({category:'tax:模型与扩展资源 / LoRA'})[0].id,r.id);
 assert.equal(db.gallery({category:'tax:模型与扩展资源 / LoRA',q:'不存在'}).length,0);
 const p=db.prompts({id:r.id,imageURLs:true})[0];assert.equal(p.generation.workflow_resources[0].modelStrength,0);assert.equal(p.generation.resources[0].weight,0);
 assert.deepEqual(db.imageInfo(r.id),{mime:'image/png',bytes:5});
 const f=db.search({category:'tax:姿势与动作'})[0];assert.ok(f);
 assert.ok(db.updateFragment(f.id,{name:'托腮',taxonomy_paths:['姿势与动作 / 手部动作','身体与局部部位 / 手部']}));
 assert.equal(db.search({category:'tax:身体与局部部位 / 手部',concept:'托腮'})[0].id,f.id);
 assert.throws(()=>db.updateFragment(f.id,{taxonomy_paths:['无效分类']}));
 const tree=db.taxonomyStats({gallery:true});assert.equal(tree.length,22);assert.equal(tree.find(g=>g.label==='模型与扩展资源').children.find(s=>s.label==='LoRA').count,1);
 assert.equal(db.fragmentsByIds([f.id])[0].taxonomy_origin,'manual');
 const backup={version:1,prompts:db.prompts({includeWorkflow:true}),fragments:db.search()},restored=createStore(':memory:');try{restored.importBackup(backup);assert.ok(restored.search({category:'tax:身体与局部部位 / 手部',concept:'托腮'}).length);}finally{restored.close();}
 }finally{db.close();}
});
test('结构化段落、原有标题、负向独立、自定义标题、去重',()=>{
 const rows=[{id:1,category:'lighting',text:'soft side lighting'},{id:2,category:'composition',text:'wide shot'},{id:3,category:'lighting',text:'soft side lighting'},{id:4,text:'blurred',polarity:'negative'},{id:5,category:'pose',text:'standing',output_section:'Stance'}];
 const out=composeSections(rows);assert.match(out.positive,/^\[Composition\] wide shot/);assert.match(out.positive,/\[Stance\] standing/);assert.equal((out.positive.match(/soft side lighting/g)||[]).length,1);assert.equal(out.negative,'blurred');
 const prior='[Scene] Mountains.\n\n[Blade finish] Matte texture.\n\n[Negative] low detail';
 const authored=composeSections([{id:7,text:prior}]);assert.equal(authored.positive,'[Scene] Mountains.\n\n[Blade finish] Matte texture.');assert.equal(authored.negative,'low detail');assert.equal(parseSections('a [tag:other:0.5] prompt').length,0);
 assert.equal(composeSections(rows,'sdxl').negative,'blurred');assert.equal(workflowResources({prompt:{'1':{class_type:'LoraLoaderModelOnly',inputs:{lora_name:'zero',strength_model:0}}}})[0].modelStrength,0);
});
test('新 HTTP 接口及图片详情包含原文片段，技术分类可筛选图库',async()=>{
 const db=createStore(':memory:');try{
 const r=db.add({text:'soft side lighting',image,generation:{parameters:{seed:0},resources:[{type:'LoRA',weight:0}]}});
 const handler=createHandler(db,process.cwd());
 async function call(url){const req=Readable.from([]);Object.assign(req,{method:'GET',url});let status,data;await handler(req,{writeHead(s){status=s;},end(d){data=d;}});return {status,data:JSON.parse(data)};}
 assert.equal((await call('/api/taxonomy?gallery=1')).data.length,22);
 assert.equal((await call('/api/gallery?category='+encodeURIComponent('tax:模型与扩展资源 / LoRA'))).data[0].id,r.id);
 const detail=await call('/api/prompts/'+r.id);assert.equal(detail.data.fragments.length,1);assert.equal(detail.data.image_info.bytes,5);
 assert.equal((await call('/api/artifacts/'+r.id+'/source')).status,404);
 }finally{db.close();}
});
test('AI 智能融合仅使用配置接口，结构校验且不接受混入负向段落',async()=>{
 const {createAI}=await import('../server/ai.mjs');
 const env={ATLAS_AI_ENABLED:'1',ATLAS_AI_BASE_URL:'https://api.deepseek.com',ATLAS_AI_MODEL:'test',ATLAS_AI_API_KEY:'test-only'};
 let requested;const ai=createAI(env,async(url,options)=>{requested=JSON.parse(options.body);return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({positive:'[Pose] The subject stands upright.',warnings:[]})}}]})};});
 const r=await ai.fuse('[Pose] upright stance','保持站姿');
 assert.equal(r.positive,'[Pose] The subject stands upright.');assert.match(requested.messages[1].content,/upright stance/);
 const bad=createAI(env,async()=>({ok:true,json:async()=>({choices:[{message:{content:'{"positive":"[Negative] blurry"}'}}]})}));
 await assert.rejects(()=>bad.fuse('[Pose] upright'));
});
