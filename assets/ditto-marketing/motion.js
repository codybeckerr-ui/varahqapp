const photos=document.querySelectorAll('.scene>img,.panel img');
function frame(){for(const img of photos){const r=img.parentElement.getBoundingClientRect();img.style.setProperty('--z',matchMedia('(prefers-reduced-motion:reduce)').matches?1:1+Math.min(.2,Math.max(0,-r.top/innerHeight)*.27))}}
addEventListener('scroll',frame,{passive:true});frame();
