(() => {
 const menu=document.querySelector('#menu');
 if(!menu)return;
 const parent=menu.closest('.header-inner');
 const close=()=>{parent.classList.remove('open');menu.setAttribute('aria-expanded','false')};
 menu.addEventListener('click',()=>{const isOpen=parent.classList.toggle('open');menu.setAttribute('aria-expanded',String(isOpen));});
 document.querySelectorAll('#primary a').forEach(a=>a.addEventListener('click',close));
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&parent.classList.contains('open')){close();menu.focus()}});
 document.addEventListener('click',e=>{if(!parent.contains(e.target))close()});
})();
