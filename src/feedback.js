import {el,btn,$} from './dom.js';

let timer;
// popover 会进入顶层，弹窗打开时提示也不会被遮住
export function toast(message,action){
 const node=$('toast');
 if(node.matches(':popover-open'))node.hidePopover();
 node.replaceChildren(el('span',{},message),...(action?[btn(action.label,()=>{node.hidePopover();action.run();},'small')]:[]));
 node.showPopover();
 clearTimeout(timer);timer=setTimeout(()=>node.matches(':popover-open')&&node.hidePopover(),action?6000:2800);
}
export async function copy(text){
 if(!text.trim())return toast('没有可复制的内容');
 try{await navigator.clipboard.writeText(text);toast('已复制到剪贴板');}catch{toast('复制失败，请手动选中文本复制');}
}
export function confirmDialog(message,{confirm='继续',danger=false}={}){
 return new Promise(resolve=>{
  const dialog=el('dialog',{class:'confirm','aria-label':'确认操作'},
   el('p',{},message),
   el('div',{class:'dialog-foot'},btn('取消',()=>dialog.close()),btn(confirm,()=>dialog.close('ok'),danger?'danger':'primary')));
  dialog.addEventListener('close',()=>{resolve(dialog.returnValue==='ok');setTimeout(()=>dialog.remove(),300);},{once:true});
  document.body.append(dialog);dialog.showModal();dialog.querySelector('.primary,.danger').focus();
 });
}
