// 动效只用 transform / opacity；系统要求减弱动态时全部跳过。
const quiet=()=>matchMedia('(prefers-reduced-motion:reduce)').matches||document.hidden;
const ease='cubic-bezier(.16,1,.3,1)';

// 片段从列表飞入工作台（窄屏时飞向浮动按钮）
export function flyTo(source,target,text){
 if(quiet()||!source||!target)return;
 const a=source.getBoundingClientRect(),b=target.getBoundingClientRect();
 if(!b.width)return;
 const chip=document.createElement('div');
 chip.className='fly-chip';chip.textContent=text.slice(0,18);chip.setAttribute('aria-hidden','true');
 chip.style.left=a.left+'px';chip.style.top=a.top+'px';
 document.body.append(chip);
 const dx=b.left+b.width/2-a.left-chip.offsetWidth/2,dy=b.top+b.height/2-a.top-chip.offsetHeight/2;
 chip.animate([
  {transform:'none',opacity:1},
  {transform:`translate(${dx*.55}px,${dy*.55-36}px) scale(.95)`,opacity:1,offset:.55},
  {transform:`translate(${dx}px,${dy}px) scale(.45)`,opacity:0}
 ],{duration:460,easing:'cubic-bezier(.4,0,.2,1)'}).finished.catch(()=>{}).finally(()=>chip.remove());
}
export function bump(node){if(!quiet())node.animate([{transform:'scale(1)'},{transform:'scale(1.35)'},{transform:'scale(1)'}],{duration:320,easing:ease});}
export function glow(node){if(!quiet())node.animate([{opacity:.45},{opacity:1}],{duration:320,easing:'ease-out'});}

// 列表重排：记录旧位置，更新后从旧位置滑到新位置，新增项淡入
export function flip(container,update,animateNew=true){
 const before=new Map([...container.children].filter(n=>n.dataset.key).map(n=>[n.dataset.key,n.getBoundingClientRect().top]));
 update();
 if(quiet())return;
 for(const node of container.children){
  if(!node.dataset.key)continue;
  const old=before.get(node.dataset.key);
  if(old===undefined){if(animateNew)node.animate([{opacity:0,transform:'translateY(10px)'},{opacity:1,transform:'none'}],{duration:280,easing:ease});continue;}
  const delta=old-node.getBoundingClientRect().top;
  if(delta)node.animate([{transform:`translateY(${delta}px)`},{transform:'none'}],{duration:280,easing:ease});
 }
}
export function leave(node){
 if(quiet()){node.remove();return Promise.resolve();}
 return node.animate([{opacity:1,transform:'none'},{opacity:0,transform:'scale(.96)'}],{duration:160,easing:'ease-in',fill:'forwards'}).finished.catch(()=>{}).then(()=>node.remove());
}
// 图片从缩略图展开为详情大图
export function morph(from,update,findTarget){
 if(quiet()||!from||!document.startViewTransition){update();return;}
 from.style.viewTransitionName='hero';document.documentElement.classList.add('is-morphing');
 let target;
 const t=document.startViewTransition(()=>{from.style.viewTransitionName='';update();target=findTarget();if(target)target.style.viewTransitionName='hero';});
 t.ready.catch(()=>{});
 t.finished.catch(()=>{}).finally(()=>{if(target)target.style.viewTransitionName='';document.documentElement.classList.remove('is-morphing');});
}
