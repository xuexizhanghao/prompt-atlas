// 首次绘制前同步执行，避免主题闪烁
(()=>{let t=null;try{t=localStorage.getItem('atlas-theme');}catch{}document.documentElement.dataset.theme=t||(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light');})();
