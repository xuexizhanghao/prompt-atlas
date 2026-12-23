// 线性图标，24 × 24 网格。只收录界面用到的图形。
const paths={
 library:'M4 5h16M4 10h16M4 15h10M4 20h7',
 gallery:'M4 4h16v16H4zM4 16l5-5 4 4 3-3 4 4M15.5 8.5h.01',
 prompts:'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5',
 pose:'M12 3a2 2 0 100 4 2 2 0 000-4zM12 9v6M5 8l7 2 7-3M12 15l-4 6M12 15l5 5',
 star:'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1.1 5.9L12 16.9l-5.3 2.8 1.1-5.9L3.5 9.7l5.9-.8z',
 trash:'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
 globe:'M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
 external:'M9 5h10v10M19 5L6 18',
 search:'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l5 5',
 close:'M6 6l12 12M18 6L6 18',
 plus:'M12 5v14M5 12h14',
 check:'M5 12.5l4.5 4.5L19 7.5',
 edit:'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
 copy:'M9 9h11v11H9zM5 15H4V4h11v1',
 chevron:'M9 5l7 7-7 7',
 left:'M15 5l-7 7 7 7',
 up:'M12 19V5M6 11l6-6 6 6',
 down:'M12 5v14M6 13l6 6 6-6',
 menu:'M4 7h16M4 12h16M4 17h16',
 plug:'M9 3v5M15 3v5M6 8h12v3a6 6 0 01-12 0zM12 17v4',
 export:'M12 15V4M8 8l4-4 4 4M4 15v5h16v-5',
 import:'M12 4v11M8 11l4 4 4-4M4 15v5h16v-5',
 sun:'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5',
 moon:'M20 14.5A8.5 8.5 0 019.5 4 8.5 8.5 0 1020 14.5z',
 sliders:'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
 layers:'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
 similar:'M4 4h10v10H4zM10 10h10v10H10z'
};
const NS='http://www.w3.org/2000/svg';
export function icon(name){
 const svg=document.createElementNS(NS,'svg'),path=document.createElementNS(NS,'path');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class','icon');svg.setAttribute('aria-hidden','true');
 path.setAttribute('d',paths[name]);svg.append(path);return svg;
}
// 静态 HTML 用 data-icon="名称" 占位
export function hydrateIcons(root=document){for(const node of root.querySelectorAll('[data-icon]'))node.prepend(icon(node.dataset.icon));}
