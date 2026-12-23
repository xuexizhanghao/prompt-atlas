import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore} from '../server/store.mjs';
import {parsePrompt,isNoise} from '../server/parser.mjs';
import {classifyFragment,isNegation,groupLabel} from '../src/taxonomy.js';
import {composeSections} from '../src/compose.js';

const paths=(text,extra={})=>classifyFragment({text,category:'other',...extra});

test('识别中英文否定，不误伤无袖、无缝、no makeup 等正向描述',()=>{
 for(const t of ['no watermark','No grey face','not inflated','without logos','没有文字','无任何建筑','同时彻底杜绝畸变','画面中没有需要辨读的文字','绝非动漫平涂'])assert.ok(isNegation(t),t);
 for(const t of ['无袖连衣裙','无缝灰色背景','无框眼镜','no makeup look','No. 5 perfume','note card','northern lights','双脚完全没有穿鞋'])assert.ok(!isNegation(t),t);
 assert.deepEqual(paths('no plastic skin',{category:'skin'}),['提示词控制 / 约束描述','提示词控制 / 负向提示词']);
});
test('长词优先、泛词让位，不再重复命中',()=>{
 assert.deepEqual(paths('skin texture',{tags:['skin','texture']}),['妆容与皮肤 / 皮肤纹理']);
 assert.deepEqual(paths('rim light'),['光线与阴影 / 轮廓光']);
 assert.ok(!paths('hair tied back with a clip').some(p=>p.endsWith('背部')));
 assert.deepEqual(paths('背景只有天空'),['场景与环境 / 天气']);
 assert.deepEqual(paths('seamless grey background'),['构图与空间 / 背景']);
 const soft=paths('柔和侧光');assert.ok(soft.includes('光线与阴影 / 光线方向')&&soft.includes('光线与阴影 / 光线软硬'));
});
test('拆解时跳过网页杂项、编号和小标题，保留权重语法与正文',()=>{
 const text='[镜头光学]\n85mm 定焦镜头\n1\nCOSTUME:\nblack leather gloves, no watermark\n\n查看 API 模型\n\n探索更多图片和视频提示词 · 生成图片';
 const rows=parsePrompt(text);
 assert.deepEqual(rows.map(r=>r.text),['85mm 定焦镜头','black leather gloves','no watermark']);
 for(const r of rows)assert.equal(text.slice(r.start,r.end),r.text);
 assert.ok(!isNoise('[blurry]','a cat, [blurry], sky',7));
 assert.deepEqual(parsePrompt('查看 API 模型').map(r=>r.text),['查看 API 模型']);
});
test('负向输出去掉句首否定词，不误删以 no 开头的单词',()=>{
 const items=['no watermark, no text','避免多余手指','noise, blurry'].map((text,id)=>({id,text,polarity:'negative'}));
 assert.equal(composeSections(items).negative,'watermark, text, 多余手指, noise, blurry');
});
test('重新归类默认只预览；写入时保留手动归类与收藏，且可重复执行',()=>{
 const db=createStore(':memory:');
 try{
  const text='no watermark\nblack leather gloves\n柔和侧光\n查看 API 模型\n7',at=t=>text.indexOf(t),old=(t,extra={})=>({text:t,start:at(t),end:at(t)+t.length,category:'other',tags:[],...extra});
  const {id}=db.add({text,fragments:[old('no watermark'),old('black leather gloves',{taxonomy_paths:['姿势与动作 / 手部动作']}),old('柔和侧光'),old('查看 API 模型'),old('7')]});
  const find=t=>db.search().find(f=>f.text===t);
  assert.equal(find('no watermark').polarity,'positive');
  db.favorite(find('7').id,true);
  const preview=db.reclassify({removeNoise:true});
  assert.equal(preview.marked_negative,1);assert.equal(preview.noise,1);assert.equal(preview.noise_removed,0);
  assert.equal(find('no watermark').polarity,'positive','预览不写库');
  assert.equal(db.reclassify({apply:true}).noise_removed,0,'不加选项就不删除');
  assert.ok(find('查看 API 模型'));
  assert.equal(db.reclassify({apply:true,removeNoise:true}).noise_removed,1);
  assert.equal(find('查看 API 模型'),undefined);assert.ok(find('7'),'收藏的片段保留');
  assert.equal(find('no watermark').polarity,'negative');assert.equal(groupLabel(find('no watermark')),'负向与约束');
  assert.deepEqual(find('black leather gloves').taxonomy_paths,['姿势与动作 / 手部动作']);
  assert.equal(db.promptText(id),text,'原文不变');
  const again=db.reclassify({apply:true,removeNoise:true});assert.equal(again.paths_changed+again.marked_negative+again.noise,0);
 }finally{db.close();}
});
