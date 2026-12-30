// Derived thumbnails live only in this authenticated page. Originals remain private.
const brandPreviews=(()=>{
  const ext=a=>a.original_filename.split('.').pop().toLowerCase();
  const supported=a=>['pdf','ai','eps','jpg','jpeg','png','svg','webp','emb','dst'].includes(ext(a))||a.mime_type?.startsWith('image/');
  const key=a=>[state.userId,a.organization_id,a.id,a.file_path,a.size_bytes,a.category].join(':');
  const cache=new Map(),pending=new Map(),queue=[];
  let active=0,observer;
  function markup(a){
    const badge='<span class="bp-type">'+html(ext(a).toUpperCase())+'</span>';
    if(!supported(a))return '<div class="asset-preview bp-static">'+badge+html(a.library_category||a.category)+'</div>';
    return '<button type="button" class="asset-preview bp-open" data-asset-preview="'+html(a.id)+'" aria-label="Preview '+html(a.name)+'">'+badge+'<span class="bp-note">Loading preview…</span></button>';
  }
  const downloads=new Map();
  function original(a){
    const id=key(a);
    if(!downloads.has(id))downloads.set(id,fetchOriginal(a).finally(()=>downloads.delete(id)));
    return downloads.get(id);
  }
  async function fetchOriginal(a){
    const {data,error}=await sb.storage.from('brand-library').download(a.file_path);
    if(error)throw error;
    return data;
  }
  async function openSource(a,blob){
    const format=ext(a);
    if(['pdf','ai'].includes(format)){
      const pdf=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@5.6.205/build/pdf.min.mjs');
      pdf.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@5.6.205/build/pdf.worker.min.mjs';
      const task=pdf.getDocument({data:await blob.arrayBuffer(),isEvalSupported:false,maxImageSize:24000000});
      task.onPassword=()=>task.destroy();
      let doc;
      try{doc=await task.promise;}catch(e){await task.destroy();throw e;}
      return {count:doc.numPages,close:()=>task.destroy(),async page(number,side){
        const page=await doc.getPage(number),box=page.getViewport({scale:1});
        const viewport=page.getViewport({scale:side/Math.max(box.width,box.height)});
        const canvas=document.createElement('canvas');
        canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
        await page.render({canvasContext:canvas.getContext('2d'),viewport,background:'rgba(0,0,0,0)'}).promise;
        page.cleanup();return canvas;
      }};
    }
    if(['emb','dst','eps'].includes(format)){
      const bytes=new Uint8Array(await blob.arrayBuffer());
      if(format==='emb')blob=await previewFormats.emb(bytes);
      else return {count:1,page:(_,side)=>previewFormats[format](bytes,side)};
    }
    const mime={svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp'}[format];
    const url=URL.createObjectURL(mime?blob.slice(0,blob.size,mime):blob),image=new Image();
    try{image.src=url;await image.decode();}finally{URL.revokeObjectURL(url);}
    return {count:1,page(_,side){
      const canvas=document.createElement('canvas');
      const scale=side/Math.max(image.naturalWidth,image.naturalHeight);
      canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
      canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
      canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
      return canvas;
    }};
  }
  const showGrid=a=>!['pdf','ai','eps','dst'].includes(ext(a))||['logo','icon'].includes(a.category);
  function thumbnail(c,trim){
    const w=c.width,h=c.height,d=c.getContext('2d').getImageData(0,0,w,h).data;
    let x0=w,y0=h,x1=-1,y1=-1,transparent=false,ink=0,light=0;
    for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i+=4){
      if(d[i+3]<16){transparent=true;continue;}
      ink++;
      if((d[i]*299+d[i+1]*587+d[i+2]*114)>200000)light++;
      if(!trim||Math.min(d[i],d[i+1],d[i+2])>247&&d[3]===255)continue;
      x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
    }
    if(trim&&x1>x0&&y1>y0){
      const crop=document.createElement('canvas');
      crop.width=x1-x0+1;crop.height=y1-y0+1;
      crop.getContext('2d').drawImage(c,-x0,-y0);c=crop;
    }
    return {src:c.toDataURL('image/webp',.94),aspect:c.width/c.height,transparent,empty:!ink,darkSurface:transparent&&light>ink*.76};
  }
  function pump(){
    while(active<2&&queue.length){
      active++;
      const job=queue.shift();
      job().finally(()=>{active--;pump();});
    }
  }
  function request(a,blob){
    const id=key(a);
    if(cache.has(id))return Promise.resolve(cache.get(id));
    if(pending.has(id))return pending.get(id);
    const result=new Promise((resolve,reject)=>queue.push(async()=>{
      try{
        const source=await openSource(a,blob||await original(a));
        try{
          const tile=thumbnail(await source.page(1,768),['logo','icon'].includes(a.category));
          cache.set(id,tile);
          if(cache.size>96)cache.delete(cache.keys().next().value);
          resolve(tile);
        }finally{await source.close?.();}
      }catch(e){reject(e);}finally{pending.delete(id);}
    }));
    pending.set(id,result);pump();return result;
  }
  function warm(a,file){
    if(supported(a)&&queue.length<4)request(a,file).catch(()=>{});
  }
  async function paint(target){
    const a=state.brandAssets.find(item=>item.id===target.dataset.assetPreview);
    if(!a)return;
    try{
      const tile=await request(a);
      if(!target.isConnected)return;
      const image=new Image();image.alt='';image.src=tile.src;
      target.classList.toggle('bp-grid',tile.transparent&&showGrid(a));
      target.querySelector('.bp-note').replaceWith(image);
      if(ext(a)==='dst')target.querySelector('.bp-type').textContent='DST · Stitch layout';
    }catch{
      const note=target.querySelector('.bp-note');
      if(note)note.textContent='Preview unavailable · Try opening';
    }
  }
  function hydrate(){
    observer?.disconnect();
    observer=new IntersectionObserver(entries=>{
      for(const entry of entries)if(entry.isIntersecting){
        observer.unobserve(entry.target);paint(entry.target);
      }
    },{rootMargin:'350px'});
    document.querySelectorAll('.bp-open').forEach(el=>observer.observe(el));
  }
  async function view(a){
    const dlg=document.createElement('dialog');
    const hint={dst:'Stitch layout only. Thread colors are not shown.',emb:'Embedded design image',eps:'Embedded EPS preview'}[ext(a)];
    dlg.className='bp-dialog';dlg.setAttribute('aria-labelledby','bp-title');
    dlg.innerHTML='<header><div><strong id="bp-title">'+html(a.name)+'</strong><small>'+html(hint||a.original_filename)+'</small></div><button aria-label="Close preview" data-do="close">×</button></header>'+
      '<div class="bp-stage" tabindex="0" aria-label="Artwork" role="region"><p role="status">Opening artwork…</p></div>'+
      '<footer><div class="bp-pages" hidden><button data-do="prev" aria-label="Previous page">‹</button><span aria-live="polite"></span><button data-do="next" aria-label="Next page">›</button></div>'+
      '<div class="bp-zoom"><button data-do="out" aria-label="Zoom out">−</button><span></span><button data-do="in" aria-label="Zoom in">+</button><button data-do="fit">Fit</button></div><button class="btn" data-do="download">Download</button></footer>';
    const $=s=>dlg.querySelector(s),stage=$('.bp-stage');
    document.body.append(dlg);dlg.showModal();
    let source,page=1,zoom=1,busy=true,canvas;
    const resize=new ResizeObserver(()=>fit());
    resize.observe(stage);
    function fit(){
      if(!canvas)return;
      const scale=Math.min((stage.clientWidth-32)/canvas.width,(stage.clientHeight-32)/canvas.height)*zoom;
      canvas.style.width=Math.max(1,Math.floor(canvas.width*scale))+'px';
      canvas.style.height=Math.max(1,Math.floor(canvas.height*scale))+'px';
      $('.bp-zoom span').textContent=Math.round(zoom*100)+'%';
      $('[data-do=out]').disabled=zoom<=1;
      $('[data-do=in]').disabled=zoom>=5;
    }
    async function draw(){
      busy=true;canvas=null;zoom=1;
      stage.innerHTML='<p role="status">Opening artwork…</p>';
      $('.bp-pages').hidden=source.count===1;
      $('.bp-pages span').textContent=page+' / '+source.count;
      $('[data-do=prev]').disabled=page===1;
      $('[data-do=next]').disabled=page===source.count;
      try{
        const next=await source.page(page,Math.min(3000,Math.max(1600,2*stage.clientWidth)));
        if(!dlg.open)return;
        canvas=next;canvas.className=showGrid(a)?'bp-grid':'';canvas.setAttribute('aria-label',a.name+' page '+page);
        stage.replaceChildren(canvas);fit();stage.scrollTo(0,0);
      }catch{stage.textContent='This page couldn’t be displayed. Download the original to view it.';}
      finally{busy=false;}
    }
    dlg.onclose=()=>{resize.disconnect();source?.close?.();dlg.remove();};
    dlg.onclick=async e=>{
      const action=e.target.closest('button')?.dataset.do;
      if(action==='close')return dlg.close();
      if(action==='download'){
        try{await downloadBrandAsset(a.id);}catch{alert('Could not download. Try again.');}
        return;
      }
      if(busy)return;
      if(action==='prev'||action==='next'){page+=action==='prev'?-1:1;return draw();}
      if(canvas&&['in','out','fit'].includes(action)){
        const old=zoom;
        zoom=action==='fit'?1:Math.min(5,Math.max(1,zoom+(action==='in'?.5:-.5)));
        const cx=(stage.scrollLeft+stage.clientWidth/2)/stage.scrollWidth;
        const cy=(stage.scrollTop+stage.clientHeight/2)/stage.scrollHeight;
        fit();
        if(old!==zoom)stage.scrollTo(cx*stage.scrollWidth-stage.clientWidth/2,cy*stage.scrollHeight-stage.clientHeight/2);
      }
    };
    try{
      source=await openSource(a,await original(a));
      if(!dlg.open)return source.close?.();
      await draw();
    }catch{stage.textContent='No compatible preview. Download the original to open it.';$('.bp-zoom').hidden=true;}
  }
  content.addEventListener('click',e=>{
    const target=e.target.closest('.bp-open');
    if(!target)return;
    const a=state.brandAssets.find(item=>item.id===target.dataset.assetPreview);
    if(a)view(a);
  });
  async function workspaceLogo(asset,file){
    const tile=await request(asset,file);
    if(tile.empty)throw Error('Empty logo');
    return tile;
  }
  return {markup,hydrate,warm,openSource,original,workspaceLogo,request};
})();
