import {directionConflict,fragmentEvidence} from './concepts.mjs';
import {isNegation} from '../src/taxonomy.js';
import {normalizeTags} from '../src/tag-words.js';
export const categories = [
  ['subject','主体','女性 男性 人物 少女 成年 模特 动物 建筑 商品'],
  ['face','面部与五官','眼睛 眼型 杏仁眼 眼尾 虹膜 睫毛 鼻梁 鼻尖 唇形 嘴唇 下巴 下颌 脸颊 眉毛 面部 五官 脸型'],
  ['body','身体','身材 肩部 身体 腰部 腿部 手部 手指 锁骨'],
  ['hair','发型','发丝 碎发 头发 短发 长发 刘海 卷发 发梢 马尾 发型'],
  ['skin','皮肤','皮肤 肌肤 毛孔 肤色 雀斑 细纹 肤质'],
  ['makeup','妆容','眼线 眼妆 眼影 唇妆 口红 底妆 妆容 腮红'],
  ['expression','表情与视线','眼神 目光 神情 表情 微笑 闭眼 直视 凝视 视线'],
  ['pose','动作姿态','托腮 托下巴 轻托 掌根 手托 手撑 撑下巴 手肘 倚靠 坐姿 站姿 躺姿 侧坐 盘腿 交叠 蹲姿 回头 前倾 后仰 倾斜 放松 伸展 轻触 手掌'],
  ['clothing','服装与配饰','服装 衬衫 连衣裙 外套 裙子 牛仔 丝绸 耳环 项链 眼镜'],
  ['scene','环境场景','窗边 室内 户外 街道 森林 海边 沙滩 背景 房间 窗帘 咖啡馆'],
  ['lighting','光影','光线 日光 阳光 窗光 晨光 逆光 侧光 高光 阴影 光影 柔光 硬光 漫射 轮廓光 百叶窗 照射 光泽'],
  ['composition','构图与镜头','特写 近景 全身 半身 构图 景深 焦距 镜头 光圈 俯拍 仰拍 平视 竖幅 横幅 画幅'],
  ['color','色彩','色调 饱和度 对比度 暖色 冷色 黑白 砖红 暖棕'],
  ['style','艺术与摄影风格','摄影 写实 胶片 电影感 日系 插画 油画 复古 时尚 写真 渲染'],
  ['mood','情绪氛围','慵懒 松弛 疏离 清冷 安静 怀旧 浪漫 孤独 倦意 温暖 清新'],
  ['quality','画质与后期','颗粒 锐度 画质 分辨率 细腻 纹理 磨皮'],
  ['constraint','约束','避免 禁止 不要 严格保留 不得 不拼图 不宫格 参考图'],
  ['other','其他','']
].map(([id,label,words])=>({id,label,words:words.split(' ').filter(Boolean)}));

