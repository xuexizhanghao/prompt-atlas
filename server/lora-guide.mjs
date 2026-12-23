import {createHash} from 'node:crypto';

const loraTypes=new Set(['LORA','LoCon','DoRA']);
// 名称里的明确线索优先于标签；标签顺序对应 Civitai 的分类标签
const nameKinds=[
 ['加速',/\b(?:turbo|lightning|dmd|hyper-?sd|lcm|(?:less|fewer|[48])[- ]?steps?)\b/i,'减少采样步数，加快出图'],
 ['滑块',/\bsliders?\b|滑块/i,'通过正负强度连续调节某一项特征'],
 ['控制',/\b(?:control-?net|(?:depth|pose|canny)[- ]control)\b/i,'按参考图控制构图、姿势或结构'],
 ['细节',/\b(?:detail(?:er|s|ed)?[- ](?:tweaker|enhancer|slider|lora)|add[- ]detail|enhancer|(?:hand|eye|face)s?[- ]fix)\b|^hands?\b|细节/i,'增强或修正画面细节'],
 ['画风',/\b(?:styles?|realism|ultra-?real|aesthetic|photography|painting)\b|画风|风格/i,'改变整体画风或质感'],
];
const tagKinds=[
 ['画风',['style','styles'],'改变整体画风或质感'],
 ['人物',['character','characters','celebrity','game character'],'生成特定人物或角色'],
 ['服装',['clothing','outfit','costume'],'生成特定服装或配饰'],
 ['姿势',['poses','pose','action'],'生成特定姿势或动作'],
 ['场景',['background','buildings','scenery','landscape'],'生成特定场景或背景'],
 ['物体',['objects','vehicle','animal','weapon'],'生成特定物体'],
 ['工具',['tool'],'辅助出图的功能型 LoRA'],
 ['概念',['concept'],'加入特定概念或效果'],
];
const words={anime:'动漫',photorealistic:'写实',realistic:'写实',realism:'写实',photography:'摄影',cinematic:'电影感',movie:'电影感',film:'胶片',painterly:'绘画感',painting:'绘画感','oil painting':'油画',impressionism:'印象派',watercolor:'水彩',sketch:'素描','semi-realistic':'半写实','3d':'3D','2.5d':'2.5D',fantasy:'奇幻','dark fantasy':'黑暗奇幻','video game':'游戏',videogame:'游戏',game:'游戏',portrait:'人像',vhs:'录像带质感',retro:'复古',vintage:'复古',amateur:'随手拍',candid:'抓拍',light:'光影',lighting:'光影',cute:'可爱',comic:'漫画',manga:'漫画','pixel art':'像素画','sci-fi':'科幻',cyberpunk:'赛博朋克',gothic:'哥特',horror:'恐怖',ghibli:'吉卜力风格',niji:'Niji 风格',midjourney:'Midjourney 风格'};
const sliderWords=[[/breast|bust|胸/i,'胸部大小'],[/thigh/i,'大腿粗细'],[/hip|butt|ass\b/i,'臀部大小'],[/body|weight|fat|skinny|muscle/i,'体型'],[/\bage\b|年龄/i,'年龄'],[/skin/i,'肤色或皮肤质感'],[/detail|细节/i,'画面细节'],[/realis/i,'写实程度'],[/light|bright|exposure|contrast/i,'光影明暗'],[/amateur|candid/i,'随手拍的感觉'],[/eye/i,'眼睛'],[/height/i,'身高'],[/hair/i,'头发']];
const string=value=>typeof value==='string'?value:'';
const list=value=>Array.isArray(value)?value.filter(x=>typeof x==='string'):[];

