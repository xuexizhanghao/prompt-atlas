import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore} from '../server/store.mjs';
import {createHandler} from '../server/handler.mjs';
import {guessPoseType,poseFragment,poseTypes} from '../src/pose-types.js';
import {composeSections} from '../src/compose.js';
import {Readable} from 'node:stream';

const image=n=>'data:image/webp;base64,'+Buffer.from('pose-'+n).toString('base64');
async function call(handler,url,method='GET',body){
 const req=Readable.from(body===undefined?[]:[Buffer.from(JSON.stringify(body))]);
 Object.assign(req,{url,method,headers:{host:'localhost',...(body===undefined?{}:{'content-type':'application/json'})}});
 let status,headers,bytes;
 await handler(req,{writeHead(s,h){status=s;headers=h;},end(b){bytes=Buffer.from(b||'');}});
 return {status,headers,bytes,data:/json/.test(headers['Content-Type'])?JSON.parse(bytes):null};
}
test('姿势接口：新增、去重、读取图片、修改、校验与删除',async()=>{
 const db=createStore(':memory:');
 try{
  const h=createHandler(db,process.cwd());
  const made=await call(h,'/api/poses','POST',{name:'叉腰站立',category:'站姿',prompt:'both hands on hips',image:image(1)});
  assert.equal(made.status,201);
  assert.deepEqual((await call(h,'/api/poses','POST',{name:'重复',image:image(1)})).data,{id:made.data.id,duplicate:true});
  const [row]=(await call(h,'/api/poses')).data;
  assert.equal(row.name,'叉腰站立');assert.match(row.image,/^\/api\/poses\/\d+\/image\?v=/);
  const picture=await call(h,row.image);assert.equal(picture.headers['Content-Type'],'image/webp');assert.equal(picture.bytes.toString(),'pose-1');
  assert.equal((await call(h,'/api/poses/'+row.id,'PATCH',{...row,name:'新名称',category:'坐姿'})).status,200);
  assert.equal(db.poses.list()[0].category,'坐姿');
  assert.equal((await call(h,'/api/poses/999','PATCH',{name:'x'})).status,404);
  for(const bad of [{name:'',image:image(2)},{name:'x',category:'无效',image:image(2)},{name:'x',image:'data:image/svg+xml;base64,AAAA'},{name:'x'}])assert.equal((await call(h,'/api/poses','POST',bad)).status,400);
  assert.deepEqual((await call(h,'/api/poses/'+row.id,'DELETE')).data,{ok:true});assert.equal(db.poses.list().length,0);
 }finally{db.close();}
});
test('备份包含姿势，旧备份仍可导入，无效姿势不会留下半份数据',async()=>{
 const a=createStore(':memory:'),b=createStore(':memory:');
 try{
  a.add({text:'柔和侧光'});a.poses.add({name:'托腮',category:'上半身与手势',image:image(3)});
  const backup=(await call(createHandler(a,process.cwd()),'/api/export')).data;
  assert.throws(()=>b.importBackup({...backup,poses:[{name:'坏图',image:'x'}]}));assert.equal(b.prompts().length,0);
  assert.equal(b.importBackup(backup).poses,1);assert.equal(b.importBackup(backup).poses,0);
  const {poses,...old}=backup;assert.equal('poses' in b.importBackup(old),false);
 }finally{a.close();b.close();}
});
test('姿势写入 Pose 段落，没有描述时使用名称，并能按名称猜分类',()=>{
 assert.equal(composeSections([poseFragment({id:1,name:'叉腰',prompt:'hands on hips'})]).positive,'[Pose] hands on hips');
 assert.equal(poseFragment({id:1,name:'叉腰',prompt:''}).text,'叉腰');
 for(const [name,type] of [['Sitting on steps','坐姿'],['kneeling hands in hair','跪蹲'],['Hands on hips','上半身与手势'],['侧躺','躺卧'],['abc','其他']])assert.equal(guessPoseType(name),type,name);
 assert.ok(poseTypes.includes(guessPoseType('x')));
});
