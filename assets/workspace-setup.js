const workspaceSetup=(()=>{
  let permitted=null;
  const available=()=>permitted&&permitted===state.userId&&!state.delegatedAccess&&!state.previewAsUser;
  async function check(id){
    permitted=null;
    try{
      const {data,error}=await sb.rpc('ditto_can_create_workspace');
      if(!error&&data===true)permitted=id;
    }catch{/* Optional capability. A failed lookup never grants access. */}
  }
  const presets={
    print:['Print, apparel & promotional products','Jobs','Marketing & Advertising','Printing, Apparel & Promotional Products',['projects','proofs','templates','requests','reports','storage','downloads']],
    publisher:['Magazine publishing','Projects','Other','Magazine Publishing',['publishing','proofs','storage','downloads']],
    creative:['Marketing & design','Campaigns','Marketing & Advertising','',['projects','proofs','templates','approvals','requests','reports','storage','downloads']],
    realty:['Real estate','Listings','Real Estate','',['templates','mylibrary','downloads']],
    library:['Brand files only','Projects','','',[]]
  };
  const tools={
    projects:['Projects','Organize related files in folders.'],
    publishing:['Publications','Organize issues, layouts and client ads.'],
    ads:['Standalone Ad Library','Manage client ads without publications.'],
    proofs:['Proofs','Share review links and collect decisions.'],
    templates:['Templates','Personalize approved artwork.'],
    requests:['Requests','Show the requests inbox.'],
    approvals:['Approvals','Review client templates internally.'],
    reports:['Reports','See workspace activity.'],
    storage:['Storage','Track client file usage.'],
    mylibrary:['My Library','Save frequently used files.'],
    downloads:['Downloads','Find generated files.']
  };
  function trigger(){
    const b=document.createElement('button');
    b.type='button';b.className='ws-launch';b.textContent='+ Create workspace';
    b.addEventListener('click',open);return b;
  }
  function sidebar(){
    document.querySelector('.organization .ws-launch')?.remove();
    if(available())document.getElementById('workspaceSwitcher').after(trigger());
  }
  function settings(){
    if(!available())return;
    const panel=content.querySelector('.studio.st-panel');
    const bar=document.createElement('div');bar.className='ws-settings';
    bar.append(trigger());panel.after(bar);
  }
  function open(){
    if(!available()||document.querySelector('.ws-setup'))return;
    const d=document.createElement('dialog');
    d.className='studio st-dialog ws-setup';d.setAttribute('aria-labelledby','setup-heading');
    d.innerHTML=`<div class="st-bar"><h2 id="setup-heading">Create workspace</h2><button type="button" data-close-setup>Cancel</button></div>
      <form class="st-stack">
        <div data-basics class="st-stack">
          <p>This workspace will have its own files, settings and team. You’ll be its first owner.</p>
          <label>Workspace name<input name="name" autocomplete="off" maxlength="120" required></label>
          <label>Who will use it?<select name="kind"><option value="partner">Agency or publisher · Manage clients</option><option value="company">Company · One team</option></select></label>
          <label>What kind of work do they do?<select name="preset" required><option value="">Choose a starting point</option>${Object.entries(presets).map(([key,p])=>`<option value="${key}">${p[0]}</option>`).join('')}</select></label>
          <div data-profile hidden>${industries.fields()}</div>
        </div>
        <div data-review class="st-stack" hidden></div>
        <p role="alert"></p>
        <div class="st-buttons"><button type="button" data-back hidden>Back</button><button class="st-primary">Review settings</button></div>
      </form>`;
    document.body.append(d);
    const $=s=>d.querySelector(s),form=$('form'),els=form.elements,step=$('[data-review]'),basics=$('[data-basics]');
    const next=$('.st-primary'),back=$('[data-back]'),cancel=$('[data-close-setup]'),error=$('[role=alert]');
    let busy=false,last='';
    d.oncancel=e=>{if(busy)e.preventDefault();};
    d.onclose=()=>d.remove();cancel.onclick=()=>d.close();
    els.preset.onchange=()=>{
      const p=presets[els.preset.value];
      $('[data-profile]').hidden=!p;
      if(!p)return;
      if(!els.industry.dataset.manual)els.industry.value=p[2];
      if(!els.specialty.dataset.manual)els.specialty.value=p[3];
    };
    function review(){
      const p=presets[els.preset.value],agency=els.kind.value==='partner';
      const key=els.kind.value+':'+els.preset.value;
      if(last!==key){
        const keys=Object.keys(tools).filter(k=>agency?!['downloads','mylibrary'].includes(k):!['approvals','storage','ads'].includes(k));
        step.innerHTML=`<div><h3 data-title></h3><p>${agency?'Clients, ':''}Brand Library, Team and Settings are included.</p></div>
          <fieldset><legend>Which tools should appear?</legend>
          ${keys.map(k=>`<label class="st-row"><span class="st-grow">${tools[k][0]}<small>${tools[k][1]}</small></span><input type="checkbox" name="${k}" ${p[4].includes(k)?'checked':''}></label>${k==='projects'?'<label data-term>What do you call projects?<input name="label" maxlength="30" value="'+p[1]+'"></label>':''}`).join('')}</fieldset>
          <p>You can change these later in Workspace features. No invitations will be sent.</p>`;
        els.publishing.onchange=()=>{if(els.ads)els.ads.closest('label').hidden=els.publishing.checked};
        els.publishing.onchange();
        els.projects.onchange=()=>{$('[data-term]').hidden=!els.projects.checked;};
        els.projects.onchange();last=key;
      }
      $('[data-title]').textContent=els.namedItem('name').value.trim()+' · '+(agency?'Agency':'Company');
      basics.hidden=true;step.hidden=false;back.hidden=false;next.textContent='Create and open';
      d.scrollTop=0;els.projects.focus({preventScroll:true});
    }
    back.onclick=()=>{
      error.textContent='';step.hidden=true;basics.hidden=false;back.hidden=true;
      next.textContent='Review settings';d.scrollTop=0;els.namedItem('name').focus();
    };
    form.onsubmit=async e=>{
      e.preventDefault();if(busy||!available())return;
      error.textContent='';
      const name=els.namedItem('name').value.trim();
      if(!name){error.textContent='Enter a workspace name.';return;}
      if(step.hidden){review();return;}
      const features={label:els.label.value.trim()||'Projects'};
      for(const field of step.querySelectorAll('input[type=checkbox]'))features[field.name]=field.checked;
      features.jobs=features.projects;
      features.projects=features.jobs||features.publishing;
      const details={name,kind:els.kind.value,industry:els.industry.value,specialty:els.specialty.value.trim()};
      busy=true;cancel.disabled=back.disabled=next.disabled=true;next.textContent='Creating…';
      step.querySelector('fieldset').disabled=true;
      try{
        const {data,error:problem}=await sb.rpc('ditto_create_workspace',{details,features});
        if(problem||!data)throw problem||Error('Refresh the workspace list before retrying.');
        try{localStorage.setItem('varahq.activeOrganization.'+permitted,data);}catch{/* The new membership is also available in the switcher. */}
        location.reload();
      }catch(err){
        busy=false;cancel.disabled=back.disabled=next.disabled=false;next.textContent='Create and open';
        step.querySelector('fieldset').disabled=false;
        error.textContent=err.message||'Could not create this workspace. Refresh and try again.';
        error.scrollIntoView({block:'nearest'});
      }
    };
    d.showModal();els.namedItem('name').focus();
  }
  return {check,sidebar,settings};
})();
