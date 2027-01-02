/* Isolated opt-in pilot. Never touches other views or existing files. */
(() => {
  'use strict';
  if(new URLSearchParams(location.search).get('artworkPilot')!=='1') return;
  const originalRole=applyRoleView, originalShow=show;
  let enabledOrg=null, epoch=0, nav=null, root=null;
  const esc=x=>escapeHtml(String(x??''));
  const eligible=()=>state.isAdmin&&!state.previewAsUser&&!state.delegatedAccess&&state.organization?.id;
  const alive=(org,token)=>eligible()===org&&enabledOrg===org&&epoch===token&&state.currentView==='artworkpilot';
  async function rpc(name,args){const {data,error}=await sb.rpc('artwork_pilot_'+name,args);if(error)throw new Error(error.message||'Artwork Studio unavailable');return data;}
  function clearNav(){nav?.remove();nav=null;document.querySelectorAll('[data-artwork-pilot-entry]').forEach(n=>n.remove());}
  function insertNav(){
    if(!eligible()||enabledOrg!==eligible()||nav)return;
    const home=document.querySelector('.nav [data-view=home]');
    if(!home)return;
    nav=document.createElement('button');nav.type='button';nav.dataset.view='artworkpilot';
    nav.textContent='Artwork Studio';nav.addEventListener('click',()=>show('artworkpilot'));home.after(nav);
  }
  function addEntry(){
    if(enabledOrg!==eligible()||!['home','brandkit'].includes(state.currentView)||content.querySelector('[data-artwork-pilot-entry]'))return;
    const button=document.createElement('button');button.type='button';button.className='btn';
    button.dataset.artworkPilotEntry='';button.textContent='Artwork help';button.onclick=()=>show('artworkpilot');
    const wrapper=document.createElement('div');wrapper.dataset.artworkPilotEntry='';wrapper.style.marginBottom='12px';wrapper.append(button);content.prepend(wrapper);
  }
  applyRoleView=function(...args){
    clearNav();enabledOrg=null;const token=++epoch;
    const ret=originalRole.apply(this,args);const org=eligible();
    if(org)rpc('status',{p_org:org}).then(status=>{
      if(epoch!==token||eligible()!==org||!status?.enabled)return;
      enabledOrg=org;insertNav();addEntry();
    }).catch(()=>{}); // No schema or no permit: fail closed.
    return ret;
  };
  const labels={queued:'Waiting for Mac',running:'Processing',review:'Needs review',ready:'Check complete',blocked:'Adapter not connected',failed:'Needs attention',approved:'Approved'};
  const formHTML=()=>`<section class="card"><h2>Artwork help</h2><p class="muted">Submit a synthetic test file. Originals stay separate from the brand library and templates.</p>
    <form data-ap-form><label>Service<select name="service"><option value="preflight">Check print readiness</option><option value="bleed">Add bleed</option><option value="vectorize">Vectorize (not connected)</option></select></label>
    <label>Artwork<input name="file" type="file" accept=".pdf" required></label>
    <div data-ap-print><label>Target resolution (effective PPI)<input name="ppi" type="number" min="36" max="1200" value="300" step="1"></label></div>
    <div class="ap-fields" data-ap-bleed hidden><label>Trim width (in)<input name="width" type="number" min=".25" max="20" value="3.5" step="any"></label><label>Trim height (in)<input name="height" type="number" min=".25" max="20" value="2" step="any"></label><label>Bleed each edge (in)<input name="bleed" type="number" min=".03125" max="1" step="any" value=".125"></label></div>
    <p class="ap-status">Pilot defaults: 0.125 in bleed; preflight safety check 0.125 in. One-time settings only. Saved agency/company preset inheritance and large-format recipes are not active yet.</p>
    <button type="submit" class="btn">Send to artwork queue</button><div role="status" data-ap-message></div></form></section>`;
  function error(el,e){el.className='ap-error';el.textContent=e.message||'Artwork Studio unavailable';}
  function toBase64(bytes){let raw='';for(let i=0;i<bytes.length;i+=32768)raw+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(raw);}
  async function load(org,token){
    const area=root.querySelector('[data-ap-jobs]'),statusEl=root.querySelector('[data-ap-status]');
    try{
      const [status,jobs]=await Promise.all([rpc('status',{p_org:org}),rpc('list',{p_org:org})]);
      if(!alive(org,token))return;
      if(!status.enabled){enabledOrg=null;clearNav();show('home');return;}
      statusEl.textContent=(status.online?'Mac worker online':'Mac worker offline')+' · '+(status.paused?'Queue paused':'Queue accepting jobs');
      const pause=root.querySelector('[data-ap-pause]');pause.disabled=false;pause.textContent=status.paused?'Resume queue':'Pause queue';
      pause.onclick=async()=>{pause.disabled=true;try{await rpc('pause',{p_org:org,p_paused:!status.paused});if(alive(org,token))await load(org,token);}catch(e){if(alive(org,token))error(statusEl,e);}finally{pause.disabled=false;}};
      area.innerHTML=jobs.length?jobs.map(j=>`<article class="ap-item"><div class="ap-row"><strong class="ap-file">${esc(j.filename)}</strong><span class="pill">${esc(labels[j.status]||j.status)}</span></div><p class="muted">${esc(j.service)} · ${esc(new Date(j.created_at).toLocaleString())}</p>
        ${j.report?.reason?'<p>'+esc(j.report.reason)+'</p>':''}${j.error?'<p class="ap-error">'+esc(j.error)+'</p>':''}
        ${j.report?.warnings?.length?'<ul>'+j.report.warnings.map(w=>'<li>'+esc(w)+'</li>').join('')+'</ul>':''}
        ${j.has_preview?'<button class="btn secondary" data-ap-action="preview" data-id="'+esc(j.id)+'">View proof</button>':''}
        ${j.status==='approved'&&j.has_output?'<button class="btn" data-ap-action="download" data-id="'+esc(j.id)+'">Download approved PDF</button>':''}</article>`).join(''):'<p class="muted">No artwork jobs yet.</p>';
      area.querySelectorAll('[data-ap-action]').forEach(btn=>btn.onclick=async()=>{
        const job=jobs.find(j=>j.id===btn.dataset.id);if(!job)return;btn.disabled=true;
        try{
          const kind=btn.dataset.apAction==='preview'?'preview':'result';
          const data=await rpc('artifact',{p_org:org,p_job:job.id,p_kind:kind});
          if(!alive(org,token))return;
          const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
          const url=URL.createObjectURL(new Blob([bytes],{type:kind==='preview'?'image/png':'application/pdf'}));
          if(kind==='result'){const a=document.createElement('a');a.href=url;a.download='artwork-approved.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return;}
          const panel=root.querySelector('[data-ap-proof]');panel.replaceChildren();const title=document.createElement('h3');title.textContent='Proof: '+job.filename;
          const im=document.createElement('img');im.className='ap-preview';im.alt='Artwork proof';im.src=url;im.onload=im.onerror=()=>URL.revokeObjectURL(url);panel.append(title,im);
          const note=document.createElement('p');note.textContent='Review all pages in original artwork. This first-page preview is not print certification.';panel.append(note);
          if(job.status==='review'&&job.has_output&&job.report?.pages?.length===1){const approve=document.createElement('button');approve.className='btn';approve.textContent='Approve this version';
            approve.onclick=async()=>{if(!alive(org,token)||!confirm('I reviewed the first-page proof and warnings. Approve this exact output for download?'))return;approve.disabled=true;try{await rpc('approve',{p_org:org,p_job:job.id,p_hash:job.result_hash});if(alive(org,token)){panel.replaceChildren();await load(org,token);}}catch(e){if(alive(org,token))error(panel,e);}finally{approve.disabled=false;}};panel.append(approve);}
          panel.scrollIntoView({block:'nearest'});
        }catch(e){if(alive(org,token))error(root.querySelector('[data-ap-message]'),e);}finally{btn.disabled=false;}
      });
    }catch(e){if(alive(org,token))error(statusEl,e);}
  }
  show=function(view,...args){
    if(view!=='artworkpilot'){
      if(state.currentView==='artworkpilot')++epoch;
      root=null;const ret=originalShow.call(this,view,...args);insertNav();addEntry();return ret;
    }
    if(enabledOrg!==eligible()||!enabledOrg)return originalShow.call(this,'home',...args);
    const org=enabledOrg,token=++epoch;
    // Register the dedicated view, then route through every existing show wrapper
    // so the prior screen's normal cleanup/reset hooks still execute.
    views.artworkpilot=()=>`<div class="artwork-pilot"><section class="card ap-row"><div><h2>Artwork Studio</h2><p data-ap-status role="status">Checking worker…</p></div><div><button class="btn secondary" data-ap-pause disabled>Pause queue</button> <button class="btn secondary" data-ap-refresh>Refresh</button></div></section><div class="ap-grid">${formHTML()}<section class="card"><h2>Artwork jobs</h2><div data-ap-jobs>Loading…</div><div data-ap-proof></div></section></div></div>`;
    originalShow.call(this,'artworkpilot',...args);
    if(state.currentView!=='artworkpilot'||!content.querySelector('.artwork-pilot'))return;
    title.textContent='Artwork Studio';
    root=content.querySelector('.artwork-pilot');const form=root.querySelector('form'),message=root.querySelector('[data-ap-message]');
    form.service.onchange=()=>{const service=form.service.value;root.querySelector('[data-ap-bleed]').hidden=service!=='bleed';root.querySelector('[data-ap-print]').hidden=service==='vectorize';form.file.accept=service==='vectorize'?'.pdf,.jpg,.jpeg,.png':'.pdf';};
    form.onsubmit=async e=>{e.preventDefault();const file=form.file.files[0],service=form.service.value,button=form.querySelector('[type=submit]');if(!file||!file.size||file.size>5*1024*1024){error(message,new Error('Choose a file no larger than 5 MB.'));return;}
      const opts=service==='vectorize'?{}:{ppi:Number(form.ppi.value)};if(service==='bleed')Object.assign(opts,{width:Number(form.width.value),height:Number(form.height.value),bleed:Number(form.bleed.value)});
      button.disabled=true;message.textContent='Submitting…';try{const bytes=new Uint8Array(await file.arrayBuffer());if(!alive(org,token))return;await rpc('enqueue',{p_org:org,p_filename:file.name,p_service:service,p_options:opts,p_source:toBase64(bytes)});if(alive(org,token)){message.className='';message.textContent=service==='vectorize'?'Saved as blocked; adapter not connected.':'Added to isolated queue.';form.file.value='';await load(org,token);}}catch(e){if(alive(org,token))error(message,e);}finally{button.disabled=false;}
    };
    root.querySelector('[data-ap-refresh]').onclick=()=>load(org,token);
    load(org,token);
  };
})();
