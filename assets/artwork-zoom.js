/* Store the visible center in page space so reopening the editor preserves the view. */
customElements.define('artwork-zoom',class extends HTMLElement{
  connectedCallback(){
    queueMicrotask(()=>{if(this.isConnected&&!this.viewport)this.mount();});
  }
  disconnectedCallback(){
    clearTimeout(this.timer);
    this.ticket++;
  }
  mount(){
    const stage=this.firstElementChild,img=stage.querySelector('img');
    const page=Number(this.getAttribute('page')),proof=this.hasAttribute('proof');
    const editable=this.hasAttribute('editable'),info=workflow.pages[page];
    const key=(proof?'sample':'master')+page;
    const views=workflow.zoomViews??=new Map();
    const view={scale:1,x:.5,y:.5,...views.get(key)};
    this.ticket=0;
    this.insertAdjacentHTML('afterbegin',`<div class="zoom-tools" role="group" aria-label="Artwork zoom">
      <button type="button" data-zoom="out" aria-label="Zoom out">−</button>
      <output aria-live="polite"></output>
      <button type="button" data-zoom="in" aria-label="Zoom in">+</button>
      <button type="button" data-zoom="fit" aria-label="Fit entire page">Fit</button>
      ${editable?'<button type="button" data-zoom="pan" aria-pressed="false" title="Drag the artwork instead of editing boxes">Pan</button>':''}
    </div><div class="zoom-window" tabindex="0" role="region" aria-label="Artwork preview. Use plus and minus to zoom, arrow keys to pan, zero to fit."></div>`);
    const frame=this.viewport=this.querySelector('.zoom-window'),bar=this.querySelector('.zoom-tools');
    frame.append(stage);
    if(this.closest('.box-editor')){
      const preview=document.querySelector('.guide-paper artwork-zoom');
      if(preview&&preview.getAttribute('page')===String(page)){
        const dialog=this.closest('dialog');
        dialog.addEventListener('close',()=>preview.restoreView?.(),{once:true});
      }
    }
    stage.classList.add('zoom-sheet');
    img.draggable=false;
    const aspect=()=>{
      const ratio=!proof&&info?info.width/info.height:img.naturalWidth/img.naturalHeight;
      if(ratio>0)this.style.setProperty('--sheet-ratio',ratio);
    };
    aspect();img.addEventListener('load',aspect,{once:true});
    const button=name=>bar.querySelector('[data-zoom="'+name+'"]');
    const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
    let pan=false,detail;
    function coords(e){
      const r=frame.getBoundingClientRect();
      return {x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height};
    }
    const sharpen=()=>{
      clearTimeout(this.timer);
      const ticket=++this.ticket;
      if(proof||view.scale===1||!info){
        detail?.remove();detail=null;return;
      }
      const span=1/view.scale;
      const region=[Math.max(0,view.x-span/2),Math.max(0,view.y-span/2),span,span];
      this.timer=setTimeout(async()=>{
        if(!this.isConnected)return;
        try{
          const result=await templateRequest('master_page',{page,region});
          if(ticket!==this.ticket||!this.isConnected||!result.detail)return;
          const tile=new Image();
          tile.alt='';tile.className='zoom-detail';tile.draggable=false;
          const [x,y,w,h]=result.bounds.map(v=>v*100+'%');
          Object.assign(tile.style,{left:x,top:y,width:w,height:h});
          tile.src='data:image/jpeg;base64,'+result.detail;
          await tile.decode();
          if(ticket!==this.ticket||!this.isConnected)return;
          detail?.remove();detail=tile;img.after(tile);
        }catch{/* Low-resolution artwork remains visible on slow or unavailable connections. */}
      },220);
    };
    const render=()=>{
      const z=view.scale,limit=.5/z;
      view.x=clamp(view.x,limit,1-limit);view.y=clamp(view.y,limit,1-limit);
      views.set(key,{...view});
      stage.style.width=stage.style.height=z*100+'%';
      stage.style.left=(.5-view.x*z)*100+'%';
      stage.style.top=(.5-view.y*z)*100+'%';
      const label=Math.round(z*100)+'%';
      if(bar.querySelector('output').textContent!==label)bar.querySelector('output').textContent=label;
      button('out').disabled=z===1;button('in').disabled=z===8;
      if(z===1)pan=false;
      if(editable){
        button('pan').disabled=z===1;
        button('pan').setAttribute('aria-pressed',String(pan));
      }
      frame.classList.toggle('panning',z>1&&(!editable||pan));
      frame.classList.toggle('magnified',z>1);
      sharpen();
    };
    this.restoreView=()=>{Object.assign(view,views.get(key));render();};
    const zoom=(value,at={x:.5,y:.5})=>{
      const next=clamp(value,1,8);
      view.x+=(at.x-.5)*(1/view.scale-1/next);
      view.y+=(at.y-.5)*(1/view.scale-1/next);
      view.scale=next;render();
    };
    function step(action,at){
      if(action==='pan'){pan=!pan;render();return;}
      const stops=[1,1.25,1.5,2,3,4,6,8];
      zoom(action==='fit'?1:action==='in'?stops.find(n=>n>view.scale)??8:stops.reverse().find(n=>n<view.scale)??1,at);
    }
    bar.onclick=e=>{if(e.target.dataset.zoom)step(e.target.dataset.zoom);};
    frame.addEventListener('wheel',e=>{
      if(!e.altKey||e.ctrlKey||e.metaKey||!e.deltaY||pointers.size)return;
      e.preventDefault();
      step(e.deltaY<0?'in':'out',coords(e));
    },{passive:false});
    frame.title='Alt + scroll to zoom at the pointer';
    frame.onkeydown=e=>{
      if(e.target!==frame)return;
      const action={'+':'in','=':'in','-':'out','0':'fit'}[e.key];
      const vector={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
      if(e.ctrlKey||e.metaKey||(!action&&!vector))return;
      e.preventDefault();
      if(action)return step(action);
      view.x+=vector[0]*.08/view.scale;view.y+=vector[1]*.08/view.scale;render();
    };
    const pointers=new Map();
    let sliding=false,pinch=null;
    const pair=()=>{
      const [a,b]=[...pointers.values()],r=frame.getBoundingClientRect();
      return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.max(1,Math.hypot((a.x-b.x)*r.width,(a.y-b.y)*r.height))};
    };
    frame.addEventListener('pointerdown',e=>{
      if(e.button!==0)return;
      if(!pointers.size&&view.scale===1&&!editable&&e.pointerType==='mouse')return;
      pointers.set(e.pointerId,coords(e));
      if(pointers.size===2){
        stage.dispatchEvent(new PointerEvent('pointercancel',{bubbles:true}));
        pinch=pair();sliding=true;
        for(const id of pointers.keys())frame.setPointerCapture(id);
      }else if(pointers.size===1){
        sliding=view.scale>1&&(!editable||pan);
        if(!sliding)return;
        frame.setPointerCapture(e.pointerId);
      }
      e.preventDefault();e.stopPropagation();
    },true);
    frame.addEventListener('pointermove',e=>{
      const prev=pointers.get(e.pointerId);
      if(!prev)return;
      const now=coords(e);pointers.set(e.pointerId,now);
      if(!sliding)return;
      e.stopPropagation();
      if(pinch&&pointers.size===2){
        const next=pair();
        view.x+=(pinch.x-next.x)/view.scale;view.y+=(pinch.y-next.y)/view.scale;
        zoom(view.scale*next.d/pinch.d,next);pinch=next;
      }else if(pointers.size===1){
        view.x+=(prev.x-now.x)/view.scale;view.y+=(prev.y-now.y)/view.scale;render();
      }
    },true);
    const end=e=>{
      if(e.type==="lostpointercapture"&&e.target!==frame&&sliding)return;
      if(!pointers.delete(e.pointerId))return;
      if(sliding)e.stopPropagation();
      if(pointers.size<2)pinch=null;
      if(!pointers.size)sliding=false;
    };
    for(const type of ['pointerup','pointercancel','lostpointercapture'])frame.addEventListener(type,end,true);
    render();
  }
});
