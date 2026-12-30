const studio=(()=>{
  const names={projects:'Projects',proofs:'Proofs',templates:'Templates',mylibrary:'My Library',requests:'Requests',downloads:'Downloads',approvals:'Approvals',reports:'Reports',storage:'Storage'};
  const links=Object.fromEntries([...document.querySelectorAll('.nav [data-view]')].map(b=>[b.dataset.view,b]));
  Object.assign(workspacePaths,{adlibrary:'M3 4h18v16H3z M3 15l5-5 5 5 3-3 5 5 M16 8h1',publicationlibrary:'M3 4h7l2 2 2-2h7v16h-7l-2 2-2-2H3z M12 6v16',projects:'M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',proofs:'M6 3h9l4 4v14H5V3Z M9 13l2 2 5-5'});
  let linkedClient=false,options={},loaded=true,epoch=0,nextId='';
  const org=()=>state.organization?.id;
  const manage=()=>state.isAdmin&&(!state.delegatedAccess||state.delegatedAccess.grant.can_manage_brand);
  const on=k=>options[k]??!['proofs','projects'].includes(k);
  const label=()=>options.label||'Projects';
  const esc=escapeHtml;
  const date=v=>new Date(v).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
  const button=(action,text,id='',primary=false)=>`<button type="button" data-st="${action}" data-id="${esc(id)}" class="${primary?'st-primary':''}">${esc(text)}</button>`;
  const error='<p role="alert"></p>';
  const panel=body=>'<div class="studio"><section class="st-panel">'+body+error+'</section></div>';
  async function api(action,args={}){
    const workspace=org();
    const {data,error}=await sb.rpc('ditto_workspace',{workspace,action,args});
    if(workspace!==org())throw Error('Workspace changed.');
    if(error)throw Error(error.code==='23505'?'That name is already in use here.':error.message);
    return data;
  }
  function reset(){epoch++;document.querySelector('.st-dialog')?.close();}
  async function load(){
    reset();options={};loaded=false;linkedClient=false;
    const id=org();
    if(state.isAdmin&&!state.delegatedAccess&&!magazine.enabled()&&state.organization.organization_type!=='partner'){
      try{
        const {data}=await sb.rpc('ditto_magazine',{workspace:id,action:'inbox',args:{}});
        if(org()===id)linkedClient=Array.isArray(data)&&data.length>0;
      }catch{/* A library outage must not prevent workspace loading. */}
    }
    try{const data=await api('options');if(org()===id){options=data||{};loaded=true;}}catch{/* Existing workspace stays available if preferences are offline. */}
  }
  function settings(){
    const agency=state.organization.organization_type==='partner'&&!state.delegatedAccess;
    const keys=['projects','proofs','templates','requests',...(agency?['approvals','storage']:['mylibrary','downloads']),'reports'];
    return `<div class="studio st-panel"><details><summary>Workspace features</summary>
      <form data-st-form="configure" class="st-stack">
      <p>Choose what appears in ${esc(state.organization.name)}. Access still depends on team roles. Turning a feature off keeps its data.</p>
      ${!loaded?'<p>Could not load settings. Refresh before editing.</p>':keys.map(k=>`<label class="st-row"><span class="st-grow">${names[k]}${k==='proofs'?'<br><small>Share artwork for review. Turning this off pauses all active links.</small>':k==='projects'?'<br><small>Group library files into projects and folders.</small>':''}</span><input type="checkbox" name="${k}" ${on(k)?'checked':''}></label>`).join('')}
      <label data-project-label>Sidebar name for projects<input name="label" maxlength="30" value="${esc(label())}" placeholder="Projects, Issues or Jobs"></label>
      <div class="st-buttons"><button class="st-primary" ${loaded?'':'disabled'}>Save features</button><span role="status"></span></div>${error}</form></details></div>`;
  }
  const baseRole=applyRoleView,baseShow=show;
  applyRoleView=function(){
    reset();baseRole();workspaceSetup.sidebar();
    for(const k of ['projects','proofs']){
      links[k].hidden=!manage()||!on(k);
      links[k].innerHTML=workspaceIcon(k)+esc(k==='projects'?label():names[k]);
    }
    const direct=state.isAdmin&&!state.delegatedAccess;
    links.publicationlibrary.hidden=!(direct&&on('projects')&&magazine.enabled());
    links.adlibrary.hidden=!direct||(!linkedClient&&links.publicationlibrary.hidden);
    links.templates.hidden=!!state.delegatedAccess&&!state.delegatedAccess.grant.can_manage_templates;
    links.requests.hidden=false;
    for(const k of Object.keys(names))if(!on(k))links[k].hidden=true;
    if(!on('templates'))links.builder.hidden=true;
  };
  const ready='<div class="studio"><p role="status">Loading…</p></div>';
  views.projects=views.proofs=()=>ready;
  views.adlibrary=views.publicationlibrary=()=>'<div class="studio"><section class="st-panel" data-media-root>Loading…</section></div>';
  show=function(view){
    reset();
    if(!on(view==='builder'?'templates':view)||(['projects','proofs'].includes(view)&&!manage()))view='home';
    if(['adlibrary','publicationlibrary'].includes(view)&&links[view].hidden)view='home';
    baseShow(view);
    if(['adlibrary','publicationlibrary'].includes(state.currentView)){
      title.textContent=view==='adlibrary'?'Ad Library':'Publication Library';
      mediaLibrary.render(content.querySelector('[data-media-root]'),view==='publicationlibrary');
    }
    if(['home','clients'].includes(state.currentView)){
      const columns={Templates:'templates',Pending:'approvals',Storage:'storage'};
      for(const table of content.querySelectorAll('.agency-client-table')){
        [...table.querySelectorAll('th')].reverse().forEach(th=>{
          const i=th.cellIndex;
          if(columns[th.textContent]&&!on(columns[th.textContent]))
            table.querySelectorAll('tr > :nth-child('+(i+1)+')').forEach(cell=>cell.remove());
        });
      }
    }
    if(['home','brandkit'].includes(state.currentView)&&state.isAdmin&&!state.delegatedAccess)
      if(typeof magazine!=='undefined')magazine.inbox(content);
    if(state.currentView==='settings'&&state.isAdmin){
      content.insertAdjacentHTML('afterbegin',settings());
      content.querySelector('[data-project-label]').hidden=!on('projects');
      workspaceSetup.settings();
    }
    if(['home','clienthome'].includes(state.currentView)){
      const bottom=content.querySelector('.agency-bottom-grid');
      if(!on('reports')){
        content.querySelector('.agency-analytics-grid')?.remove();
        bottom?.querySelector('article:nth-child(2)')?.remove();
      }
      if(!on('storage'))bottom?.querySelector('article:first-child')?.remove();
      if(!on('storage')||!on('reports'))bottom?.classList.add('st-compact');
      if(!on('storage')||!on('approvals'))content.querySelector('.agency-kpi-grid')?.classList.add('st-compact');
      if(!on('templates')){
        content.querySelectorAll('[onclick*="templates"],.desk-list').forEach(el=>el.remove());
        const p=content.querySelector('.desk-intro p');if(p)p.textContent='Find approved files in your brand library.';
        const body=content.querySelector('.desk-body');if(body)body.style.display='block';
      }
      for(const k of ['downloads','mylibrary','requests'])if(!on(k))content.querySelectorAll('[onclick*="'+k+'"]').forEach(el=>el.remove());
    }
    if(['projects','proofs'].includes(state.currentView)){
      title.textContent=view==='projects'?label():'Proofs';
      render(view,nextId);nextId='';
    }
  };
  const usable=a=>/\.(pdf|ai|eps|png|jpe?g|webp|svg)$/i.test(a.original_filename);
  function actions(a){
    if(!manage())return '';
    return (on('projects')?`<button class="btn outline" data-st="file-folder" data-id="${a.id}">Add to folder</button>`:'')+
      (on('proofs')&&usable(a)?`<button class="btn outline" data-st="new-proof" data-id="${a.id}">Create proof</button>`:'');
  }
  const pickFiles=(items,id)=>`<label>Brand Library file<select name="asset" required><option value="">Choose artwork</option>${items.map(a=>`<option value="${a.id}" ${a.id===id?'selected':''}>${esc(a.original_filename)}</option>`).join('')}</select></label>`;
  function dialog(heading,action,fields,submit,id=''){
    const d=document.createElement('dialog');d.className='studio st-dialog';d.setAttribute('aria-labelledby','st-heading');
    d.innerHTML=`<div class="st-bar"><h2 id="st-heading">${esc(heading)}</h2>${button('close','Close')}</div><form class="st-stack" data-st-form="${action}" data-id="${id}">${fields}${error}${submit?`<div class="st-buttons"><button class="st-primary">${submit}</button></div>`:''}</form>`;
    document.body.append(d);d.onclose=()=>d.remove();d.showModal();return d;
  }
  let folders=[],versions=[],current=null;
  function folderPath(f){
    const parts=[];
    while(f){parts.unshift(f.name);f=folders.find(x=>x.id===f.parent);}
    return parts.join(' / ');
  }
  function projectPage(id){
    const f=folders.find(x=>x.id===id);
    const sub=folders.filter(x=>x.parent===(f?.id||null));
    const files=state.brandAssets.filter(a=>f?.files.includes(a.id));
    const publishing=typeof magazine!=='undefined'&&magazine.enabled();
    return panel(`${f?button('folder','← Back',f.parent||''):''}
      <div class="st-bar"><div class="st-grow"><h2>${esc(f?f.name:label())}</h2><p>${f?(f.parent?esc(folderPath(f)):files.length+' linked '+(files.length===1?'file':'files')):publishing?'Set default sizes by publication and track each issue separately.':'Organize files without copying them.'}</p></div>
      <div class="st-buttons">${f?button('rename','Rename',id)+button('add-file','Add file',id,true):''}${publishing&&!f?'':button('new-folder',f?'New folder':'New project',id,!f)}</div></div>
      ${publishing?'<div data-magazine></div>':''}
      ${sub.map(x=>`<div class="st-row"><button class="st-grow st-name" data-st="folder" data-id="${x.id}">${workspaceIcon('projects')}${esc(x.name)}</button><small>${x.files.length} files · ${folders.filter(t=>t.parent===x.id).length} folders</small></div>`).join('')}
      ${files.map(a=>`<div class="st-row"><div class="st-grow"><strong>${esc(a.name)}</strong><p>${esc(a.original_filename)}</p></div><div class="st-buttons"><button data-brand-download="${a.id}">Download</button>${on('proofs')&&usable(a)?button('new-proof','Create proof',a.id):''}${button('detach','Remove',a.id)}</div></div>`).join('')}
      ${!publishing&&!files.length&&!sub.length?`<p class="st-empty">${f?'Add a file from the Brand Library or create a folder.':'Create a project for a job, campaign or magazine issue.'}</p>`:''}`);
  }
  const stateTag=v=>`<span class="st-state" data-status="${v.status}">${v.status}</span>`;
  function proofPage(id){
    const list=versions.filter(v=>v.id===id);
    const v=list[0];
    if(!v){
      const unique=[...new Set(versions.map(x=>x.id))].map(key=>versions.find(x=>x.id===key));
      return panel(`<div class="st-bar"><div class="st-grow"><h2>Artwork reviews</h2><p>Share a link and track each decision.</p></div><div class="st-buttons">${org()==='103bfc08-181f-421d-ad78-1be52342452a'&&!state.delegatedAccess?'<a href="/qqp-proof.html" target="_blank" rel="noopener">Preview sample email</a>':''}${button('proof','Refresh')}${links.publicationlibrary.hidden?'':button('ad-proof','New ad proof')}${button('new-proof','Create proof','',true)}</div></div>
        ${unique.map(x=>`<div class="st-row"><div class="st-grow"><button class="st-name" data-st="proof" data-id="${x.id}">${esc(x.title)}</button><p>Version ${x.version} · ${date(x.created)}</p></div>${stateTag(x)}${button('proof','Open',x.id)}</div>`).join('')||'<p class="st-empty">Choose a file from the Brand Library to start your first review.</p>'}`);
    }
    return panel(`<div class="st-stack">${'<div>'+button('proof','← All proofs')+'</div>'}
      <div class="st-bar"><div class="st-grow"><h2>${esc(v.title)}</h2><p>Version ${v.version} · ${esc(v.filename)}</p></div>${stateTag(v)}</div>
      ${v.token?`<label>Review link<input readonly data-link value="${location.origin}/review.html#${v.token}"></label>
      <p>Anyone with this link can respond once until ${date(v.expires)}. Share it privately through Outlook.</p>
      <div class="st-buttons">${button('copy','Copy link','',true)}${button('revoke','Revoke link',id)}<span role="status"></span></div>`:''}
      <div class="st-buttons">${button('revise','New version',id)}${button('proof','Refresh',id)}</div>
      <h3>Version history</h3></div>
      ${list.map(x=>`<div class="st-row"><div class="st-grow"><strong>Version ${x.version}</strong> · ${date(x.created)}<p>${esc(x.filename)}</p>
      ${x.decided?`<div class="st-feedback">${esc(x.reviewer)} · ${esc(new Date(x.decided).toLocaleString())}<p class="st-note">${esc(x.feedback)}</p></div>`:''}</div>${stateTag(x)}${button('preview','View',x.version)}</div>`).join('')}`);
  }
  async function render(view,id=''){
    const rev=++epoch;
    content.innerHTML=ready;
    try{
      const data=await api(view==='projects'?'folders':'list');
      if(rev!==epoch)return;
      current=id;
      if(view==='projects'){
        folders=data;content.innerHTML=projectPage(id);
        const host=content.querySelector('[data-magazine]');
        if(host)magazine.mount(host,id,target=>render('projects',target),!!folders.find(f=>f.id===id)?.parent);
      }
      else{versions=data;content.innerHTML=proofPage(id);}
    }catch(e){if(rev===epoch)content.innerHTML=panel('<p>'+esc(e.message)+'</p>'+button(view==='projects'?'folder':'proof','Retry',id));}
  }
  function linkFile(f){
    const available=state.brandAssets.filter(a=>!f.files.includes(a.id));
    dialog('Add file','attach',available.length?pickFiles(available):'<p>No more library files to add.</p>'+button('library','Brand Library'),available.length?'Add file':'',f.id);
  }
  function compose(id,old){
    const files=state.brandAssets.filter(usable);
    const a=files.find(a=>a.id===id);
    const d=dialog(old?'New version':'Create proof','publish',
      files.length?`<label>Proof title<input required name="name" maxlength="140" ${old?'readonly':''} value="${esc(old?.title||a?.name?.slice(0,140))}"></label>
        ${pickFiles(files,id)}<p>${old?'A new version closes the previous link. ':''}Every page will be visible to anyone with the link. Check the preview before sharing.</p>
        <div data-images></div>`:'<p>Upload a PDF, compatible Illustrator file or image to your Brand Library first.</p>'+button('library','Brand Library'),
      files.length?'Create review link':'',old?.id||'');
    const form=d.querySelector('form');
    if(!files.length)return;
    form.dataset.version=old?.version||'';
    const select=form.elements.asset,submit=form.querySelector('button.st-primary');
    submit.disabled=true;
    let job=0,autoTitle=form.elements.namedItem('name').value;
    async function prepare(){
      const run=++job,asset=files.find(a=>a.id===select.value),box=form.querySelector('[data-images]');
      submit.disabled=true;form.pages=null;box.replaceChildren();form.querySelector('[role=alert]').textContent='';
      if(!asset)return;
      const field=form.elements.namedItem('name');
      if(!old&&(!field.value||field.value===autoTitle)){
        autoTitle=asset.name.slice(0,140);field.value=autoTitle;
      }
      box.textContent='Preparing preview…';
      let source;
      try{
        source=await brandPreviews.openSource(asset,await brandPreviews.original(asset));
        if(source.count>50)throw Error('Choose up to 50 pages. Export just the pages your reviewer needs.');
        const pages=[];let size=0;
        for(let n=1;n<=source.count;n++){
          if(!d.open||job!==run)return;
          const canvas=await source.page(n,1800);
          const ctx=canvas.getContext('2d');ctx.globalCompositeOperation='destination-over';ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
          const src=canvas.toDataURL('image/jpeg',.9);
          size+=src.length+5;
          if(size>7999900)throw Error('This preview is too large. Export fewer pages and try again.');
          pages.push(src);
        }
        if(!d.open||job!==run)return;
        form.pages=pages;showPages(box,pages);submit.disabled=false;
      }catch(e){if(job===run){box.textContent='';form.querySelector('[role=alert]').textContent=e.message||'Unable to preview this file.';}}
      finally{await source?.close?.();}
    }
    select.onchange=prepare;prepare();
  }
  const report=(root,e)=>{const el=root.querySelector('[role=alert]');if(el)el.textContent=e.message;else alert(e.message);};
  document.addEventListener('change',e=>{
    if(e.target.matches('[data-st-form=configure] [name=projects]'))e.target.form.querySelector('[data-project-label]').hidden=!e.target.checked;
  });
  document.addEventListener('click',async e=>{
    const b=e.target.closest('[data-st]');if(!b)return;
    const {st,id}=b.dataset;
    const rev=epoch;
    const old=st==='revise'||st==='revoke'?versions.find(v=>v.id===id):null;
    const f=folders.find(x=>x.id===id);
    b.disabled=true;
    try{
      if(st==='close')b.closest('dialog').close();
      if(st==='library')show('brandkit');
      if(st==='folder')await render('projects',id);
      if(st==='proof')await render('proofs',id);
      if(st==='ad-proof')await mediaLibrary.upload();
      if(st==='revise'&&old?.media)await mediaLibrary.revise(id);
      else if(st==='new-proof'||st==='revise')compose(id,old);
      if(st==='copy'){
        const input=content.querySelector('[data-link]');input.select();
        try{await navigator.clipboard.writeText(input.value);if(rev===epoch)content.querySelector('[role=status]').textContent='Link copied';}
        catch{if(rev===epoch)content.querySelector('[role=status]').textContent='Copy the selected link.';}
      }
      if(st==='preview'){
        const images=await api('preview',{proof:current,version:Number(id)});
        if(rev===epoch)showPages(dialog('Version '+id,'','<div data-images></div>').querySelector('[data-images]'),images);
      }
      if(st==='revoke'&&confirm('Close this link? It cannot be reopened.')){
        await api('revoke',{proof:id,version:old.version});if(rev===epoch)render('proofs',id);
      }
      if(st==='new-folder'||st==='rename')dialog(st==='rename'?'Rename':id?'New folder':'New project',st,
        `<label>Name<input name="name" maxlength="100" required value="${esc(st==='rename'?f.name:'')}"></label>`,'Save',id);
      if(st==='add-file'&&content.querySelector('[data-mag-add]')){content.querySelector('[data-mag-add]').click();return;}
      if(st==='add-file'){if(magazine.enabled())throw Error('The issue picker is unavailable. Refresh and try again.');linkFile(f);}
      if(st==='file-folder'){
        const list=await api('folders');if(rev!==epoch)return;
        folders=list;
        dialog('Add to folder','place',list.length?`<label>Destination<select name="folder">${list.map(x=>`<option value="${x.id}">${esc(folderPath(x))}</option>`).join('')}</select></label>`:'<p>Create a project first.</p>'+button('open-projects','Open projects'),list.length?'Add file':'',id);
      }
      if(st==='open-projects')show('projects');
      if(st==='detach'&&confirm('Remove from this folder? The library file will stay.')){
        await api('detach',{folder:current,asset:id});if(rev===epoch)render('projects',current);
      }
    }catch(e){if(rev===epoch)report(content,e);}
    finally{b.disabled=false;}
  });
  document.addEventListener('submit',async e=>{
    const form=e.target;if(!form.matches('[data-st-form]'))return;
    e.preventDefault();
    const btn=form.querySelector('button.st-primary');if(!btn||btn.disabled)return;
    const {stForm:action,id,version}=form.dataset;
    const args=Object.fromEntries(new FormData(form)),rev=epoch;
    btn.disabled=true;
    try{
      if(action==='configure'){
        form.querySelector('[role=status]').textContent='';form.querySelector('[role=alert]').textContent='';
        const update={...options,label:args.label.trim()||'Projects'};
        for(const input of form.querySelectorAll('[type=checkbox]'))update[input.name]=input.checked;
        const saved=await api('configure',update);
        if(rev!==epoch)return;
        options=saved;applyRoleView();form.querySelector('[role=status]').textContent='Features saved';
        return;
      }
      if(action==='publish'){
        if(!form.pages)return;
        form.elements.asset.disabled=true;
        const proof=await api('publish',{...args,proof:id||null,version:version||null,images:form.pages});
        if(rev===epoch){nextId=proof;show('proofs');}
        return;
      }
      const result=await api({'new-folder':'create_folder',place:'attach'}[action]||action,
        action==='place'?{folder:args.folder,asset:id}:{...args,folder:id||null});
      if(rev!==epoch)return;
      form.closest('dialog').close();
      if(action==='place'){nextId=args.folder;show('projects');}
      else render('projects',action==='new-folder'?result:id);
    }catch(e){if(rev===epoch)report(form,e);}
    finally{btn.disabled=false;if(form.elements.asset)form.elements.asset.disabled=false;}
  });
  return {actions,load,on,openProof:id=>{nextId=id;show('proofs')}};
})();
