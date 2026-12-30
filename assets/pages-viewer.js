function showPages(box,images){
  let index=0;
  box.innerHTML='<div class="st-stack"><div class="st-paper"><img></div><div class="st-buttons"><button type="button">Previous</button><small aria-live="polite"></small><button type="button">Next</button><button type="button">Zoom in</button></div></div>';
  const [prev,next,zoom]=box.querySelectorAll('button');
  const img=box.querySelector('img');
  function draw(){
    img.alt='Proof page '+(index+1);img.src=images[index];
    box.querySelector('small').textContent=(index+1)+' of '+images.length;
    prev.disabled=index===0;next.disabled=index===images.length-1;
    img.parentNode.scrollTop=0;
  }
  if(images.length===1){prev.remove();next.remove();}
  prev.onclick=()=>{index--;draw();};next.onclick=()=>{index++;draw();};
  zoom.onclick=()=>{zoom.textContent=img.parentNode.classList.toggle('zoom')?'Fit page':'Zoom in';};
  draw();
}
