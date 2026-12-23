// Non-destructive host-side import of validated public collector datasets.
// No API keys and no external network requests are needed.
import {DatabaseSync,backup} from 'node:sqlite';
import {mkdir,readFile,readdir,writeFile,rename,realpath,stat} from 'node:fs/promises';
import {resolve,dirname,join,relative,basename,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {createStore} from '../server/store.mjs';
import {sourceKind} from '../server/sources.mjs';
import {imageMime} from '../server/civitai.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../data');
const datasets=['live','krea2-top','krea2-top-all','zzai','opennana'];
const hash=x=>createHash('sha256').update(x).digest('hex');
const time=()=>new Date().toISOString().replace(/[:.]/g,'-');
async function json(p){return JSON.parse(await readFile(p,'utf8'));}
async function save(p,obj){const tmp=p+'.tmp';await writeFile(tmp,JSON.stringify(obj,null,2),{mode:0o600});await rename(tmp,p);}
async function inside(base,rel){
 if(typeof rel!=='string'||!rel||rel.includes('\\')||rel.startsWith('/')||rel.split('/').some(p=>!p||p==='..'||p==='.'))throw Error('unsafe relative path');
 const actual=await realpath(join(base,rel)),parent=await realpath(base);if(!actual.startsWith(parent+sep))throw Error('file escaped source dataset');
 return actual;
}
export async function snapshot(source,dest){
 await mkdir(dirname(dest),{recursive:true});const db=new DatabaseSync(source,{readOnly:true});
 try{await backup(db,dest);}finally{db.close();}
 const copy=new DatabaseSync(dest,{readOnly:true});try{assert.equal(copy.prepare('PRAGMA quick_check').get().quick_check,'ok');return copy.prepare('select count(*) n from prompts').get().n;}finally{copy.close();}
}
export async function importCollected({dataRoot=root,names=datasets,apply=false}={}){
 const production=join(dataRoot,'atlas.sqlite');await stat(production);
 for(const name of names)if(!datasets.includes(name))throw Error('unsupported dataset '+name);
 const report={mode:apply?'APPLY':'DRY_RUN',started_at:new Date().toISOString(),backup:null,imported:0,duplicates:0,failed:0,datasets:[],errors:[]};
 const reader=new DatabaseSync(production,{readOnly:true});
 report.before=reader.prepare('SELECT count(*) n FROM prompts').get().n;
 const known=new Set(reader.prepare('SELECT hash FROM prompts').all().map(x=>x.hash));
 const knownAlternate=new Set(reader.prepare("SELECT json_extract(generation,'$.alternate_prompt') AS text FROM prompts WHERE json_type(generation,'$.alternate_prompt')='text'").all().map(x=>hash(x.text)));
 const knownImages=new Set(reader.prepare('SELECT image_hash FROM prompts WHERE image_hash IS NOT NULL').all().map(x=>x.image_hash));
 const knownOpenNanaIds=new Set(reader.prepare("SELECT CAST(json_extract(generation,'$.source_id') AS TEXT) AS id FROM prompts WHERE json_extract(generation,'$.format')='opennana'").all().map(x=>x.id));reader.close();
 if(apply){const dest=join(dataRoot,'backups','atlas-before-import-'+time()+'.sqlite');const n=await snapshot(production,dest);report.backup=relative(dataRoot,dest);report.backup_prompts=n;}
 const target=apply?createStore(production,{recoverBatches:false}):null;
 if(apply&&names.includes('opennana'))target.prepareImageHashes();
 try{
  for(const name of names){
   const sourceDir=join(dataRoot,'civitai-validation',name),summary={name,imported:0,duplicates:0,failed:0,raw_sources:0,status:'checked'};
   report.datasets.push(summary);
   let validation,files;
   try{validation=await json(join(sourceDir,'validation.json'));files=(await readdir(join(sourceDir,'records'))).filter(f=>/^[a-z0-9]+\.json$/i.test(f));}
   catch(e){if(e.code==='ENOENT'){summary.status='not_found';continue;}throw e;}
   if(!validation.collected||!files.length){summary.status='empty';continue;}
   if(validation.passed!==validation.collected||validation.collected!==files.length){summary.status='validation_incomplete';report.failed++;report.errors.push({dataset:name,error:'验证通过数量与已采集文件不一致'});continue;}
   const source=new DatabaseSync(join(sourceDir,'atlas.sqlite'),{readOnly:true});
   try{
    const find=source.prepare('SELECT * FROM prompts WHERE hash=?'),pieces=source.prepare('SELECT * FROM fragments WHERE prompt_id=? ORDER BY start,id');
    for(const f of files){
     try{
      const row=await json(await inside(sourceDir,'records/'+f)),h=hash(row.text);
      if(row.simulation||sourceKind(row.source)!==(name==='opennana'?'opennana':name==='zzai'?'zzai':'civitai'))throw Error('unexpected source or simulation');
      if(known.has(h)){summary.duplicates++;report.duplicates++;continue;}
      const p=find.get(h);assert.ok(p,'record missing from validated database');assert.equal(p.original_text,row.text);assert.equal(p.source,row.source);
      const bytes=await readFile(await inside(sourceDir,row.image_file));assert.equal(hash(bytes),row.image_sha256);assert.equal(imageMime(bytes),row.mime);assert.equal(p.image,'data:'+row.mime+';base64,'+bytes.toString('base64'));
      const originalGeneration=JSON.parse(p.generation);
      if(name==='opennana'&&(knownOpenNanaIds.has(String(row.id))||knownImages.has(row.image_sha256)||knownAlternate.has(h)||(originalGeneration.alternate_prompt&&(known.has(hash(originalGeneration.alternate_prompt))||knownAlternate.has(hash(originalGeneration.alternate_prompt))))||apply&&target.collectionDuplicate({provider:'opennana',id:row.id,text:row.text,alternate:originalGeneration.alternate_prompt,hash:row.image_sha256}))){if(apply&&knownOpenNanaIds.has(String(row.id)))target.mergeOpenNanaSource(row.id,originalGeneration);summary.duplicates++;report.duplicates++;continue;}
      const workflow=p.workflow?JSON.parse(p.workflow):null;
      assert.deepEqual(workflow,row.workflow??null);
      const fs=pieces.all(p.id).map(({metadata,...x})=>({...x,tags:JSON.parse(x.tags),...JSON.parse(metadata)}));assert.ok(fs.length);
      const artifacts={record:'records/'+f};
      for(const [key,value] of [['source',row.source_file],['prompt',row.prompt_file],['workflow',row.workflow_file]])if(value)artifacts[key]=value;
      const rawFiles=[];
      for(const [key,value] of Object.entries(artifacts)){
       const b=await readFile(await inside(sourceDir,value));if(key==='source'&&row.source_sha256)assert.equal(hash(b),row.source_sha256);rawFiles.push({key,value,b});
      }
      if(artifacts.source)summary.raw_sources++;
      const folder=['import-sources',name,basename(f,'.json')].join('/');
      const artifactRefs=Object.fromEntries(rawFiles.map(x=>[x.key,folder+'/'+x.key+'-'+basename(x.value)]));
      if(apply){
       await mkdir(join(dataRoot,folder),{recursive:true});
       for(const x of rawFiles){
        const dest=join(dataRoot,artifactRefs[x.key]);try{await writeFile(dest,x.b,{flag:'wx',mode:0o600});}catch(e){if(e.code!=='EEXIST')throw e;assert.equal(hash(await readFile(dest)),hash(x.b),'existing artifact differs');}
       }
       const generation={...originalGeneration,imported_dataset:name,source_artifacts:artifactRefs};
       const result=name==='opennana'?target.saveCollected({title:p.title,text:p.original_text,source:p.source,image:p.image,generation,workflow,fragments:fs}):target.importBackup({version:1,prompts:[{id:p.id,title:p.title,original_text:p.original_text,source:p.source,image:p.image,generation,workflow}],fragments:fs});
       if(name==='opennana'){result.duplicates=result.duplicate?1:0;result.imported=result.duplicate?0:1;}
       if(result.duplicates){summary.duplicates++;report.duplicates++;known.add(h);continue;}
       assert.equal(result.imported,1);
      }
      known.add(h);if(name==='opennana'){knownOpenNanaIds.add(String(row.id));knownImages.add(row.image_sha256);if(originalGeneration.alternate_prompt)knownAlternate.add(hash(originalGeneration.alternate_prompt));}summary.imported++;report.imported++;
     }catch(e){summary.failed++;report.failed++;if(report.errors.length<50)report.errors.push({dataset:name,record:f,error:e.message});}
    }
   }finally{source.close();}
  }
  report.after=apply?target.stats().prompts:report.before+report.imported;
  if(apply)report.sources=target.sourceStats();
  report.finished_at=new Date().toISOString();
  if(apply){await mkdir(join(dataRoot,'backups'),{recursive:true});const path=join(dataRoot,'backups','import-report-'+time()+'.json');await save(path,report);report.report_file=relative(dataRoot,path);}
  return report;
 }finally{target?.close();}
}
async function main(){const args=process.argv.slice(2);if(args.some(a=>a!=='--apply'&&a!=='--dry-run'&&!datasets.includes(a))||args.includes('--apply')&&args.includes('--dry-run'))throw Error('Usage: node scripts/import-collected.mjs [--apply] [live zzai krea2-top krea2-top-all opennana]');
 const r=await importCollected({apply:args.includes('--apply'),names:args.filter(a=>datasets.includes(a)).length?args.filter(a=>datasets.includes(a)):datasets});console.log(JSON.stringify(r,null,2));if(r.failed)process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)await main();
