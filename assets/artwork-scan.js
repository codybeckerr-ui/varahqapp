// Page-scoped, read-only review. No suggestions are passed to save or publish.
window.artworkScan = (() => {
  let current;
  async function faces(data, size) {
    const worker=new Worker('./assets/portrait-worker.js');
    try {
    function detect(canvas){
      return new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('Portrait model timed out')),20000);
        worker.onmessage=({data})=>{clearTimeout(timer);data.error?reject(Error(data.error)):resolve(data);};
        worker.onerror=()=>{clearTimeout(timer);reject(Error('Worker unavailable'));};
        const {width,height}=canvas;
        const pixels=new Uint8Array(canvas.getContext('2d').getImageData(0,0,width,height).data.buffer);
        worker.postMessage({width,height,pixels},[pixels.buffer]);
      });
    }
    const img = new Image();
    img.src='data:image/png;base64,'+data.preview;
    await img.decode();
    const w=size.width,h=size.height, canvas=document.createElement('canvas');
    const ctx=canvas.getContext('2d'), found=[];
    const crops=[[0,0,w,h],...data.images.slice(0,8)];
    // Overlapping windows also cover portraits flattened into the background.
    if (!data.images.length) for (const x of [0,.4]) for (const y of [0,.4]) crops.push([x*w,y*h,(x+.6)*w,(y+.6)*h]);
    for (const [x,y,r,b] of crops) {
      const width=r-x,height=b-y, scale=400/Math.max(width,height);
      canvas.width=Math.max(1,Math.round(width*scale));
      canvas.height=Math.max(1,Math.round(height*scale));
      ctx.drawImage(img,x/w*img.width,y/h*img.height,width/w*img.width,height/h*img.height,0,0,canvas.width,canvas.height);
      for (const q of await detect(canvas)) {
        const cx=x+(q.originX+q.width/2)/scale,cy=y+(q.originY+q.height/2)/scale;
        if (found.some(f=>Math.hypot(f.cx-cx,f.cy-cy)<q.width*.6/scale)) continue;
        const frame=data.images.find(([l,t,r,b])=>l<=cx&&cx<=r&&t<=cy&&cy<=b&&(r-l)/(b-t)<1.6);
        const a=q.width/scale;
        found.push({cx,cy,box:frame||[Math.max(0,cx-a),Math.max(0,cy-a),Math.min(w,cx+a),Math.min(h,cy+1.35*a)],
          text:frame?'Embedded portrait':'Estimated portrait crop',labels:['Possible headshot']});
      }
      await new Promise(resolve=>setTimeout(resolve,16));
    }
    return found;
    } finally {worker.terminate();}
  }
  function view() {
    const page=workflow.page||0;
    return '<section class="card"><h3>Artwork scan · Page '+(page+1)+'</h3>'+
      '<p class="muted">Review scanned or outlined text and possible headshots. These areas stay fixed until the master is prepared with editable layers. Font estimates compare the installed Open Sans styles only.</p>'+
      '<button type="button" class="btn outline" id="scanPage">Scan this page</button><div id="scanNotes" role="status"></div><div id="scanRows"></div></section>';
  }
  function paint() {
    const notes=document.getElementById('scanNotes'),rows=document.getElementById('scanRows');
    if (!notes || !current || current.template!==workflow.template || current.page!==(workflow.page||0)) return;
    document.getElementById('scanPage').disabled=current.busy;
    notes.textContent=current.message;
    rows.replaceChildren();
    for (const item of current.items) {
      const btn=document.createElement('button');
      btn.type='button';
      btn.className='btn outline';
      btn.style.cssText='display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin:8px 0';
      btn.title=btn.textContent=(item.labels.join(', ')||'Text')+' · '+item.text;
      btn.onclick=()=>{
        const canvas=document.getElementById('templateCanvas');
        if (!canvas) return;
        canvas.querySelector('.visualRegion')?.remove();
        const mark=document.createElement('div'),[x,y,r,b]=item.box;
        const size=workflow.pages[current.page];
        mark.className='visualRegion';
        mark.style.cssText='position:absolute;pointer-events:none;outline:3px solid var(--g);box-shadow:0 0 0 5px white;left:'+x/size.width*100+'%;top:'+y/size.height*100+'%;width:'+(r-x)/size.width*100+'%;height:'+(b-y)/size.height*100+'%';
        canvas.append(mark);
        mark.scrollIntoView({block:'center'});
      };
      rows.append(btn);
      const info=document.createElement('p');
      info.style.overflowWrap='anywhere';
      info.textContent=item.text+(item.font?' · Approximate style: '+item.font:'');
      rows.append(info);
    }
  }
  async function start() {
    const page=workflow.page||0, size=workflow.pages[page];
    if (!size || workflow.mode!=='builder') return;
    const task=current={template:workflow.template,page,busy:true,items:[],message:'Reading artwork…'};
    document.querySelector('.visualRegion')?.remove();
    paint();
    try {
      const data=await templateRequest('visual_scan',{page});
      if (current!==task) return;
      task.items=data.lines;
      task.message='Checking for portraits…';
      paint();
      let warning=data.warning||'';
      try {
        const photos=await faces(data,size);
        task.items=[...photos,...data.lines.filter(item=>item.labels.length || !photos.some(({box:[l,t,r,b]})=>{
          const [x,y,u,v]=item.box;
          return x>=l && u<=r && y>=t && v<=b;
        }))];
      }
      catch { warning+=' Portrait detection unavailable. Retry or review images manually.'; }
      task.message=task.items.length+' possible areas to review. '+warning;
    } catch (e) { task.message='Scan stopped. '+e.message; }
    finally { task.busy=false; paint(); }
  }
  content.addEventListener('click',e=>{if(e.target.closest('#scanPage'))start();});
  return {view,paint,start};
})();
