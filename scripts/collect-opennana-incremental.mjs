// Host-side alternative when Docker cannot reach the external source.
// Without --apply, use a separate validation database and artifact directory.
import {createStore} from '../server/store.mjs';
import {createCollector} from '../server/collector.mjs';
import {mkdir,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../data');
const input={provider:'opennana',urls:[]};let apply=false;
const args=process.argv.slice(2),map={'--channel':'channel','--limit':'limit','--max-pages':'maxPages','--model':'baseModel','--language':'preferredLanguage'};
for(let i=0;i<args.length;i++){
 const k=args[i];if(k==='--apply'){apply=true;continue;}
 if(!args[i+1]||(!map[k]&&k!=='--url'))throw Error('Usage: node --use-env-proxy scripts/collect-opennana-incremental.mjs [--channel github|website] [--limit 100] [--max-pages 200] [--url URL] [--apply]');
 const v=args[++i];if(k==='--url')input.urls.push(v);else input[map[k]]=['--limit','--max-pages'].includes(k)?Number(v):v;
}
const dir=apply?root:join(root,'opennana-incremental-validation');
await mkdir(dir,{recursive:true});
const store=createStore(join(dir,'atlas.sqlite'),{recoverBatches:false}),collector=createCollector(store,dir);
const cancel=()=>collector.cancel();process.on('SIGINT',cancel);process.on('SIGTERM',cancel);
try{
 collector.start(input);let prev='';
 while(collector.active()){const j=collector.status(),next=JSON.stringify([j.collected,j.pages,j.skipped]);if(next!==prev){console.log(next);prev=next;}await sleep(500);}
 const result=collector.status();await writeFile(join(dir,'opennana-last-report.json'),JSON.stringify({environment:apply?'production':'validation',...result},null,2),{mode:0o600});console.log(JSON.stringify(result,null,2));if(result.state!=='completed')process.exitCode=1;
}finally{await collector.stop();store.close();}
