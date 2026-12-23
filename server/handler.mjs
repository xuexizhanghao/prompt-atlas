import {createCivitaiCatalog} from './civitai-catalog.mjs';
import {imageThemes,galleryResources} from './store.mjs';
import {readFile,realpath,stat} from 'node:fs/promises';
import {resolve,extname,dirname,sep} from 'node:path';
import {categories} from './parser.mjs';
import {createAI} from './ai.mjs';
import {createCivitai} from './civitai.mjs';
import {inspectComfy} from './comfy.mjs';
import {bodyParts} from './concepts.mjs';
import {composeFromLibrary} from './recommend.mjs';
import {createMcpHandler} from './mcp.mjs';
import {retrieveFragments} from './search.mjs';
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'};
export function createHandler(store,root,ai=createAI(),batch=null,indexer=null,civitai=createCivitai(),mcpOptions,collector=null,catalog=createCivitaiCatalog()){
 let indexing=false;
 const mcp=createMcpHandler(store,ai,mcpOptions);
 return async(req,res)=>{
 const url=new URL(req.url,'http://localhost');
 const send=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
 try{
  // Reject DNS rebinding and cross-origin writes to the local private API.
  if(req.headers?.host){
   const host=req.headers.host;
   if(!/^(localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?$/i.test(host))return send({error:'仅允许本机访问'},403);
  }
  if(url.pathname==='/mcp')return await mcp.respond(req,res);
  if(url.pathname.startsWith('/api/')){
   if(['POST','PATCH','DELETE'].includes(req.method)){
    const origin=req.headers?.origin;
    if(origin&&origin!=='http://'+req.headers.host&&origin!=='https://'+req.headers.host)return send({error:'禁止跨来源修改'},403);
    if((req.method==='POST'||req.method==='PATCH')&&req.headers&&!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return send({error:'请求必须使用 JSON'},415);
   }
   const match=url.pathname.match(/^\/api\/(fragments|prompts)\/(\d+)$/),pose=url.pathname.match(/^\/api\/poses\/(\d+)$/);
   if(req.method==='GET'){
    const modelDetail=url.pathname.match(/^\/api\/civitai\/models\/(\d+)$/);
    if(modelDetail||['/api/civitai/models','/api/civitai/model-filters'].includes(url.pathname)){
     try{
      const withNote=({sourceHash,...model})=>({...model,note:store.modelNotes.get(model.id,sourceHash)});
      if(modelDetail)return send(withNote(await catalog.detail(Number(modelDetail[1]))));
      if(url.pathname==='/api/civitai/model-filters')return send(await catalog.enums());
      const page=await catalog.list(url.searchParams);
      return send({...page,items:page.items.map(withNote)});
     }catch(error){return send({error:error.message},error.status||400);}
    }
    if(url.pathname==='/api/collections')return collector?send(collector.list()):send({error:'采集服务未启用'},503);
    if(['/api/civitai/collection','/api/collection'].includes(url.pathname))return collector?send(collector.status()):send({error:'采集服务未启用'},503);
    if(url.pathname==='/api/mcp-status')return send(mcp.status());
    if(url.pathname==='/api/ai-status'){const {indexKey,...status}=ai.status();return send({...status,index:store.indexStatus(indexKey),indexer:indexer?.status()});}
    const artifactMatch=url.pathname.match(/^\/api\/artifacts\/(\d+)\/(source|prompt|record|workflow)$/);
    if(artifactMatch){
     const [,id,kind]=artifactMatch,p=store.prompts({id:Number(id),imageURLs:true})[0],ref=p?.generation?.source_artifacts?.[kind];
     if(typeof ref!=='string'||!/^import-sources\/(?:[a-zA-Z0-9_-]+\/)+[a-zA-Z0-9_.-]+\.(?:json|txt)$/.test(ref))return send({error:'没有可下载的源文件'},404);
     try{const dir=process.env.ATLAS_DB?dirname(resolve(process.env.ATLAS_DB)):resolve(root,'data'),base=await realpath(resolve(dir,'import-sources')),file=await realpath(resolve(dir,ref));
      if(!file.startsWith(base+sep))return send({error:'没有可下载的源文件'},404);
      const info=await stat(file);if(!info.isFile()||info.size>8*1024*1024)return send({error:'源文件不存在或超过下载上限'},404);
      const bytes=await readFile(file);res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="source-'+id+'-'+kind+extname(file)+'"','X-Content-Type-Options':'nosniff','Cache-Control':'no-store'});return res.end(bytes);
     }catch{return send({error:'源文件不存在'},404);}
    }
    if(url.pathname==='/api/poses')return send(store.poses.list());
    const poseImage=url.pathname.match(/^\/api\/poses\/(\d+)\/image$/);
    if(poseImage){
     const parts=store.poses.image(Number(poseImage[1]))?.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/);
     if(!parts)return send({error:'图片不存在'},404);
     res.writeHead(200,{'Content-Type':parts[1],'X-Content-Type-Options':'nosniff','Cache-Control':'private, max-age=86400'});return res.end(Buffer.from(parts[2],'base64'));
    }
    const imageMatch=url.pathname.match(/^\/api\/(trash\/)?images\/(\d+)$/);
    if(imageMatch){
     const image=store[imageMatch[1]?'trashImage':'image'](Number(imageMatch[2])),parts=image?.match(/^data:(image\/(?:png|jpeg|webp|gif));base64,(.+)$/);
     if(!parts)return send({error:'图片不存在'},404);
     res.writeHead(200,{'Content-Type':parts[1],'X-Content-Type-Options':'nosniff','Cache-Control':'private, max-age=3600'});return res.end(Buffer.from(parts[2],'base64'));
    }
    if(url.pathname==='/api/body-parts')return send(bodyParts);
    if(url.pathname==='/api/categories') return send(categories.map(({id,label})=>({id,label})));
    if(url.pathname==='/api/batches')return send(store.batches());
    if(url.pathname==='/api/stats') return send(store.stats());
    if(url.pathname==='/api/taxonomy')return send(store[url.searchParams.get('view')==='groups'?'taxonomyGroups':'taxonomyStats']({gallery:url.searchParams.get('gallery')==='1',grouped:url.searchParams.get('grouped')==='1',provider:url.searchParams.get('provider')||'',favorite:url.searchParams.get('favorite')==='1'}));
    const paging=url.searchParams.has('limit')?{
     limit:Math.min(100,Math.max(1,Number.parseInt(url.searchParams.get('limit'),10)||40)),
     offset:Math.max(0,Number.parseInt(url.searchParams.get('offset'),10)||0),
    }:null;
    if(url.pathname==='/api/trash')return send(store.trashPage(paging?.offset,paging?.limit));
    if(['/api/gallery','/api/prompts','/api/fragments'].includes(url.pathname)){
     const filters=Object.fromEntries(['q','category','concept','part','polarity','provider','theme','sort','model','lora'].map(k=>[k,url.searchParams.get(k)||'']));
     if(filters.q.length>500)return send({error:'搜索内容最多 500 字'},400);
     if(url.pathname==='/api/fragments'){
      filters.favorite=url.searchParams.get('favorite')==='1';
      return send(paging?store.fragmentPage(filters,paging.offset,paging.limit):store.search(filters));
     }
     const gallery=url.pathname==='/api/gallery',rows=store.gallery(filters,gallery);
     const items=paging?rows.slice(paging.offset,paging.offset+paging.limit):rows;
     const output=gallery?items.map(({generation,...p})=>({...p,image_themes:imageThemes(p.source_kind,generation),image_resources:galleryResources(generation),generation:{base_model:generation.base_model}})):items;
     return send(paging?{items:output,total:rows.length}:output);
    }
    if(url.pathname==='/api/gallery/resources')return send(store.galleryResourceFacets(url.searchParams.get('provider')||''));
    if(url.pathname==='/api/image-themes')return send(store.imageThemes(url.searchParams.get('provider')||'',url.searchParams.get('gallery')==='1'));
    if(match?.[1]==='prompts'){const p=store.prompts({id:Number(match[2]),imageURLs:true})[0];return p?send({...p,fragments:store.promptDetail(p.id,{limit:2000}).fragments,image_info:store.imageInfo(p.id)}):send({error:'提示词不存在'},404);}
    const workflowMatch=url.pathname.match(/^\/api\/workflows\/(\d+)\/(workflow|prompt)$/);
    if(workflowMatch){
     const [,id,kind]=workflowMatch,workflow=store.workflow(Number(id),kind);
     if(!workflow)return send({error:'工作流不存在'},404);
     res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Content-Disposition':'attachment; filename="comfyui-'+id+'-'+kind+'.json"','X-Content-Type-Options':'nosniff','Cache-Control':'no-store'});return res.end(JSON.stringify(workflow,null,2));
    }
    if(url.pathname==='/api/export') return send({version:1,prompts:store.prompts({includeWorkflow:true}),fragments:store.search(),poses:store.poses.backup()});
   }
   if(req.method==='POST'||req.method==='PATCH'){
    let size=0;const chunks=[];const limit=['/api/import','/api/batches','/api/prompts'].includes(url.pathname)?32*1024*1024:8_000_000;
    for await(const chunk of req){const bytes=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);size+=bytes.length;if(size>limit)return send({error:'请求过大'},413);chunks.push(bytes);}
    const input=JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}');
    if(req.method==='POST'&&['/api/civitai/collection','/api/collection'].includes(url.pathname)){if(!collector)return send({error:'采集服务未启用'},503);try{return send(collector.start(input),202);}catch(e){return send({error:e.message},e.status||400);}}
    if(req.method==='POST'&&['/api/civitai/collection/cancel','/api/collection/cancel'].includes(url.pathname)){if(!collector)return send({error:'采集服务未启用'},503);try{collector.cancel(typeof input.id==='string'?input.id:undefined);return send(input.id?collector.list():collector.status());}catch(e){return send({error:e.message},e.status||400);}}
    if(req.method==='POST'&&url.pathname==='/api/civitai/inspect')return send(await civitai(input.url,input.includeImage===true));
    if(req.method==='POST'&&url.pathname==='/api/civitai/explain'){
     const ids=input.ids;
     if(!Array.isArray(ids)||!ids.length||ids.length>4||ids.some(id=>!Number.isSafeInteger(id)||id<1))return send({error:'每次可整理 1–4 个模型'},400);
     if(!ai.status().parser||typeof ai.describeModels!=='function')return send({error:'未配置 AI 解析服务'},503);
     try{
      const sources=await Promise.all([...new Set(ids)].map(id=>catalog.source(id))),notes={};
      for(const s of sources)notes[s.id]=store.modelNotes.get(s.id,s.hash);
      const missing=sources.filter(s=>!notes[s.id]);
      if(missing.length)(await ai.describeModels(missing)).forEach((note,i)=>{const s=missing[i];store.modelNotes.save(s.id,s.hash,note);notes[s.id]=note;});
      return send({notes});
     }catch(error){return send({error:error.status?error.message:'AI 整理失败，请稍后重试'},error.status||502);}
    }
    if(req.method==='POST'&&url.pathname==='/api/comfy/inspect')return send(inspectComfy(input));
    if(req.method==='POST'&&url.pathname==='/api/batches'){
     if(!batch)return send({error:'批处理服务未启用'},503);
     const id=store.createBatch(input.items);batch.kick();return send({id},202);
    }
    const retry=url.pathname.match(/^\/api\/batches\/(\d+)\/retry$/);
    if(req.method==='POST'&&retry){
     if(!batch)return send({error:'批处理服务未启用'},503);
     const count=store.retryBatch(Number(retry[1]));batch.kick();return send({count},202);
    }
    if(req.method==='POST'&&url.pathname==='/api/poses'){const r=store.poses.add(input);return send(r,r.duplicate?200:201);}
    if(req.method==='PATCH'&&pose){const ok=store.poses.update(Number(pose[1]),input);return send({ok},ok?200:404);}
    if(req.method==='POST'&&url.pathname==='/api/import'){const r=store.importBackup(input);indexer?.wake();return send(r,201);}
    if(req.method==='POST'&&url.pathname==='/api/compose/fuse'){
     if(!ai.status().parser||typeof ai.fuse!=='function')return send({error:'未配置 AI 解析服务'},503);
     try{return send(await ai.fuse(input.positive,input.intent??''));}catch{return send({error:'AI 融合失败或结果不符合分段格式；原稿未修改'},502);}
    }
    if(req.method==='POST'&&url.pathname==='/api/parse-preview')return send(await ai.parse(input.text));
    if(req.method==='POST'&&url.pathname==='/api/test-connection'){
     const state=ai.status(),results={parser:{ok:false,message:'解析 API 未配置'},embedding:{ok:false,message:'Embedding API 未配置'}};
     if(state.parser){try{const r=await ai.parse('柔和的侧光。');results.parser={ok:r.mode==='llm',message:r.mode==='llm'?'解析 API 测试成功':'解析 API 请求或结果校验失败'};}catch{results.parser.message='解析 API 请求失败';}}
     if(state.embedding){try{const [vector]=await ai.embed(['自然光人像摄影']);results.embedding={ok:true,message:'Embedding API 测试成功，向量维度 '+vector.length};}catch{results.embedding.message='Embedding API 请求失败';}}
     return send(results);
    }
    if(req.method==='POST'&&url.pathname==='/api/index'){
     const status=ai.status();
     if(!status.embedding)return send({error:'未配置向量模型'},400);
     if(indexer){
      if(indexer.status().running)return send({error:'索引任务正在执行，请稍后再试'},409);
      try{return send(await indexer.manual());}catch{return send({error:'向量索引生成失败，请检查模型配置或服务状态'},502);}
     }
     if(indexing)return send({error:'索引任务正在执行，请稍后再试'},409);
     indexing=true;
     try{
      const rows=store.pendingEmbeddings(status.indexKey,status.batchSize);
      if(!rows.length)return send({...store.indexStatus(status.indexKey),saved:0});
      const vectors=await ai.embed(rows.map(r=>r.text));
      const saved=store.saveEmbeddings(status.indexKey,rows,vectors);
      return send({...store.indexStatus(status.indexKey),saved});
     }catch{return send({error:'向量索引生成失败，请检查模型配置或服务状态'},502);}
     finally{indexing=false;}
    }
    const related=url.pathname.match(/^\/api\/prompts\/(\d+)\/related$/);
    if(req.method==='PATCH'&&related)return send(store.relate(Number(related[1]),input.canonical_id));
    if(req.method==='POST'&&url.pathname==='/api/similar'){
     const id=input.id??null;
     if(id!==null&&(!Number.isInteger(id)||id<1))return send({error:'记录 ID 无效'},400);
     const text=id===null?input.text:store.promptText(id);
     if(typeof text!=='string'||!text.trim()||text.length>30000)return send({error:'请输入有效的原始提示词'},400);
     const config=ai.status();let vector=null,centroids=new Map(),warning=null;
     if(input.semantic===true){
      if(!config.embedding)warning='未配置向量模型，仅使用文字与概念相似度。';
      else try{
       centroids=store.centroids(config.indexKey);
       if(!centroids.size)warning='没有完整的向量索引，仅使用文字与概念相似度。';
       else if(id!==null){vector=centroids.get(id)||null;if(!vector)warning='当前记录向量尚未完整建立，仅使用文字与概念相似度。';}
       else [vector]=await ai.embed([text]);
      }catch{warning='语义相似度计算失败，仅使用文字与概念相似度。';}
     }
     return send({items:store.similar(text,{id,vector,centroids}),mode:vector?'hybrid':'local',warning});
    }
    if(req.method==='POST'&&url.pathname==='/api/recommend'){
     const q=typeof input.q==='string'?input.q.trim():'';
     if(!q||q.length>500)return send({error:'请输入 1–500 字绘画需求'},400);
     const model=['structured','generic','sdxl','flux'].includes(input.model)?input.model:'generic';
     return send(composeFromLibrary(q,(query,category)=>store.search({q:query,category,polarity:'positive'}),{model}));
    }
    if(req.method==='POST'&&url.pathname==='/api/search'){
     const q=typeof input.q==='string'?input.q.trim():'';
     if(q.length>500)return send({error:'搜索内容最多 500 字'},400);
     const filters={concept:typeof input.concept==='string'?input.concept:'',category:typeof input.category==='string'?input.category:'',favorite:input.favorite===true,part:typeof input.part==='string'?input.part:'',polarity:typeof input.polarity==='string'?input.polarity:'',provider:typeof input.provider==='string'?input.provider:''};
     return send(await retrieveFragments(store,ai,{q,...filters}));
    }
    if(req.method==='POST'&&url.pathname==='/api/parse') return send(store.parse(String(input.text||'')));
    if(req.method==='POST'&&url.pathname==='/api/prompts'){
     // Direct clients without a preview receive an AI title in the same parsing request.
     if(!Array.isArray(input.fragments)&&!(typeof input.title==='string'&&input.title.trim())){
      const parsed=await ai.parse(input.text);
      const r=store.add({...input,fragments:parsed.fragments,generated_title:parsed.title});indexer?.wake();return send(r,201);
     }
     const r=store.add(input);indexer?.wake();return send(r,201);
    }
    if(req.method==='PATCH'&&match?.[1]==='fragments'){
     const id=Number(match[2]);
     if(Object.keys(input).length===1&&typeof input.favorite==='boolean')return send({ok:store.favorite(id,input.favorite)});
     const ok=store.updateFragment(id,input);if(ok)indexer?.wake();return send({ok},ok?200:404);
    }
   }
   if(req.method==='DELETE'&&pose)return send({ok:store.poses.remove(Number(pose[1]))});
   if(req.method==='DELETE'&&match?.[1]==='prompts')return send({ok:store.delete(Number(match[2]))});
   return send({error:'接口不存在'},404);
  }
  const file=url.pathname==='/'?resolve(root,'src/index.html'):resolve(root,'src',url.pathname.slice(1));
  if(!file.startsWith(resolve(root,'src')+'/')||!mime[extname(file)])return send({error:'Not found'},404);
  try{const bytes=await readFile(file);res.writeHead(200,{'Content-Type':mime[extname(file)],'X-Content-Type-Options':'nosniff'});res.end(bytes);}catch{return send({error:'Not found'},404);}
 }catch(e){return send({error:e.message||'请求失败'},400);}
};}
