import {subConcepts} from './sub-concepts.js';
import {taxonomy} from './taxonomy-data.js';
// 规则标签统一成中文：同义词合并为一个标签，没有信息量的泛词去掉。不在表里的标签（手动添加的）原样保留。
const extra=['动物|animal','商品|product','嘴唇|lips','眼睛|eyes','睫毛|eyelashes','鼻子|nose','下巴|chin','下颌|jawline','脸颊|cheek','眉毛|eyebrows','肩部|shoulders','腰部|waist','手部|hands','手指|fingers','锁骨|collarbone','腿部|legs','头发|hair','刘海|bangs','皮肤|skin|肌肤','皮肤纹理|skin texture|肤质','口红|lipstick','妆容|makeup','腮红|blush','目光|gaze|眼神|视线','微笑|smile','闭眼|closed eyes','表情|expression|神情','手肘|elbow','伸手|reaching','连衣裙|dress','衬衫|shirt','外套|jacket','街道|street','窗帘|curtain','轮廓光|rim light','阴影|shadow','条纹光|striped light','景深|depth of field','镜头|lens','构图|composition','颜色|color','饱和度|saturation','对比度|contrast','黑白|monochrome','摄影|photography','写实|photorealistic','胶片|film photography','电影感|cinematic','插画|illustration','绘画|painting','复古|vintage','颗粒|film grain|grain','锐度|sharpness','分辨率|resolution','纹理|texture'];
const dropped=new Set(['人物','person','portrait subject']);
const canonical=new Map(),synonyms=new Map();
function register(words){const [label]=words;for(const w of words)canonical.set(w,label);synonyms.set(label,[...new Set([...(synonyms.get(label)||[]),...words])]);}
for(const [group,subs] of taxonomy)for(const sub of subs)for(const c of subConcepts(group+' / '+sub))register(c.words);
for(const line of extra)register(line.split('|'));
export const normalizeTags=tags=>[...new Set(tags.filter(t=>!dropped.has(t)).map(t=>canonical.get(t)||t))];
// 标签本身或它的同义词是否已在原文里出现（原文需已转小写）
export const tagInText=(tag,lower)=>(synonyms.get(tag)||[tag]).some(w=>lower.includes(w.toLowerCase()));
