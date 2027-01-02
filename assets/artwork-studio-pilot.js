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
  const labels={queued:'Waiting for Mac',running:'Processing',review:'Needs review',ready:'Check complete',blocked:'Adapter not connected',failed:'Needs attention',approved:'Approved',cancelled:'Cancelled'};
  const formHTML=()=>`<section class="card"><h2>Artwork help</h2><p class="muted">Submit a synthetic test file. Originals stay separate from the brand library and templates.</p>
    <form data-ap-form><label>Service<select name="service"><option value="preflight">Check print readiness</option><option value="bleed">Add bleed</option><option value="vectorize">Vectorize (not connected)</option></select></label>
    <label>Artwork<input name="file" type="file" accept=".pdf" required></label>
    <div data-ap-print><label>Format<select name="kind"><option value="print">Small print</option><option value="large">Large format · check only</option></select></label>
    <div class="ap-note" data-ap-defaults role="status">Loading saved settings…</div>
    <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="custom" style="width:auto"> Adjust for this job only</label>
    <div class="ap-fields" data-ap-overrides hidden><label>Target PPI<input name="ppi" type="number" min="36" max="1200" step="any"></label>
    <label>Bleed per edge (in)<input name="bleed" type="number" min="0" max="2" step="any"></label>
    <label>Safe left/right (in)<input name="safe" type="number" min="0" max="24" step="any"></label><label>Safe top/bottom (in)<input name="safeY" type="number" min="0" max="24" step="any"></label></div></div>
    <div class="ap-fields" data-ap-bleed hidden><label>Trim width (in)<input name="width" type="number" min=".25" max="20" value="3.5" step="any"></label><label>Trim height (in)<input name="height" type="number" min=".25" max="20" value="2" step="any"></label></div>
    <p class="ap-status" data-ap-estimate>Print checks are free. Pilot charges nothing; printer specifications still take precedence.</p>
    <button type="submit" class="btn">Send to artwork queue</button><div role="status" data-ap-message></div></form></section>`;
  function error(el,e){el.className='ap-error';el.textContent=e.message||'Artwork Studio unavailable';}
  function toBase64(bytes){let raw='';for(let i=0;i<bytes.length;i+=32768)raw+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(raw);}
  async function load(org,token){
    const area=root.querySelector('[data-ap-jobs]'),statusEl=root.querySelector('[data-ap-status]');
    try{
      const [status,jobs]=await Promise.all([rpc('status',{p_org:org}),rpc('list',{p_org:org})]);
      if(!alive(org,token))return;
      if(!status.enabled){enabledOrg=null;clearNav();show('home');return;}
      statusEl.textContent=(status.online?(status.locally_paused?'Mac online · locally paused':'Mac worker online'):'Mac worker offline')+' · '+(status.paused?'Queue paused':'Queue accepting jobs');
      const pause=root.querySelector('[data-ap-pause]');pause.disabled=false;pause.textContent=status.paused?'Resume queue':'Pause queue';
      pause.onclick=async()=>{pause.disabled=true;try{await rpc('pause',{p_org:org,p_paused:!status.paused});if(alive(org,token))await load(org,token);}catch(e){if(alive(org,token))error(statusEl,e);}finally{pause.disabled=false;}};
      area.innerHTML=jobs.length?jobs.map(j=>`<article class="ap-item"><div class="ap-row"><strong class="ap-file">${esc(j.filename)}</strong><span class="pill">${esc(labels[j.status]||j.status)}</span></div><p class="muted">${esc(j.service)} · ${esc(new Date(j.created_at).toLocaleString())}</p>
        ${j.settings_snapshot?.values?'<p class="muted">Settings frozen: '+esc(j.options.ppi)+' PPI · '+esc(j.options.bleed)+' in bleed · '+esc(j.options.safe)+' × '+esc(j.options.safeY)+' in safe margins</p>':''}
        ${j.report?.reason?'<p>'+esc(j.report.reason)+'</p>':''}${j.error?'<p class="ap-error">'+esc(j.error)+'</p>':''}
        ${j.report?.warnings?.length?'<ul>'+j.report.warnings.map(w=>'<li>'+esc(w)+'</li>').join('')+'</ul>':''}
        ${['queued','failed','blocked'].includes(j.status)?'<button class="btn secondary" data-ap-action="cancel" data-id="'+esc(j.id)+'">Cancel</button>':''}
        ${['failed','cancelled'].includes(j.status)&&j.service!=='vectorize'?'<button class="btn secondary" data-ap-action="retry" data-id="'+esc(j.id)+'">Retry</button>':''}
        ${j.has_preview?'<button class="btn secondary" data-ap-action="preview" data-id="'+esc(j.id)+'">View proof</button>':''}
        ${j.status==='approved'&&j.has_output?'<button class="btn" data-ap-action="download" data-id="'+esc(j.id)+'">Download approved PDF</button>':''}</article>`).join(''):'<p class="muted">No artwork jobs yet.</p>';
      area.querySelectorAll('[data-ap-action]').forEach(btn=>btn.onclick=async()=>{
        const job=jobs.find(j=>j.id===btn.dataset.id);if(!job)return;btn.disabled=true;
        try{
          const action=btn.dataset.apAction;
          if(['retry','cancel'].includes(action)){if(!confirm(action==='cancel'?'Cancel this waiting artwork job?':'Retry with the original and frozen settings?'))return;await rpc(action,{p_org:org,p_job:job.id});if(alive(org,token))await load(org,token);return;}
          const kind=action==='preview'?'preview':'result';
          const data=await rpc('artifact',{p_org:org,p_job:job.id,p_kind:kind});
          if(!alive(org,token))return;
          const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
          const url=URL.createObjectURL(new Blob([bytes],{type:kind==='preview'?'image/png':'application/pdf'}));
          if(kind==='result'){const a=document.createElement('a');a.href=url;a.download='artwork-approved.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return;}
          const panel=root.querySelector('[data-ap-proof]');panel.replaceChildren();const title=document.createElement('h3');title.textContent='Proof: '+job.filename;
          const im=document.createElement('img');im.className='ap-preview';im.alt='Artwork proof';im.src=url;im.onload=im.onerror=()=>URL.revokeObjectURL(url);panel.append(title,im);
          const note=document.createElement('p');note.textContent='Review all pages in original artwork. This first-page preview is not print certification.';panel.append(note);
          if(job.status==='review'&&job.has_output&&job.report?.pages?.length===1){const approve=document.createElement('button');approve.className='btn';approve.textContent='Approve this version';
            approve.onclick=async()=>{if(!alive(org,token)||!confirm('I reviewed the first-page proof and warnings. Approve this exact output for download?'))return;approve.disabled=true;try{await rpc('approve',{p_org:org,p_job:job.id,p_hash:job.result_hash,p_revision:job.revision});if(alive(org,token)){panel.replaceChildren();await load(org,token);}}catch(e){if(alive(org,token))error(panel,e);}finally{approve.disabled=false;}};panel.append(approve);}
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
    const submit=form.querySelector('[type=submit]'),fields=['ppi','bleed','safe','safeY'];let defaults=null,settingsSequence=0;
    const updateVisibility=()=>{const service=form.service.value;root.querySelector('[data-ap-bleed]').hidden=service!=='bleed';root.querySelector('[data-ap-print]').hidden=service==='vectorize';root.querySelector('[data-ap-overrides]').hidden=!form.custom.checked||service==='vectorize';form.file.accept=service==='vectorize'?'.pdf,.jpg,.jpeg,.png':'.pdf';form.kind.disabled=service==='bleed';if(service==='bleed')form.kind.value='print';root.querySelector('[data-ap-estimate]').textContent=service==='preflight'?'Print checks are free. No pilot charges.':service==='bleed'?'Estimated 1 artwork credit after launch. No pilot charges.':'Estimated 2 artwork credits after launch. Adapter not connected; no pilot charges.';};
    async function refreshSettings(){
      const seq=++settingsSequence;defaults=null;submit.disabled=true;const box=root.querySelector('[data-ap-defaults]');box.textContent='Loading saved settings…';
      if(form.service.value==='vectorize'){submit.disabled=false;return;}
      try{const result=await rpc('settings',{p_org:org,p_kind:form.kind.value});if(!alive(org,token)||seq!==settingsSequence)return;defaults=result;for(const key of fields)form.elements[key].value=result.values[key];form.custom.checked=false;updateVisibility();box.textContent=fields.map(k=>({ppi:'PPI',bleed:'Bleed (in)',safe:'Safe sides (in)',safeY:'Safe top/bottom (in)'})[k]+': '+result.values[k]+' · '+result.field_sources[k]).join(' | ');submit.disabled=false;}
      catch(e){if(alive(org,token)&&seq===settingsSequence)error(box,e);}
    }
    form.service.onchange=()=>{updateVisibility();refreshSettings();};
    form.kind.onchange=refreshSettings;
    form.custom.onchange=updateVisibility;
    form.onsubmit=async e=>{e.preventDefault();const file=form.file.files[0],service=form.service.value,button=submit;if(!file||!file.size||file.size>5*1024*1024){error(message,new Error('Choose a file no larger than 5 MB.'));return;}
      if(service!=='vectorize'&&!defaults){error(message,new Error('Reload print settings before submitting.'));return;}
      const opts=service==='vectorize'?{}:{kind:form.kind.value,settings_hash:defaults.snapshot_hash};if(service!=='vectorize'&&form.custom.checked){for(const key of fields){const value=Number(form.elements[key].value);if(value!==defaults.values[key])opts[key]=value;}}
      if(service==='bleed')Object.assign(opts,{width:Number(form.width.value),height:Number(form.height.value)});
      button.disabled=true;message.textContent='Submitting…';try{const bytes=new Uint8Array(await file.arrayBuffer());if(!alive(org,token))return;await rpc('enqueue',{p_org:org,p_filename:file.name,p_service:service,p_options:opts,p_source:toBase64(bytes)});if(alive(org,token)){message.className='';message.textContent=service==='vectorize'?'Saved as blocked; adapter not connected.':'Added to isolated queue.';form.file.value='';await load(org,token);}}catch(e){if(alive(org,token))error(message,e);}finally{button.disabled=false;}
    };
    updateVisibility();refreshSettings();
    root.querySelector('[data-ap-refresh]').onclick=()=>{refreshSettings();load(org,token);};
    load(org,token);
  };
})();
