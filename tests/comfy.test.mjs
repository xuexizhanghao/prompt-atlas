import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateSync} from 'node:zlib';
import {inspectComfy,pngMetadata} from '../server/comfy.mjs';
const graph={
 '1':{class_type:'CheckpointLoaderSimple',inputs:{ckpt_name:'model.safetensors'}},
 '2':{class_type:'CLIPTextEncode',inputs:{text:'soft side lighting, portrait'}},
 '3':{class_type:'CLIPTextEncode',inputs:{text:'blurry, artifacts'}},
 '4':{class_type:'KSampler',inputs:{positive:['2',0],negative:['3',0],model:['1',0],seed:42,steps:20,cfg:7,sampler_name:'euler',scheduler:'normal'}}
};
function chunk(type,body){const head=Buffer.alloc(8);head.writeUInt32BE(body.length);head.write(type,4);return Buffer.concat([head,body,Buffer.alloc(4)]);}
function png(...chunks){return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),...chunks,chunk('IEND',Buffer.alloc(0))]);}
test('ComfyUI API graph 顺链接提取正负提示词及生成参数',()=>{
 const r=inspectComfy({workflow:graph});
 assert.equal(r.stages[0].positive,graph['2'].inputs.text);assert.equal(r.stages[0].negative,'blurry, artifacts');
 assert.equal(r.stages[0].parameters.seed,42);assert.deepEqual(r.models,['model.safetensors']);
});
test('ComfyUI PNG tEXt/iTXt/zTXt 解析',()=>{
 const raw=Buffer.from(JSON.stringify(graph));
 for(const part of [
  chunk('tEXt',Buffer.concat([Buffer.from('prompt\0'),raw])),
  chunk('zTXt',Buffer.concat([Buffer.from('prompt\0\0'),deflateSync(raw)])),
  chunk('iTXt',Buffer.concat([Buffer.from('prompt\0\x01\0\0\0'),deflateSync(raw)]))
 ]){
  const bytes=png(part);
  assert.deepEqual(pngMetadata(bytes).prompt,graph);
  assert.equal(inspectComfy({png:bytes.toString('base64')}).stages[0].positive,graph['2'].inputs.text);
 }
});
test('可视化工作流按节点连线提取而非误用随机文本',()=>{
 const workflow={nodes:[
  {id:2,type:'CLIPTextEncode',widgets_values:['soft light']},
  {id:3,type:'CLIPTextEncode',widgets_values:['bad anatomy']},
  {id:4,type:'KSampler',inputs:[{name:'positive',link:1},{name:'negative',link:2}],widgets_values:[123,'fixed',20,7,'euler','normal',1]},
  {id:5,type:'CLIPTextEncode',widgets_values:['not connected']}
 ],links:[[1,2,0,4,0,'CONDITIONING'],[2,3,0,4,1,'CONDITIONING']]};
 const r=inspectComfy({workflow});assert.equal(r.stages[0].positive,'soft light');assert.equal(r.stages[0].negative,'bad anatomy');assert.equal(r.stages[0].parameters.steps,20);
});
test('多采样阶段保留各自提示词；拒绝缺失元数据和损坏 PNG',()=>{
 const r=inspectComfy({workflow:{...graph,5:{...graph['4'],inputs:{positive:['3',0]}}}});
 assert.equal(r.stages.length,2);assert.ok(r.warning);
 assert.throws(()=>inspectComfy({png:png().toString('base64')}),/未找到/);
 assert.throws(()=>inspectComfy({png:Buffer.from('abc').toString('base64')}),/PNG/);
 assert.throws(()=>inspectComfy({workflow:{nodes:[]}}),/未找到/);
});
