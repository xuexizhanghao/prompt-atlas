import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore} from '../server/store.mjs';
import {taxonomy,validPath} from '../src/taxonomy.js';
import {subConcepts} from '../src/sub-concepts.js';

const image=n=>'data:image/png;base64,'+Buffer.from('img'+n).toString('base64');
test('第三层合并中英文同义词，不混入其他分类的标签，数量与筛选结果一致',()=>{
 const db=createStore(':memory:');
 try{
  ['a young woman with long hair, shallow depth of field','年轻女性，长发','a man standing near the window','少女坐姿，短发','人物，特写构图','close-up portrait of a person, soft light'].forEach((text,i)=>db.add({text,image:image(i)}));
  for(const gallery of [true,false]){
   const tree=db.taxonomyGroups({gallery}),subs=tree.groups.flatMap(g=>g.children);
   const labels=subs.find(s=>s.label==='主体类型').concepts.map(c=>c.label);
   assert.deepEqual([...labels].sort(),['女性','男性'].sort());
   for(const s of subs){
    const allowed=subConcepts(s.key).map(c=>c.label);
    for(const c of s.concepts){
     assert.ok(allowed.includes(c.label),s.key+' '+c.label);
     const filter={category:'tax:'+s.key,concept:c.label};
     assert.equal(gallery?db.gallery(filter).length:db.search(filter).length,c.count,s.key+' '+c.label);
    }
   }
  }
 }finally{db.close();}
});
test('词表的小类都存在，同一小类内标签不重复',()=>{
 let n=0;
 for(const [g,ss] of taxonomy)for(const s of ss){const list=subConcepts(g+' / '+s);if(!list.length)continue;n++;assert.ok(validPath(g+' / '+s));const words=list.flatMap(c=>c.words);assert.equal(new Set(words).size,words.length,s);assert.ok(list.length>1,s);}
 assert.equal(n,25);
});
