import {icon} from './icons.js';
const system=matchMedia('(prefers-color-scheme:dark)');
const stored=()=>{try{return localStorage.getItem('atlas-theme');}catch{return null;}};
const current=()=>document.documentElement.dataset.theme;
function paint(button){
 const dark=current()==='dark';
 button.replaceChildren(icon(dark?'sun':'moon'),dark?'浅色':'深色');
 button.setAttribute('aria-label',dark?'切换到浅色主题':'切换到深色主题');
}
export function initTheme(button){
 paint(button);
 button.addEventListener('click',()=>{
  const next=current()==='dark'?'light':'dark';
  document.documentElement.dataset.theme=next;
  try{localStorage.setItem('atlas-theme',next);}catch{}
  paint(button);
 });
 system.addEventListener('change',e=>{if(!stored()){document.documentElement.dataset.theme=e.matches?'dark':'light';paint(button);}});
}
