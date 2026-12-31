// The exported reader has no dependency on the workspace, network or session.
const flipbook=(()=>{
  function reader(){
    const $=id=>document.getElementById(id),book=$('book'),stage=$('stage');
    const pages=[...book.children],total=pages.length,seek=$('seek');
    let current=1,wide=false,zoom=1,turn=null;
    const two=()=>wide&&current>1&&current<total;
    const visible=()=>two()?[current,current+1]:[current];
    function fit(){
      const ratio=Number(book.dataset.ratio),count=two()?2:1;
      const h=Math.min(stage.clientHeight-20,(stage.clientWidth-20)/(count*ratio))*zoom;
      book.style.width=h*ratio*count+'px';book.style.height=h+'px';
    }
    function go(n,animate=true){
      if(turn)turn.cancel();
      const before=current,wasSpread=two();
      n=Math.min(total,Math.max(1,n));
      wide=stage.clientWidth>=760&&stage.clientWidth/stage.clientHeight>1.02;
      current=wide&&n>1?n-n%2:n;
      const range=visible();
      pages.forEach((p,i)=>p.hidden=!range.includes(i+1));
      zoom=1;fit();stage.scrollTo(0,0);
      $('zoom').textContent='＋';$('zoom').setAttribute('aria-label','Zoom in');
      $('prev').disabled=current===1;$('next').disabled=range.at(-1)===total;
      seek.value=current;$('number').value=current;
      $('count').textContent=(two()?'–'+(current+1):'')+' / '+total;
      $('position').textContent='Page '+range.join(' and ')+' of '+total;
      if(animate&&before!==current&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
        const forward=current>before;
        const page=pages[range[forward?0:range.length-1]-1];
        page.style.transformOrigin=forward?'right center':'left center';
        if(wasSpread&&two()){
          const leaf=document.createElement('div');leaf.className='leaf';
          const front=pages[before-1+(forward?1:0)].cloneNode(true),back=page.cloneNode(true);
          front.hidden=back.hidden=false;leaf.append(front,back);
          leaf.style.left=forward?'50%':'0';leaf.style.transformOrigin=forward?'left':'right';
          book.append(leaf);
          turn=leaf.animate([{transform:'rotateY(0)'},{transform:'rotateY('+(forward?-180:180)+'deg)'}],{duration:520,easing:'ease-in-out'});
          turn.oncancel=turn.onfinish=()=>leaf.remove();
        }else{
          turn=page.animate([{transform:'rotateY('+(forward?65:-65)+'deg)',opacity:.4},{transform:'rotateY(0deg)',opacity:1}],{duration:340,easing:'ease-out'});
        }
      }
    }
    function step(dir){
      if(dir<0&&current>1)go(current-1);
      if(dir>0&&visible().at(-1)<total)go(visible().at(-1)+1);
    }
    $('prev').onclick=()=>step(-1);$('next').onclick=()=>step(1);
    $('number').onchange=e=>go(Math.round(+e.target.value)||1);
    seek.oninput=e=>go(+e.target.value,false);
    $('zoom').onclick=()=>{
      zoom=zoom===1?2:1;fit();
      $('zoom').textContent=zoom===1?'＋':'−';
      $('zoom').setAttribute('aria-label',zoom===1?'Zoom in':'Fit pages');
      stage.scrollLeft=(stage.scrollWidth-stage.clientWidth)/2;
    };
    $('full').hidden=!document.fullscreenEnabled;
    $('full').onclick=async()=>{
      try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}
      catch{$('full').hidden=true;$('position').textContent='Full screen is unavailable in this browser.'}
    };
    document.onkeydown=e=>{
      if(e.target.tagName==='INPUT'||e.altKey||e.metaKey||e.ctrlKey)return;
      if(e.key==='ArrowLeft'||e.key==='ArrowRight')step(e.key==='ArrowLeft'?-1:1);
      if(e.key==='Home')go(1);if(e.key==='End')go(total);
    };
    let start;
    stage.addEventListener('touchstart',e=>{start=e.touches.length===1?e.touches[0]:null;},{passive:true});
    stage.addEventListener('touchend',e=>{
      if(!start||zoom!==1)return;
      const end=e.changedTouches[0],dx=end.clientX-start.clientX;
      if(Math.abs(dx)>44&&Math.abs(dx)>Math.abs(end.clientY-start.clientY)*1.4)step(dx<0?1:-1);
      start=null;
    });
    window.onresize=()=>go(current,false);
    go(1,false);
  }
  const css=`
    *{box-sizing:border-box} [hidden]{display:none!important}
    body{margin:0;height:100vh;height:100dvh;display:grid;grid-template-rows:auto 1fr auto;font:15px system-ui,sans-serif;background:#161c20;color:white}
    header,footer,nav{display:flex;align-items:center;gap:12px}
    header{padding:13px 3vw;background:var(--brand);color:var(--ink);border-bottom:4px solid var(--accent)}
    header img{width:auto;max-width:24vw;height:46px;object-fit:contain}
    header div{min-width:0;flex:1}b,small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    header b{font:600 clamp(18px,2vw,26px)/1.12 Georgia,serif;letter-spacing:-.02em}
    small{font-size:12px;margin-top:3px}em{font:700 11px system-ui;letter-spacing:.14em;border:1px solid currentColor;padding:5px 9px;border-radius:4px}
    main{overflow:auto;display:flex;min-height:0;background:radial-gradient(ellipse at center,#ffffff34,transparent 80%),linear-gradient(#131719bd,#131719ed),var(--brand)}
    #book{margin:auto;display:flex;flex:none;position:relative;perspective:2300px;box-shadow:0 14px 36px #0007,0 3px 6px #0006}
    article{flex:1;position:relative;background:white;min-width:0;display:grid;grid-template:1fr/1fr;overflow:hidden;color:#183029}
    article:after{content:'';position:absolute;inset:0;pointer-events:none;background:linear-gradient(90deg,#0002,transparent 3%,transparent 98%,#0001)}
    .leaf{position:absolute;top:0;width:50%;height:100%;transform-style:preserve-3d;pointer-events:none;z-index:2}
    .leaf article{position:absolute;inset:0;backface-visibility:hidden}
    .leaf article+article{transform:rotateY(180deg)}
    .columns,.quarters{grid-template-columns:repeat(2,1fr)}.rows,.quarters{grid-template-rows:repeat(2,1fr)}
    section{overflow:hidden;min-height:0;min-width:0;container-type:size;display:grid;place-items:center}
    section img{width:100%;height:100%;object-fit:contain;min-width:0;min-height:0}
    footer{padding:12px 3vw;background:#14191c;justify-content:center;gap:20px}
    button,input{font:inherit;color:inherit}button{cursor:pointer;border:1px solid #ffffff45;background:#ffffff0b;border-radius:50%;height:42px;width:42px;display:grid;place-items:center;font-size:21px}
    button:hover{background:#ffffff25}button:disabled{opacity:.3;cursor:default}
    input[type=number]{width:3.2em;padding:7px 2px;border:1px solid #ffffff40;border-radius:5px;background:#ffffff12;text-align:center;appearance:textfield}
    input::-webkit-inner-spin-button{appearance:none}#seek{width:clamp(120px,36vw,640px);accent-color:var(--accent);cursor:pointer}
    #count{white-space:nowrap;margin-left:4px;font-variant-numeric:tabular-nums}
    nav{gap:6px}.sr{position:absolute;clip-path:inset(50%);width:1px;height:1px}
    @media(max-width:680px){footer{flex-wrap:wrap;gap:8px;padding:6px 8px 12px}#seek{order:-1;flex-basis:96%;height:16px}header{padding:10px;gap:9px}header img{height:35px}nav{gap:3px}}
    @media(max-height:480px){header{padding:5px 12px}header img{height:32px}footer{padding:3px 8px}button{height:34px;width:34px}}
  `;
  const h=escapeHtml;
  function foreground(hex){
    const lum=hex.slice(1).match(/../g).reduce((sum,c,i)=>{
      const v=parseInt(c,16)/255;return sum+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
    },0);
    return lum>.18?'#101010':'white';
  }
  function build({title,subtitle,logo,brand,accent,draft,ratio,contents,demoCss}){
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <meta name="robots" content="noindex,nofollow"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
    <title>${h(title)} · ${h(subtitle)}</title><style>:root{--brand:${brand};--ink:${foreground(brand)};--accent:${accent}}${css}${demoCss}</style></head>
    <body><header>${logo?'<img alt="" src="'+logo+'">':''}<div><b>${h(title)}</b><small>${h(subtitle)}</small></div>${draft?'<em>DRAFT</em>':''}</header>
    <main id="stage"><div id="book" class="studio" data-ratio="${ratio}">${contents.join('')}</div></main>
    <footer><button id="prev" aria-label="Previous page">←</button><nav><input id="number" type="number" min="1" max="${contents.length}" aria-label="Jump to page"><span id="count"></span></nav>
    <button id="next" aria-label="Next page">→</button><input id="seek" type="range" min="1" max="${contents.length}" aria-label="Browse pages">
    <button id="zoom" aria-label="Zoom in">＋</button><button id="full" aria-label="Toggle fullscreen">⛶</button><span class="sr" id="position" aria-live="polite"></span></footer>
    <script>(${reader.toString()})();</script></body></html>`;
  }
  async function raster(file,filename,logo=false){
    const source=await brandPreviews.openSource({original_filename:filename},file);
    try{
      if(source.count!==1)throw Error('Use one page per placement.');
      const canvas=await source.page(1,logo?500:1800);
      if(logo)return canvas.toDataURL('image/png');
      const ctx=canvas.getContext('2d');ctx.globalCompositeOperation='destination-over';
      ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
      return canvas.toDataURL('image/jpeg',.91);
    }finally{await source.close?.()}
  }
  function demoStyles(){
    const sheet=[...document.styleSheets].find(s=>s.href?.includes('/assets/studio.css'));
    return [...(sheet?.cssRules||[])].filter(r=>/\.il-(print|cover|back|index|ad|style|mark|sky)/.test(r.selectorText||'')).map(r=>r.cssText).join('\n');
  }
  async function compose(pages,info,sample,workspace,folder,call,progress,check){
    const contents=[];
    let draft=false,demoCss='';
    for(const [i,page] of pages.entries()){
      check();progress(i+1);
      const tiles=[];
      for(const key of page.slots){
        check();
        const a=key&&info(key);
        if(!a)throw Error('Page '+(i+1)+' has a missing placement. Fill it before exporting.');
        if(a.demo!=null){
          demoCss ||= demoStyles();draft=true;
          tiles.push({html:sample(a.demo,pages)});continue;
        }
        let src;
        try{
          if(a.draft){
            draft=true;
            const placement=key.split(':')[1];
            const {data,error}=await sb.rpc('issue_drafts',{workspace,issue:folder,placement});
            if(error||!data?.[placement])throw Error('Draft unavailable. Refresh the issue.');
            src='data:image/jpeg;base64,'+data[placement].replace(/\s/g,'');
          }else if(a.ad){
            const bytes=await call('download',{ad:a.ad});
            if(!bytes)throw Error('Artwork unavailable.');
            src=await raster(new Blob([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))]),a.original_filename||a.filename);
          }else if(a.file_path){
            src=await raster(await brandPreviews.original(a),a.original_filename);
          }else throw Error('Choose available artwork before exporting.');
          const img=new Image();img.src=src;await img.decode();
          tiles.push({html:'<img alt="Page '+(i+1)+'" src="'+src+'">',w:img.naturalWidth,h:img.naturalHeight});
        }catch(e){throw Error('Page '+(i+1)+' · '+(e.message||'Could not read artwork.'))}
      }
      // Preserve unequal cropped rows when the original spread includes a mailing panel.
      let style='';
      if(page.mode==='rows'&&tiles.every(t=>t.w===tiles[0].w&&t.h)){
        const fraction=tiles[0].h/(tiles[0].h+tiles[1].h);
        if(fraction>.35&&fraction<.65)style=' style="grid-template-rows:'+fraction+'fr '+(1-fraction)+'fr"';
      }
      contents.push('<article hidden class="'+page.mode+' il-'+page.mode+'"'+style+'>'+tiles.map(t=>'<section class="il-slot">'+t.html+'</section>').join('')+'</article>');
    }
    return {draft,demoCss,contents};
  }
  function open({pages,info,sample,workspace,folder,board,call,modal,issueName,verify}){
    const publication=board.publications.find(p=>p.id===board.issues.find(i=>i.folder===folder)?.publication);
    const full=board.sizes.find(s=>s.folder===folder&&/full/i.test(s.name));
    const ratio=full?Number(full.width)/Number(full.height):8.5/11;
    const title=publication?.name||issueName||state.organization.name;
    const subtitle=issueName?.startsWith(title+' - ')?issueName.slice(title.length+3):issueName===title?state.organization.name:issueName;
    const form=modal('Create flipbook',`
      <p>${pages.length} pages in the current order. The reader works offline. Anyone with the downloaded file can view its pages.</p>
      <label>Publication name<input required name="publication" maxlength="100" value="${h(title)}"></label>
      <label>Issue title<input required name="subtitle" maxlength="120" value="${h(subtitle||'Current issue')}"></label>
      <label>Logo (optional PNG or JPG)<input name="logo" type="file" accept="image/png,image/jpeg"></label>
      <div class="mag-grid"><label>Header<input name="brand" type="color" value="${h(workspaceColors.effective(state.organization).primary)}"></label>
      <label>Accent<input name="accent" type="color" value="${h(workspaceColors.effective(state.organization).secondary)}"></label></div>
      <p role="status" aria-live="polite">Draft artwork stays labeled. Creating a flipbook does not publish or approve the issue.</p>
      <button type="button" class="st-primary" data-build-book>Preview flipbook</button>`);
    const dialog=form.closest('dialog'),buildButton=form.querySelector('[data-build-book]'),status=form.querySelector('[role=status]');
    const actor=state.userId;
    let cache,url;
    const check=()=>{if(!dialog.open||workspace!==state.organization?.id||state.userId!==actor)throw Error('Reopen the issue to continue.')};
    const clear=()=>{if(url)URL.revokeObjectURL(url);url=null};
    dialog.addEventListener('close',clear);
    buildButton.onclick=async()=>{
      if(!form.reportValidity())return;
      const values=Object.fromEntries(new FormData(form));
      if(!values.publication.trim()||!values.subtitle.trim()){status.textContent='Enter both titles.';return;}
      buildButton.disabled=true;
      try{
        check();await verify();
        let logo='';
        if(values.logo?.size){
          if(values.logo.size>5000000||!/[.](png|jpe?g)$/i.test(values.logo.name))throw Error('Use a PNG or JPG logo under 5 MB.');
          logo=await raster(values.logo,values.logo.name,true);
        }
        cache ||= await compose(pages,info,sample,workspace,folder,call,n=>status.textContent='Preparing page '+n+' of '+pages.length+'…',check);
        check();await verify();check();
        const html=build({...cache,title:values.publication.trim(),subtitle:values.subtitle.trim(),brand:values.brand,accent:values.accent,logo,ratio});
        clear();url=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'}));
        const box=document.createElement('div');
        box.innerHTML='<div class="st-buttons"><button type="button">Edit branding</button><a class="st-link" download>Download HTML</a></div><iframe title="Flipbook preview" sandbox="allow-scripts" allowfullscreen style="display:block;width:100%;height:70dvh;border:0;margin-top:12px"></iframe>';
        const link=box.querySelector('a');
        link.download=(values.publication+'-'+values.subtitle).replace(/[^a-zA-Z0-9]+/g,'-')+(cache.draft?'-draft':'')+'.html';link.href=url;
        box.querySelector('iframe').src=url;
        form.hidden=true;form.style.display='none';dialog.style.width='min(96vw,1280px)';dialog.append(box);
        box.querySelector('button').onclick=()=>{box.remove();clear();form.hidden=false;form.style.display='';dialog.style.width='';buildButton.focus()};
        status.textContent=cache.draft?'Includes draft artwork.':'Ready to download.';
      }catch(e){status.textContent=e.message||'Unable to prepare this issue.'}
      finally{buildButton.disabled=false}
    };
  }
  return {open};
})();
