export const sources=[
 {id:'civitai',label:'Civitai（C站）'},
 {id:'zzai',label:'ZZAI（真真）'},
 {id:'opennana',label:'OpenNana'},
 {id:'comfyui',label:'ComfyUI 本地'},
 {id:'manual',label:'手动添加'},
 {id:'example',label:'内置示例'},
 {id:'other',label:'其他来源'}
];
export function sourceKind(source='',format=''){
 let u;try{u=new URL(source);}catch{}
 if(u&&['http:','https:'].includes(u.protocol)){
  const host=u.hostname.toLowerCase();
  if(['civitai.com','www.civitai.com'].includes(host))return 'civitai';
  if(['opennana.com','www.opennana.com'].includes(host))return 'opennana';
  if(['zzai.app','www.zzai.app','openzhenzhen.com','www.openzhenzhen.com'].includes(host))return 'zzai';
  return 'other';
 }
 if(/^内置示例/.test(source)||format==='simulation'||/^simulation:\/\//.test(source))return 'example';
 if(/^ComfyUI\b/i.test(source)||format==='comfyui')return 'comfyui';
 if(!source.trim())return 'manual';
 return 'other';
}
export function sourceInfo(source,format){const id=sourceKind(source,format);return {source_kind:id,source_label:sources.find(x=>x.id===id).label};}
