import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {exactGroups,textGroups,semanticGroups} from '../server/duplicates.mjs';
import {createStore} from '../server/store.mjs';

const rows=(...texts)=>texts.map((text,i)=>({id:i+1,prompt_id:i+1,text,category:'other',polarity:/^no /.test(text)?'negative':'positive'}));
const sizes=groups=>groups.map(g=>g.ids.length);
test('标点、大小写、冠词和权重不同仍算同一条，正负向和数值不同则分开',()=>{
 assert.deepEqual(sizes(exactGroups(rows('Soft side light.','the soft  side-light','(soft side light:1.2)'))),[3]);
 assert.equal(exactGroups(rows('hands','no hands')).length,2);
 assert.equal(exactGroups(rows('f/1.8 lens','f/18 lens')).length,2);
});
test('写法接近的归为一组，颜色、左右、数值不同的不归组',()=>{
 const base='wearing a long flowing silk evening dress in the grand old hall';
 assert.deepEqual(sizes(textGroups(exactGroups(rows(base,base+' today')))),[2]);
 for(const [a,b] of [[base+' red',base+' blue'],[base+' on left',base+' on right'],[base+' 35mm 35',base+' 35mm 85']])assert.equal(textGroups(exactGroups(rows(a,b))).length,2,b);
});
test('候选筛选不会漏掉应归组的片段',()=>{
 const words=['mist','stone','river','lamp','paper','glass','cloth','smoke','petal','brick','ivory','field'],texts=[];
 for(let i=0;i<150;i++)texts.push(words.filter((_,k)=>(i*7+k*k*3+i*k)%5).join(' '));
 const nodes=exactGroups(rows(...texts)),jac=(a,b)=>{const x=new Set(a.split(' ')),y=new Set(b.split(' ')),n=[...x].filter(w=>y.has(w)).length;return n/(x.size+y.size-n);};
 const leaders=[];
 for(const n of nodes){if(!leaders.some(l=>l.signature===n.signature&&jac(l.text,n.text)>=.8))leaders.push(n);}
 assert.equal(textGroups(nodes).length,leaders.length);
});
test('语义归组跨中英文，只与代表比较，缺少向量的保持独立',()=>{
 const nodes=exactGroups(rows('柔和的光线','soft lighting','霓虹招牌','没有向量'));
 const at=d=>[Math.cos(d*Math.PI/180),Math.sin(d*Math.PI/180)];
 assert.deepEqual(sizes(semanticGroups(nodes,new Map([[1,at(0)],[2,at(10)],[3,at(90)]]))),[2,1,1]);
 const chain=exactGroups(rows('alpha','beta','gamma'));
 assert.deepEqual(sizes(semanticGroups(chain,new Map([[1,at(0)],[2,at(20)],[3,at(40)]]))),[2,1]);
});
test('命令只读：数据库内容不变，JSON 报告正确，无效参数被拒绝',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'atlas-dup-')),file=join(dir,'a.sqlite'),run=promisify(execFile);
 const script=fileURLToPath(new URL('../scripts/analyze-duplicates.mjs',import.meta.url)),env={...process.env,ATLAS_DB:file,ATLAS_POSTGRES_URL:''};
 try{
  const store=createStore(file);store.add({text:'soft side light, neon sign'});store.add({text:'Soft side light. quiet street'});store.close();
  const hash=async()=>createHash('sha256').update(await readFile(file)).digest('hex'),before=await hash();
  const r=JSON.parse((await run(process.execPath,[script,'--json'],{env})).stdout);
  assert.equal(r.prompts,2);assert.equal(r.fragments-r.after_exact,1);assert.equal(r.after_semantic,null);
  assert.match((await run(process.execPath,[script],{env})).stdout,/还没有向量索引/);assert.equal(await hash(),before);
  const again=createStore(file),items=again.pendingEmbeddings('test');
  again.saveEmbeddings('test',items,items.map(f=>/neon|quiet/.test(f.text)?[1,0]:[0,1]));again.add({text:'查看 API 模型\n1girl portrait',fragments:[{text:'查看 API 模型',start:0,end:9,category:'other',tags:[]},{text:'1girl portrait',start:10,end:24,category:'other',tags:[]}]});again.close();
  const s=JSON.parse((await run(process.execPath,[script,'--json'],{env})).stdout);
  assert.equal(s.noise,1);assert.equal(s.after_text-s.after_semantic,1);assert.equal(s.semantic_compared,3);assert.equal(s.semantic_eligible,4);
  assert.deepEqual(s.examples.semantic[0].variants.map(v=>v.text.replace(/[,.]$/,'')).sort(),['neon sign','quiet street']);
  for(const bad of ['--apply','--text=2','--examples'])await assert.rejects(run(process.execPath,[script,bad],{env}),e=>e.code===2);
 }finally{await rm(dir,{recursive:true,force:true});}
});