const english={
 subject:['woman','man','portrait subject','person','model','animal','product'],
 face:['almond eyes','eyes','iris','eyelashes','nose','lips','chin','jawline','cheek','eyebrows'],
 body:['shoulders','waist','hands','fingers','collarbone','legs'],
 hair:['hair','short hair','long hair','bangs','windblown hair','strands of hair'],
 skin:['skin','pores','freckles','skin texture'],
 makeup:['eyeliner','eyeshadow','lipstick','makeup','blush'],
 expression:['gaze','smile','closed eyes','looking at camera','expression'],
 pose:['chin rest','hand on chin','resting chin','leaning','sitting','standing','crossed legs','elbow','kneeling','reaching'],
 clothing:['dress','shirt','jacket','silk','earrings','necklace'],
 scene:['window','indoors','outdoors','street','forest','beach','curtain'],
 lighting:['side light','side lighting','daylight','sunlight','backlight','rim light','shadow','soft light','hard light','striped light','window light'],
 composition:['close-up','extreme close-up','full body','depth of field','lens','composition','portrait orientation'],
 color:['color','saturation','contrast','monochrome','warm tones','cool tones'],
 style:['photography','photorealistic','film photography','cinematic','illustration','painting','vintage'],
 mood:['aloof','relaxed','dreamy','nostalgic','melancholy','serene'],
 quality:['film grain','grain','sharpness','resolution','texture'],
 constraint:['avoid','without','negative prompt','no distorted','no extra']
};
for(const category of categories)category.words.push(...english[category.id]||[]);
const wordMatchers=new Map();
const hasWord=(text,word)=>{
 const w=word.toLowerCase(),t=text.toLowerCase();
 if(/[\p{Script=Han}]/u.test(w))return t.includes(w);
 if(!wordMatchers.has(w))wordMatchers.set(w,new RegExp('(?:^|[^a-z0-9])'+w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?=$|[^a-z0-9])','i'));
 return wordMatchers.get(w).test(t);
};
const groups = [
 ['托腮','撑下巴','托下巴','手托','手撑','手靠近脸','chin rest','hand on chin','resting chin'],
 ['疏离','清冷','冷淡','距离感','冷漠','aloof','distant gaze'],
 ['慵懒','松弛','倦意','刚睡醒','放松'],
 ['阳光','日光','窗光','晨光','阳光照射'],
 ['发丝','碎发','头发','乱发','头发凌乱','风吹','windblown hair','strands of hair','messy hair'],
 ['特写','近景','近距离','大特写','close-up','extreme close-up'],
 ['真实','写实','自然','纪实','生活感'],
 ['胶片','复古','怀旧','颗粒','film grain','analog film','vintage'],
 ['目光','眼神','视线','凝视'],
 ['嘴唇','唇形','唇妆','口红'],
 ['坐姿','坐着','坐在','侧坐'],
 ['眼睛','眼型','眉眼','虹膜','杏仁眼'],
 ['光影','光线','高光','阴影','日光'],
 ['条状','百叶窗','光斑','条纹光','striped light','blinds'],
 ['侧光','侧面照明','side lighting','side light'],
 ['逆光','背光','轮廓光','backlight','rim light']
];
// 不描述画面的碎片：采集网站的按钮文字、单独的编号、独占一行的小标题
const siteText=/^(?:查看 API 模型|探索更多图片和视频提示词.*)$/u;
export function isNoise(value,source='',start=0){
 const text=value.trim();
 if(siteText.test(text)||/^\d{1,3}$/.test(text)||/^[^:：\n]{1,60}[:：]$/u.test(text))return true;
 if(!/^(?:\[[^\[\]]{1,20}\]|【[^【】]{1,20}】)$/u.test(text)||!source)return false;
 return /(?:^|\n)[ \t]*$/.test(source.slice(0,start))&&/^[ \t]*\n/.test(source.slice(start+value.length));
}
export function parsePrompt(text){
 const kept=splitFragments(text,true);
 return (kept.length?kept:splitFragments(text,false)).map(f=>({...f,tags:normalizeTags(f.tags)}));
}
function splitFragments(text,skipNoise){
  const fragments=[];
  // Keep dependent comma-separated clauses together unless their dominant category changes.
  const parts=[...text.matchAll(/(?:[^。！？；;\n，,!? .]|[ ]|\.(?!\s|$))+/gu)];
  for(const part of parts){
    const raw=part[0].trim();
    if(!raw) continue;
    const start=part.index+part[0].indexOf(raw);
    if(skipNoise&&isNoise(raw,text,start))continue;
    const hits=categories.map(c=>({id:c.id,words:c.words.filter(w=>hasWord(raw,w))}))
      .filter(c=>c.words.length).sort((a,b)=>b.words.length-a.words.length);
    let category=hits[0]?.id||'other';

    if(hits.some(h=>h.id==='lighting') && /日光|阳光|光线|窗光|晨光|逆光|侧光|阴影|高光|光影/.test(raw)) category='lighting';
    if(hits.some(h=>h.id==='pose') && /手|坐|倚靠|前倾|后仰|轻托|掌根/.test(raw)) category='pose';
    if(hits.some(h=>h.id==='hair') && /发丝|碎发|头发|发梢/.test(raw)) category='hair';
    if(hits.some(h=>h.id==='lighting') && /side light|daylight|sunlight|backlight|rim light|shadow|soft light|hard light|striped light|window light/i.test(raw))category='lighting';
    if(hits.some(h=>h.id==='pose') && /chin rest|hand on chin|resting chin|leaning|sitting|standing|elbow|kneeling/i.test(raw))category='pose';
    const negated=isNegation(raw);
    if(negated||hits.some(h=>h.id==='constraint')) category='constraint';
    const tags=[...new Set(hits.flatMap(h=>h.words))];
    const previous=fragments.at(-1);
    if(previous && previous.category===category && isNegation(previous.text)===negated && category!=='other' && /^[，,\s]*$/u.test(text.slice(previous.end,start)) && start-previous.start<140){
      previous.end=start+raw.length; previous.text=text.slice(previous.start,previous.end); previous.tags=[...new Set([...previous.tags,...tags])];
    } else fragments.push({text:raw,start,end:start+raw.length,category,tags});
  }
  return fragments;
}
export function matchesDirection(query,fragment){return !directionConflict(query,fragment);}
export function score(query,fragment,evidence=null){
 const q=query.trim().toLowerCase();
 if(!q) return 1;
 // A known opposite hand should not satisfy an explicitly directional request.
 if(!matchesDirection(q,fragment))return 0;
 const content=[fragment.text,fragment.category_label,fragment.name,...(fragment.body_parts||[]),...Object.values(fragment.attributes||{}),...fragment.tags].join(' ').toLowerCase();
 let points=(evidence||fragmentEvidence(q,fragment)).score+(content.includes(q)?8:0);
 const tokens=q.split(/[\s，。；、,;]+/).filter(Boolean);
 for(const token of tokens) if(hasWord(content,token)) points+=20;
 for(const group of groups) if(group.some(w=>hasWord(q,w))) for(const w of group) if(hasWord(content,w)) points+=5;
 for(const c of categories) for(const w of c.words) if(hasWord(q,w)&&hasWord(content,w)) points+=8;
 // Partial Chinese phrase match without arbitrary single-character matches.
 for(let i=0;i<q.length-1;i++){const term=q.slice(i,i+2);if(/^[\p{Script=Han}]{2}$/u.test(term)&&content.includes(term)) points+=1;}
 return points;
}
