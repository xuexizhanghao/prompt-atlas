// Synthetic smoke benchmark: fixed descriptions and hand-labeled expected fragments.
// No cloud requests, no user database reads, no claimed production accuracy.
import {createStore} from '../server/store.mjs';
const db=createStore(':memory:');
const originals=[
 'Left hand on chin','Right hand on chin','Soft side lighting','Hard backlight','Windblown hair',
 'Crossed legs while seated','Shallow depth of field','Fine film grain','Looking back over the shoulder',
 'Warm tones','Watercolor illustration','Closed eyes','Forest background','Left elbow on table',
 'Right elbow on table','Black and white','柔和的自然日光','靠近窗边','微笑','面部极近特写',
 '自然的雀斑','短发','低头坐在椅子上','手指轻触脸颊'
];
const cases=[
 ['左手托腮',0],['右手托腮',1],['柔和侧光',2],['逆光',3],['风吹乱发',4],['双腿交叠',5],
 ['浅景深',6],['胶片颗粒',7],['回眸',8],['暖色调',9],['水彩',10],['闭眼',11],
 ['森林',12],['左手肘',13],['右手肘',14],['黑白',15],['natural light',16],['by the window',17],
 ['smiling',18],['close-up',19],['freckles',20],['short hair',21],['sitting',22],['touching fingers cheek',23]
];
try{
 const inserted=originals.map(text=>db.add({text}).id);let hit1=0,hit3=0,mrr=0;
 const results=cases.map(([q,index])=>{
  const rows=db.search({q}),rank=rows.findIndex(r=>r.prompt_id===inserted[index])+1;
  if(rank===1)hit1++;if(rank&&rank<=3)hit3++;if(rank)mrr+=1/rank;
  return {query:q,expected:originals[index],rank:rank||null,top:rows[0]?.text||null};
 });
 const summary={cases:cases.length,hit_at_1:hit1/cases.length,hit_at_3:hit3/cases.length,mrr:mrr/cases.length};
 console.log(JSON.stringify({summary,results},null,2));
 if(hit3<cases.length*.9)process.exitCode=1;
}finally{db.close();}
