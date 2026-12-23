import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore} from '../server/store.mjs';
import {taxonomy,groups,groupOf,groupLabel} from '../src/taxonomy.js';

const technical=['图像生成参数','模型与扩展资源','工作流与数据溯源'];
const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('9 个大类不重不漏地覆盖所有画面分类',()=>{
 const used=groups.flatMap(([,majors])=>majors);
 assert.equal(groups.length,9);assert.equal(new Set(used).size,used.length);
 assert.deepEqual(taxonomy.map(([name])=>name).filter(name=>!used.includes(name)),technical);
 assert.equal(groupOf('光线与阴影 / 光线方向'),'光影与色彩');assert.equal(groupOf('模型与扩展资源 / LoRA'),'');
});
test('片段标签与所在大类一致，未归类时明确标出',()=>{
 assert.equal(groupLabel({category:'lighting',taxonomy_paths:['面部特征 / 脸颊','光线与阴影 / 光线方向']}),'光影与色彩');
 assert.equal(groupLabel({category:'other',taxonomy_paths:['服装与配饰 / 上装']}),'服装');
 assert.equal(groupLabel({category:'lighting',taxonomy_paths:['姿势与动作']}),'动作');
 assert.equal(groupLabel({category:'other',taxonomy_paths:[]}),'待归类');
});
test('大类计数去重且与筛选结果一致，只返回有内容的小类',()=>{
 const db=createStore(':memory:');
 try{
  db.add({title:'一',text:'柔和侧光照亮脸颊。左手托腮。微笑。zzqx',source:'https://civitai.com/images/1',image,generation:{base_model:'SDXL',parameters:{steps:20}}});
  db.add({title:'二',text:'soft light, close-up, film grain',source:'manual'});
  const tree=db.taxonomyGroups();
  assert.deepEqual(tree.groups.map(g=>g.label),groups.map(([label])=>label));
  assert.ok(tree.groups.some(g=>g.count>0));
  for(const g of tree.groups){
   const rows=db.search({category:g.key});
   assert.equal(rows.length,g.count,g.label);
   for(const s of g.children){assert.ok(s.count>0&&s.count<=g.count);assert.equal(db.search({category:'tax:'+s.key}).length,s.count,s.key);}
   assert.deepEqual(g.children.map(s=>s.count),g.children.map(s=>s.count).toSorted((a,b)=>b-a));
  }
  assert.equal(db.search({category:'tax:unclassified'}).length,tree.unclassified);
  assert.equal(db.search({category:'group:不存在'}).length,0);
  const gallery=db.taxonomyGroups({gallery:true});
  for(const g of gallery.groups)assert.equal(db.gallery({category:g.key}).length,g.count,'图库 '+g.label);
  assert.equal(gallery.groups.at(-1).count,0,'每张图都有的正向提示词不计入负向与约束');
 }finally{db.close();}
});
