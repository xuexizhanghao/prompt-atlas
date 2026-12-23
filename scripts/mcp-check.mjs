// Read-only check against a running local Prompt Atlas instance.
const endpoint=process.argv[2]||'http://localhost:8765/mcp';
const url=new URL(endpoint);
if(!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.protocol!=='http:'||url.username||url.password||url.pathname!=='/mcp')throw Error('仅支持本机 /mcp 服务地址');
const token=process.env.ATLAS_MCP_TOKEN||'';
let id=0;
async function rpc(method,params={},notification=false){
 const message={jsonrpc:'2.0',...(!notification?{id:++id}:{}),method,params};
 const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream',...(token?{Authorization:'Bearer '+token}:{}),...(method==='initialize'?{}:{'MCP-Protocol-Version':'2025-11-25'})},body:JSON.stringify(message),redirect:'error',signal:AbortSignal.timeout(10000)});
 if(notification&&r.status===202)return;
 if(!r.ok)throw Error('MCP HTTP '+r.status);
 const body=await r.json();if(body.error)throw Error(body.error.message);return body.result;
}
try{
 const initialized=await rpc('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'atlas-mcp-check',version:'1.0.0'}});
 await rpc('notifications/initialized',{},true);
 const list=await rpc('tools/list');
 const overview=await rpc('tools/call',{name:'library_overview',arguments:{}});
 if(overview.isError)throw Error('library_overview failed');
 console.log(JSON.stringify({server:initialized.serverInfo,protocol:initialized.protocolVersion,tools:list.tools.map(t=>t.name),stats:JSON.parse(overview.content[0].text).stats},null,2));
}catch(e){console.error('连接验证失败：'+e.message);process.exitCode=1;}
