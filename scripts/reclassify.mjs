// 按当前规则重新归类已入库片段。默认只预览，不写数据库。
//   node scripts/reclassify.mjs                          预览
//   node scripts/reclassify.mjs --apply                  写入（SQLite 会先自动备份）
//   node scripts/reclassify.mjs --apply --remove-noise   同时删除网页杂项、单独编号和小标题片段
// PostgreSQL 需先自行备份，再加 --backed-up 确认。
import {mkdir} from 'node:fs/promises';
import {DatabaseSync,backup} from 'node:sqlite';
import {dirname,join,resolve} from 'node:path';
import {createStore} from '../server/store.mjs';

const args=new Set(process.argv.slice(2)),known=['--apply','--remove-noise','--backed-up'];
const unknown=[...args].filter(a=>!known.includes(a));
if(unknown.length){console.error('未知参数：'+unknown.join(' '));process.exit(2);}
const apply=args.has('--apply'),postgresUrl=process.env.ATLAS_POSTGRES_URL,dbPath=process.env.ATLAS_DB||resolve('data/atlas.sqlite');
if(apply&&postgresUrl&&!args.has('--backed-up')){console.error('请先备份 PostgreSQL（Windows 运行 backup-windows.cmd），再加 --backed-up 重新执行。');process.exit(2);}
if(apply&&!postgresUrl){
 const dir=join(dirname(dbPath),'backups'),file=join(dir,'atlas-before-reclassify-'+new Date().toISOString().replace(/[:.]/g,'-')+'.sqlite');
 await mkdir(dir,{recursive:true});
 const source=new DatabaseSync(dbPath,{readOnly:true});
 try{await backup(source,file);}finally{source.close();}
 console.log('已备份到 '+file);
}
const store=createStore(dbPath,{postgresUrl,recoverBatches:false});
try{
 console.log(JSON.stringify(store.reclassify({apply,removeNoise:args.has('--remove-noise')}),null,2));
 console.log(apply?'已写入。':'以上为预览，未写入数据库。加 --apply 执行。');
}finally{store.close();}
