// 侧栏第三层的固定词表：小类 → 选项，每个选项合并中英文同义标签（竖线分隔，第一个是显示名）。
// 没有列出的小类不再细分；“人物”“person”这类等同于小类本身的泛词不单独成行。
const table={
 '主体与关系 / 主体类型':['女性|woman|少女','男性|man','模特|model'],
 '面部特征 / 眼睛':['杏仁眼|almond eyes','虹膜|iris'],
 '发型与头发 / 头发长度':['短发|short hair','长发|long hair'],
 '发型与头发 / 发丝状态':['碎发','风吹发丝|windblown hair','发丝|strands of hair'],
 '妆容与皮肤 / 皮肤纹理':['毛孔|pores','雀斑|freckles','细纹'],
 '妆容与皮肤 / 眼妆':['眼线|eyeliner','眼影|eyeshadow'],
 '表情与视线 / 视线方向':['看向镜头|looking at camera|直视','凝视'],
 '姿势与动作 / 整体姿势':['站姿|standing','坐姿|sitting|侧坐','躺姿','蹲姿'],
 '姿势与动作 / 躯干动作':['前倾','后仰','倚靠|leaning'],
 '姿势与动作 / 手部动作':['托腮|托下巴|撑下巴|chin rest|hand on chin|resting chin','轻触','手撑'],
 '姿势与动作 / 腿部动作':['盘腿','双腿交叠|crossed legs|交叠','跪姿|kneeling'],
 '服装与配饰 / 服装面料':['丝绸|silk','牛仔'],
 '服装与配饰 / 首饰':['耳环|earrings','项链|necklace'],
 '场景与环境 / 场景类型':['室内|indoors','户外|outdoors'],
 '场景与环境 / 室内空间':['窗边|window','房间','咖啡馆'],
 '场景与环境 / 自然环境':['森林|forest','海边|beach|沙滩'],
 '构图与空间 / 画面比例':['竖幅|portrait orientation','横幅'],
 '摄影与镜头 / 景别':['特写|close-up|extreme close-up|近景','半身','全身|full body'],
 '摄影与镜头 / 拍摄角度':['俯拍','仰拍','平视'],
 '光线与阴影 / 光源类型':['日光|daylight|sunlight|阳光','窗光|window light','晨光'],
 '光线与阴影 / 光线方向':['侧光|side light|side lighting','逆光|backlight'],
 '光线与阴影 / 光线软硬':['柔光|soft light|漫射','硬光|hard light'],
 '色彩与影调 / 色温':['暖色|warm tones','冷色|cool tones'],
 '氛围与叙事 / 整体氛围':['安静|serene','温暖','清新','浪漫','怀旧|nostalgic'],
 '氛围与叙事 / 情绪表达':['慵懒','松弛|relaxed','疏离|aloof','清冷','孤独','忧郁|melancholy','梦幻|dreamy','安静|serene']
};
const lookup=new Map(Object.entries(table).map(([key,options])=>[key,options.map(line=>{const words=line.split('|');return {label:words[0],words};})]));
export const subConcepts=key=>lookup.get(key)||[];
// 选项对应的全部标签；不在词表里时返回 null，由调用方按原标签查找
export const conceptWords=(category,label)=>subConcepts(String(category).replace(/^tax:/,'')).find(c=>c.label===label)?.words||null;
export function conceptLabels(key,values){
 const own=new Set(values);
 return subConcepts(key).filter(c=>c.words.some(w=>own.has(w))).map(c=>c.label);
}
