import {icon} from './icons.js';
export const $=id=>document.getElementById(id);
export const el=(tag,props={},...children)=>{
 const n=document.createElement(tag);
 for(const [k,v] of Object.entries(props)){if(k==='class')n.className=v;else if(k.startsWith('on'))n.addEventListener(k.slice(2),v);else if(k==='text')n.textContent=v;else n.setAttribute(k,v);}
 for(const c of children.flat(Infinity))if(c!=null)n.append(c instanceof Node?c:document.createTextNode(c));
 return n;
};
export const btn=(text,fn,cls='',title='')=>el('button',{type:'button',class:cls,...(title?{title,'aria-label':title}:{}),onclick:fn},text);
export const iconBtn=(name,label,fn,cls='')=>el('button',{type:'button',class:'icon-btn '+cls,title:label,'aria-label':label,onclick:fn},icon(name));
export async function api(path,method='GET',data){
 const r=await fetch('/api/'+path,{method,headers:{'Content-Type':'application/json'},...(data!==undefined?{body:JSON.stringify(data)}:{})});
 const result=await r.json();if(!r.ok)throw Error(result.error||'请求失败');return result;
}
// 替换子节点并忽略空项；原生 replaceChildren 会把 null 显示成文字
export const fill=(node,...children)=>node.replaceChildren(...children.flat(Infinity).filter(c=>c!=null));
export async function fileData(file){if(!file)return null;if(file.size>5*1024*1024)throw Error('图片不能超过 5 MB');return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('图片读取失败'));reader.readAsDataURL(file);});}
