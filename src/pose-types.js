// 姿势分类：前后端共用
export const poseTypes=['站姿','坐姿','跪蹲','躺卧','行走与运动','舞蹈','上半身与手势','双人','其他'];
const hints=[['双人',/couple|two people|双人|情侣|拥抱|hug/i],['躺卧',/\bl(?:ying|ie)\b|reclin|躺|卧/i],['跪蹲',/kneel|squat|crouch|跪|蹲/i],['坐姿',/\bs(?:it|itting|eated)\b|坐/i],['舞蹈',/danc|ballet|舞/i],['行走与运动',/walk|run|jump|kick|stride|走|跑|跳|运动/i],['上半身与手势',/hand|arm|portrait|chin|手|臂|托腮|半身/i],['站姿',/stand|stance|lean|站|倚/i]];
export const guessPoseType=name=>hints.find(([,re])=>re.test(name))?.[0]||'其他';
// 放进工作台的形式与普通片段相同；没写描述时用名称
export const poseFragment=p=>({id:'pose-'+p.id,text:p.prompt||p.name,name:p.name,category:'pose',category_label:'动作姿态',polarity:'positive',taxonomy_paths:['姿势与动作'],taxonomy_origin:'manual',image:p.image});
export const isPose=f=>String(f?.id).startsWith('pose-');
