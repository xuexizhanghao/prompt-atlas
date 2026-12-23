// 按当前规则重新归类已入库片段。默认只预览，不写数据库。
//   node scripts/reclassify.mjs                          预览
//   node scripts/reclassify.mjs --apply                  写入（SQLite 会先自动备份）
//   node scripts/reclassify.mjs --apply --remove-noise   同时删除网页杂项、单独编号和小标题片段
// PostgreSQL 需先自行备份，再加 --backed-up 确认。
import {resolve} from 'node:path';
import {createStore} from '../server/store.mjs';
import {protect} from './backup-sqlite.mjs';

const args=new Set(process.argv.slice(2)),known=['--apply','--remove-noise','--backed-up'];
const unknown=[...args].filter(a=>!known.includes(a));
if(unknown.length){console.error('未知参数：'+unknown.join(' '));process.exit(2);}
const apply=args.has('--apply'),postgresUrl=process.env.ATLAS_POSTGRES_URL,dbPath=process.env.ATLAS_DB||resolve('data/atlas.sqlite');
if(apply)await protect(dbPath,{postgresUrl,backedUp:args.has('--backed-up'),label:'reclassify'});
const store=createStore(dbPath,{postgresUrl,recoverBatches:false});
try{
 console.log(JSON.stringify(store.reclassify({apply,removeNoise:args.has('--remove-noise')}),null,2));
 console.log(apply?'已写入。':'以上为预览，未写入数据库。加 --apply 执行。');
}finally{store.close();}
