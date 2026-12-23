import {mkdir} from 'node:fs/promises';
import {DatabaseSync,backup} from 'node:sqlite';
import {dirname,join} from 'node:path';

// 写入前的保护：SQLite 自动备份；PostgreSQL 必须由调用方先备份并用 --backed-up 确认
export async function protect(dbPath,{postgresUrl,backedUp,label}){
 if(postgresUrl){
  if(backedUp)return;
  console.error('请先备份 PostgreSQL（Windows 运行 backup-windows.cmd），再加 --backed-up 重新执行。');process.exit(2);
 }
 const dir=join(dirname(dbPath),'backups'),file=join(dir,'atlas-before-'+label+'-'+new Date().toISOString().replace(/[:.]/g,'-')+'.sqlite');
 await mkdir(dir,{recursive:true});
 const source=new DatabaseSync(dbPath,{readOnly:true});
 try{await backup(source,file);}finally{source.close();}
 console.log('已备份到 '+file);
}