const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};
// Civitai 的说明是 HTML，这里只取纯文本，页面也只按文本显示
export function plainText(html,limit=6000){
 return string(html).slice(0,200000)
  .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi,' ')
  .replace(/<li\b[^>]*>/gi,'\n- ').replace(/<(?:br|hr|\/p|\/h[1-6]|\/ul|\/ol|\/tr|\/pre)\b[^>]*>/gi,'\n').replace(/<[^>]+>/g,' ')
  .replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));/gi,(all,dec,hex,name)=>{
   if(name)return entities[name.toLowerCase()]??all;
   const code=dec?Number(dec):parseInt(hex,16);return code>31&&code<=0x10ffff?String.fromCodePoint(code):' ';
  })
  .replace(/[^\S\n]+/g,' ').replace(/ *\n */g,'\n').replace(/\n(?:- ?)?(?=\n)/g,'\n').replace(/\n{3,}/g,'\n\n').trim().slice(0,limit);
}
const number='(?<![a-z\\d.])([+-]?\\d(?:\\.\\d{1,2})?)(?![\\d.]*\\d|\\s*(?:%|steps?|步|cfg))',join='\\s*(?:-|–|—|~|～|,(?=[^\\n]{0,8}\\])|to|到|至)\\s*';
const keyed=new RegExp('(?:strengths?|weights?|权重|强度)([^\\d\\n+-]{0,32}?)(?:from\\s*)?'+number+'(?:'+join+number+')?','i');
const loraAt=new RegExp('\\b(?:use|works?)\\b([^\\d\\n]{0,30}?)\\b(?:at|with)\\s+'+number+'(?:'+join+number+')?','i');
// “高于 1.3 会变形”这类是上限提醒，不是建议值
const notAdvice=/above|over|below|under|beyond|exceed|up to|max|even|超过|高于|低于|以上|最高|cfg|steps?\b/i;
export function findStrength(text){
 for(const line of string(text).split('\n')){
  const match=line.match(keyed)||(/\blora\b|strength|weight/i.test(line)?line.match(loraAt):null);
  if(!match||notAdvice.test(match[1])||/too (?:high|strong|low)|up\/down to|以下|以上/i.test(line))continue;
  const low=Number(match[2]),high=match[3]===undefined?null:Number(match[3]);
  if(Math.abs(low)>3||high===null&&low<=0||high!==null&&(Math.abs(high)>3||high<=low))continue;
  return {value:high===null?String(low):low+' – '+high,quote:line.trim().slice(0,240)};
 }
 return null;
}
// 作者说明里第一句像在介绍效果的话；跳过推广、链接、版本记录和参数
export function introLine(text){
 const lines=string(text).split('\n').map(line=>line.replace(/^[-\s]+/,'').trim())
  .filter(line=>line.length>=24&&(line.match(/\p{L}/gu)||[]).length>line.length*.5&&!/https?:|discord|patreon|ko-?fi|commission|support me|follow me|\bcfg\b|sampler|strength|weight|\bsteps\b|workflow|update|thank|prompts?\b|\bwip\b|download|commercial use|credit|coffee|咖啡|点个|喜欢我|注意|下载|提示词/i.test(line));
 const line=lines.find(x=>/\b(?:this (?:lora|model|style)|lora (?:that|for|to|inspired)|designed|captur|trained (?:on|to)|adds?|generat|creat|enhanc|style of)|用于|风格|可以|效果/i.test(x));
 return line?line.slice(0,220):null;
}
export function isLora(type){return loraTypes.has(type);}
// 不依赖 AI 的说明：类型和用途来自名称与标签，强度只取作者写明的数值
export function ruleGuide(model){
 if(!isLora(model?.type))return null;
 const name=string(model.name),tags=list(model.tags).map(tag=>tag.toLowerCase());
 const version=Array.isArray(model.modelVersions)?model.modelVersions[0]:null;
 const found=nameKinds.find(([,pattern])=>pattern.test(name))||tagKinds.find(([,options])=>options.some(tag=>tags.includes(tag)));
 const traits=[...new Set(tags.map(tag=>Object.hasOwn(words,tag)?words[tag]:null).filter(Boolean))].slice(0,4);
 const kind=found?.[0]||'未分类',slides=kind==='滑块'?sliderWords.find(([pattern])=>pattern.test(name))?.[1]:null;
 const base=slides?'用强度大小调节'+slides:found?.[2]||'',description=plainText(model.description);
 return {kind,purpose:[base,traits.length&&['画风','人物','概念','未分类'].includes(kind)?'特点：'+traits.join('、'):''].filter(Boolean).join('。')||null,
  strength:findStrength(plainText(version?.description))||findStrength(description),
  intro:introLine(description)};
}
// 交给 AI 整理的公开资料；hash 变化表示作者改过说明，需要重新整理
export function guideSource(model){
 const versions=Array.isArray(model.modelVersions)?model.modelVersions:[];
 const source={id:model.id,name:string(model.name).slice(0,200),type:string(model.type),tags:list(model.tags).slice(0,20),
  baseModels:[...new Set(versions.map(v=>string(v?.baseModel)).filter(Boolean))].slice(0,8),triggers:list(versions[0]?.trainedWords).slice(0,8).map(x=>x.slice(0,120)),
  description:plainText(model.description,2500),versionNote:plainText(versions[0]?.description,800)};
 return {...source,hash:createHash('sha256').update(JSON.stringify(source)).digest('hex')};
}
