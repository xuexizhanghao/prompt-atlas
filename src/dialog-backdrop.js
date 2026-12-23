function outsideDialog(dialog,event){
 if(event.target!==dialog)return false;
 const {left,right,top,bottom}=dialog.getBoundingClientRect();
 return event.clientX<left||event.clientX>right||event.clientY<top||event.clientY>bottom;
}

for(const dialog of document.querySelectorAll('dialog')){
 let backdropPointer=null,backdropClick=false;
 function reset(){backdropPointer=null;backdropClick=false;}
 dialog.addEventListener('pointerdown',event=>{
  reset();
  if(event.isPrimary&&event.button===0&&outsideDialog(dialog,event))backdropPointer=event.pointerId;
 });
 dialog.addEventListener('pointerup',event=>{
  backdropClick=backdropPointer===event.pointerId&&outsideDialog(dialog,event);
  backdropPointer=null;
 });
 dialog.addEventListener('pointercancel',reset);
 dialog.addEventListener('close',reset);
 dialog.addEventListener('click',event=>{
  if(!backdropClick||event.detail===0||!outsideDialog(dialog,event)){reset();return;}
  reset();
  event.preventDefault();
  event.stopPropagation();
  if(dialog.dispatchEvent(new Event('cancel',{cancelable:true})))dialog.close();
 });
}
