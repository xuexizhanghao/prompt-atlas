import {$} from './dom.js';
const narrow={nav:matchMedia('(max-width:860px)'),composer:matchMedia('(max-width:1220px)')};
const panels={nav:'sidebar',composer:'composer'};
let opener=null;
const active=()=>document.body.dataset.drawer||'';
function sync(){
 const open=active();
 for(const [name,id] of Object.entries(panels))$(id).inert=narrow[name].matches?open!==name:Boolean(open);
 $('main').inert=Boolean(open);$('openComposer').inert=Boolean(open);
}
export function closeDrawer(){
 if(!active())return;
 delete document.body.dataset.drawer;sync();opener?.focus({preventScroll:true});opener=null;
}
function openDrawer(name){
 if(!narrow[name].matches)return;
 opener=document.activeElement;document.body.dataset.drawer=name;sync();
 $(panels[name]).querySelector('button,a,textarea')?.focus({preventScroll:true});
}
export const composerIsDrawer=()=>narrow.composer.matches;
export function initLayout(){
 $('openNav').onclick=()=>openDrawer('nav');$('openComposer').onclick=()=>openDrawer('composer');
 $('scrim').onclick=$('closeComposer').onclick=closeDrawer;
 for(const query of Object.values(narrow))query.addEventListener('change',()=>{delete document.body.dataset.drawer;opener=null;sync();});
 sync();
 // 工具栏吸顶后才显示分割线
 new IntersectionObserver(([entry])=>$('toolbar').classList.toggle('is-stuck',!entry.isIntersecting)).observe($('toolbarSentinel'));
 document.addEventListener('keydown',event=>{
  if(document.querySelector('dialog[open]'))return;
  if(event.key==='Escape'&&active()){closeDrawer();return;}
  const typing=event.target.closest?.('input,textarea,select,[contenteditable]');
  if(event.key==='/'&&!typing&&!event.metaKey&&!event.ctrlKey&&!$('searchbox').hidden){event.preventDefault();$('query').focus();$('query').select();}
 });
 const pop=$('searchTools'),trigger=$('openSearchTools');
 pop.addEventListener('toggle',event=>{
  if(event.newState!=='open')return;
  const box=trigger.getBoundingClientRect();
  pop.style.top=Math.min(box.bottom+6,innerHeight-pop.offsetHeight-12)+'px';pop.style.left=Math.max(12,box.right-pop.offsetWidth)+'px';
 });
}
