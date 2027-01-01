const studio=(()=>{
  const names={projects:'Projects',proofs:'Proofs',templates:'Templates',mylibrary:'My Library',requests:'Requests',downloads:'Downloads',approvals:'Approvals',reports:'Reports',storage:'Storage'};
  const links=Object.fromEntries([...document.querySelectorAll('.nav [data-view]')].map(b=>[b.dataset.view,b]));
  Object.assign(workspacePaths,{adlibrary:'M3 4h18v16H3z M3 15l5-5 5 5 3-3 5 5 M16 8h1',publicationlibrary:'M3 4h7l2 2 2-2h7v16h-7l-2 2-2-2H3z M12 6v16',projects:'M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',proofs:'M6 3h9l4 4v14H5V3Z M9 13l2 2 5-5'});
  let linkedClient=false,options={},loaded=true,epoch=0,nextId='';
  const org=()=>state.organization?.id;
  const manage=()=>state.isAdmin&&(!state.delegatedAccess||state.delegatedAccess.grant.can_manage_brand);
  const on=k=>options[k]??!['proofs','projects'].includes(k);
  const directAdmin=()=>state.isAdmin&&!state.delegatedAccess;
  const agencyAdmin=()=>directAdmin()&&state.organization?.organization_type==='partner';
  const legacyPublisher=()=>state.organization?.specialty?.toLowerCase()==='magazine publishing';
  const publishing=()=>directAdmin()&&on('projects')&&(options.publishing??legacyPublisher());
  const jobs=()=>on('projects')&&(options.jobs??!publishing());
  // The agency's choice follows staff into managed clients, where options
  // belongs to the client. Keep publication work available independently.
  const ads=()=>state.delegatedAccess
    ? !!(state.isAdmin&&state.delegatedAccess.grant?.can_view&&state.delegatedAccess.agencyAds)
    : agencyAdmin()?(options.ads??publishing()):publishing();
  const jobLabel=()=>publishing()&&['Publications','Issues'].includes(options.label)?'Projects':options.label||'Projects';
  let jobView=false;
  const label=()=>publishing()&&!jobView?'Publications':jobLabel();
  const jobsLink=document.createElement('button');
  jobsLink.dataset.view='jobs';
  jobsLink.onclick=()=>show('jobs');
  links.jobs=jobsLink;
  const esc=escapeHtml;
  const date=v=>new Date(v).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
  const button=(action,text,id='',primary=false)=>`<button type="button" data-st="${action}" data-id="${esc(id)}" class="${primary?'st-primary':''}">${esc(text)}</button>`;
  const error='<p role="alert"></p>';
  const panel=body=>'<div class="studio"><section class="st-panel">'+body+error+'</section></div>';
  async function api(action,args={},rpc='ditto_workspace'){
    const workspace=org();
    const {data,error}=await sb.rpc(rpc,{workspace,action,args});
    if(workspace!==org())throw Error('Workspace changed.');
    if(error)throw Error(error.code==='23505'?(action==='create'?'Project name already in use. Include the client name or order date.':'That name is already in use here.'):error.message);
    return data;
  }
  function reset(){epoch++;document.querySelector('.st-dialog')?.close();}
  async function load(){
    returnIssue='';emailAfterPublish='';clientFilter='';index=null;folders=[];reset();jobView=false;options={};loaded=false;linkedClient=false;
    const id=org();
    const preferences=Promise.all([loadTeamHome(id),loadPersonalDashboards(id)]);
    if(directAdmin()&&state.organization.organization_type!=='partner'){
      try{
        const {data}=await sb.rpc('ditto_magazine',{workspace:id,action:'inbox',args:{}});
        if(org()===id)linkedClient=Array.isArray(data)&&data.length>0;
      }catch{/* A library outage must not prevent workspace loading. */}
    }
    try{const data=await api('options');if(org()===id){options=data||{};loaded=true;}}catch{/* Existing workspace stays available if preferences are offline. */}
    await preferences;
  }
  const smartEnabled=()=>agencyAdmin()&&jobs()&&on('smart');
  const smartZone=()=>smartEnabled()?'<div class="sp-entry studio" data-sp-zone><button type="button" data-sp="start">Import multiple projects</button><small>Group files across multiple projects</small></div>':'';
  const quickZone=(folder='')=>smartEnabled()?`<div class="sp-entry studio" data-sp-zone="quick" data-folder="${esc(folder)}"><button type="button" class="st-primary" data-sp="quick" data-folder="${esc(folder)}">${folder?'Add files':'New project'}</button><small>${folder?'Drop files for this project':'Drop all files for one project'}</small></div>`:'';
  let smartProof='';
  async function openSmart(start,files){
    const allowed=()=>smartEnabled()||(start==='edit'&&canLink());
    if(!allowed())return;
    const workspace=org(),rev=epoch;
    try{
      const module=await import('./smart-projects.js?v=finish1');
      if(workspace!==org()||rev!==epoch||!allowed())return;
      await module.open({start,files,workspace,formats,proofs:on('proofs'),publishing:publishing(),
        defaultClient:clientFilter&&clientFilter!=='none'?clientFilter:'',
        manual:()=>{if(workspace===org()&&rev===epoch){if(state.currentView==='projects'&&jobView&&!current)content.querySelector('[data-st=new-folder]')?.click();else show('jobs-new')}},
        batch:()=>{if(workspace===org()&&rev===epoch)openSmart('start')},
        api:(op,args)=>workspace===org()&&allowed()?api(op,args,'ditto_smart_projects'):Promise.reject(Error('Workspace changed.')),
        finish:(id,path='')=>{
          if(org()!==workspace||!allowed())return;
          clientFilter='';nextId=id;smartProof=path;show('jobs');
        }});
    }catch(e){if(workspace===org())alert(e.message)}
  }
  document.addEventListener('click',e=>{
    const b=e.target.closest('[data-sp]');
    if(b)openSmart(b.dataset.sp,b.dataset.folder);
  });
  for(const type of ['dragover','drop'])document.addEventListener(type,e=>{
    if(!e.target.closest('[data-sp-zone]')||!smartEnabled()||!e.dataTransfer?.types.includes('Files'))return;
    e.preventDefault();e.stopPropagation();
    const zone=e.target.closest('[data-sp-zone]');
    if(type==='drop')openSmart(zone.dataset.spZone||'start',{folder:zone.dataset.folder,list:[...e.dataTransfer.files],entries:[...e.dataTransfer.items].map(i=>i.webkitGetAsEntry?.()).filter(Boolean)});
  },true);
  function syncFeatures(form){
    if(!form?.elements.projects)return;
    const fields=form.elements;
    form.querySelector('[data-project-label]').hidden=!fields.projects.checked;
    if(fields.smart)fields.smart.closest('label').hidden=!fields.projects.checked;
    if(fields.reminders)fields.reminders.closest('label').hidden=!fields.proofs.checked||!fields.publishing.checked;
  }
  function settings(){
    const agency=state.organization.organization_type==='partner'&&!state.delegatedAccess;
    const keys=['proofs','templates','requests',...(agency?['approvals','storage']:['mylibrary','downloads']),'reports'];
    const toggle=(key,name,value,hint='')=>`<label class="st-row"><span class="st-grow">${name}${hint?'<br><small>'+hint+'</small>':''}</span><input type="checkbox" name="${key}" ${value?'checked':''}></label>`;
    const modules=directAdmin()?`
      ${agency?toggle('clientNav','Pin Clients in the sidebar',on('clientNav'),'Unpin to move Clients into More tools.'):''}
      ${toggle('projects','Projects',jobs(),'Organize files for individual jobs.')}
      ${agency?toggle('smart','Smart project uploads',on('smart'),'Suggest details from uploaded files when Projects is on.'):''}
      ${toggle('publishing','Publications',publishing(),'Manage issues, layouts and publication pages.')}
      ${agency?toggle('ads','Ad Library',ads(),'Show ads in this workspace and managed client overviews. Hiding the library keeps existing ads and issue layouts.'):''}
      ${toggle('reminders','Suggest automatic reminders',on('reminders'),'Preselect reminders for new issue emails with future deadlines. Existing schedules stay unchanged.')}
      `:toggle('projects','Projects',on('projects'));
    return `<div class="studio st-panel"><details><summary>Workspace features</summary>
      <form data-st-form="configure" class="st-stack">
      <p>Choose what appears in ${esc(state.organization.name)}. Access still depends on team roles. Turning a feature off keeps its data.</p>
      ${!loaded?'<p>Could not load settings. Refresh before editing.</p>':modules+keys.map(k=>`<label class="st-row"><span class="st-grow">${names[k]}${k==='proofs'?'<br><small>Share artwork for review. Turning this off pauses all active links.</small>':k==='projects'?'<br><small>Group library files into projects and folders.</small>':''}</span><input type="checkbox" name="${k}" ${on(k)?'checked':''}></label>`).join('')}
      <label data-project-label>Sidebar name for projects<input name="label" maxlength="30" value="${esc(options.label||'Projects')}" placeholder="Projects, Issues or Jobs"></label>
      <div class="st-buttons"><button class="st-primary" ${loaded?'':'disabled'}>Save features</button><span role="status"></span></div>${error}</form></details>${smartEnabled()?'<button type="button" data-sp="prefs">Smart upload preferences</button>':''}</div>`;
  }
  const baseRole=applyRoleView,baseShow=show;
  applyRoleView=function(){
    reset();baseRole();workspaceSetup.sidebar();
    for(const k of ['projects','proofs']){
      links[k].hidden=!manage()||!on(k)||(k==='projects'&&!publishing()&&!jobs());
      links[k].innerHTML=workspaceIcon(k)+esc(k==='projects'?label():names[k]);
    }
    const direct=state.isAdmin&&!state.delegatedAccess;
    links.publicationlibrary.hidden=!publishing();
    links.publicationlibrary.innerHTML=workspaceIcon('publicationlibrary')+'Publication pages';
    jobsLink.hidden=!(publishing()&&jobs());
    jobsLink.innerHTML=workspaceIcon('projects')+esc(jobLabel());
    links.projects.innerHTML=workspaceIcon('projects')+esc(publishing()?'Publications':jobLabel());
    links.adlibrary.hidden=!(ads()||(direct&&linkedClient));
    links.adlibrary.innerHTML=workspaceIcon('adlibrary')+'Client ads';
    links.templates.hidden=!!state.delegatedAccess&&!state.delegatedAccess.grant.can_manage_templates;
    links.requests.hidden=false;
    for(const k of Object.keys(names))if(!on(k))links[k].hidden=true;
    if(!on('templates'))links.builder.hidden=true;
    const nav=links.home.closest('.nav');
    const more=nav.querySelector('.more-tools')||document.createElement('details');
    more.className='more-tools';
    if(!more.firstChild)more.innerHTML='<summary>More tools</summary>';
    const agency=!links.clients.hidden;
    const primary=agency
      ? ['home',...(on('clientNav')?['clients']:[]),'projects','jobs','adlibrary','publicationlibrary','proofs',...(!publishing()?['templates']:[]),'settings']
      : ['home','templates','brandkit','projects','mylibrary','proofs','requests','settings'];
    if(state.delegatedAccess)primary.splice(1,2,'brandkit','templates','adlibrary');
    else if(!agency&&!links.adlibrary.hidden)primary.splice(1,0,'adlibrary');
    if(!agency&&publishing())primary.splice(primary.indexOf('projects')+1,0,'jobs','publicationlibrary');
    if(!state.delegatedAccess)links.home.innerHTML=workspaceIcon('home')+'Home';
    if(agency&&publishing()&&!jobs())links.settings.innerHTML=workspaceIcon('settings')+'Publisher Settings';
    const member=!state.isAdmin&&!state.delegatedAccess;
    if(member)primary.push('profile','downloads');
    links.profile.innerHTML=workspaceIcon('profile')+(member?'My brand kit':'My profile');
    links.mylibrary.innerHTML=workspaceIcon('mylibrary')+(member?'Saved':'My Library');
    links.brandkit.innerHTML=workspaceIcon('brandkit')+(member?'Brand files':'Brand Library');
    links.proofs.innerHTML=workspaceIcon('proofs')+'Review artwork';
    links.requests.innerHTML=workspaceIcon('requests')+(agency?'Review print requests':'Approvals &amp; requests');
    links.approvals.innerHTML=workspaceIcon('approvals')+'Publish tested templates';
    for(const key of primary)nav.append(links[key]);
    for(const [key,node] of Object.entries(links))if(!primary.includes(key))more.append(node);
    nav.append(more);
    more.hidden=!more.querySelector('button:not([hidden])');
    more.open=more.contains(links[state.currentView]||null);
  };
  const ready='<div class="studio"><p role="status">Loading…</p></div>';
  views.projects=views.proofs=()=>ready;
  views.adlibrary=views.publicationlibrary=()=>'<div class="studio"><section class="st-panel" data-media-root>Loading…</section></div>';
  let dashboardTarget='';
  show=function(view){
    const blank=view==='jobs-new';
    if(view==='jobs'||blank){jobView=jobs();view=jobView?'projects':'home'}
    else if(view==='projects')jobView=!publishing();
    const target=dashboardTarget;dashboardTarget='';
    reset();
    if(!on(view==='builder'?'templates':view)||(view==='projects'&&!publishing()&&!jobs())||(['projects','proofs'].includes(view)&&!manage()))view='home';
    if(['adlibrary','publicationlibrary'].includes(view)&&links[view].hidden)view='home';
    if(view!=='proofs'||!nextId)returnIssue='';
    if(view!=='projects')smartProof='';
    baseShow(view);
    if(!state.isAdmin&&!state.delegatedAccess){
      const labels={brandkit:'Brand files',profile:'My brand kit',mylibrary:'Saved'};
      if(labels[state.currentView])title.textContent=labels[state.currentView];
    }
    if(state.currentView==='home')fillDashboard();
    if(state.currentView==='clienthome')hydrateAssetPreviews();
    const extra=links[state.currentView]?.closest('.more-tools');
    if(extra)extra.open=true;
    if(['adlibrary','publicationlibrary'].includes(state.currentView)){
      title.textContent=view==='adlibrary'?'Ad Library':'Publication Library';
      mediaLibrary.render(content.querySelector('[data-media-root]'),view==='publicationlibrary',target);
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
      content.insertAdjacentHTML('afterbegin',settings()+employeeHomeSettings());
      syncFeatures(content.querySelector('[data-st-form=configure]'));
      workspaceSetup.settings();
      emailBranding.mount();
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
      if(view==='projects'&&jobView&&!jobsLink.hidden){links.projects.classList.remove('active');jobsLink.classList.add('active')}
      const pending=render(view,nextId,target),revision=epoch;nextId='';
      if(blank)pending.then(()=>{if(epoch===revision)content.querySelector('[data-st=new-folder]')?.click()});
    }
  };
  const usable=a=>/\.(pdf|ai|eps|png|jpe?g|webp|svg)$/i.test(a.original_filename);
  function actions(a){
    if(!manage())return '';
    return (jobs()?`<button class="btn outline" data-st="file-folder" data-id="${a.id}">Add to folder</button>`:'')+
      (on('proofs')&&usable(a)?`<button class="btn outline" data-st="new-proof" data-id="${a.id}">Create proof</button>`:'');
  }
  const pickFiles=(items,id)=>`<label>Brand Library file<select name="asset" required><option value="">Choose artwork</option>${items.map(a=>`<option value="${a.id}" ${a.id===id?'selected':''}>${esc(a.original_filename)}</option>`).join('')}</select></label>`;
  function dialog(heading,action,fields,submit,id=''){
    const d=document.createElement('dialog');d.className='studio st-dialog';d.setAttribute('aria-labelledby','st-heading');
    d.innerHTML=`<div class="st-bar"><h2 id="st-heading">${esc(heading)}</h2>${button('close','Close')}</div><form class="st-stack" data-st-form="${action}" data-id="${id}">${fields}${error}${submit?`<div class="st-buttons"><button class="st-primary">${submit}</button></div>`:''}</form>`;
    document.body.append(d);d.onclose=()=>d.remove();d.showModal();return d;
  }
  let folders=[],versions=[],current=null;
  let clientFilter='',index=null;
  const canLink=()=>agencyAdmin()&&jobs();
  const assignment=(action,args)=>api(action,args,'ditto_project_clients');
  async function readFolders(rev){
    const [list,data]=await Promise.all([api('folders'),canLink()&&jobView?assignment('list').catch(()=>null):null]);
    if(rev===epoch){
      index=data?.clients&&data.links?data:null;
      if(!jobView)clientFilter='';
      if(clientFilter&&(!index||(clientFilter!=='none'&&!index.clients[clientFilter])))throw Error('Client unavailable. Open Clients to refresh access.');
    }
    return list;
  }
  const matchesClient=f=>!index||!clientFilter||(clientFilter==='none'?!(f.id in index.links):index.links[f.id]===clientFilter);
  const clientName=f=>index.clients[index.links[f.id]]||(f.id in index.links?'Restricted client':'No client');
  function clientPicker(selected,filter=false){
    const option=(id,name)=>`<option value="${esc(id)}" ${selected===id?'selected':''}>${esc(name)}</option>`;
    return `<label>Client${filter?'':' (optional)'}<select style="max-width:100%" ${filter?'data-client-filter':'name="client"'}>
      ${filter?option('','All clients')+option('none','No client'):option('','No client')}
      ${Object.entries(index.clients).sort((a,b)=>a[1].localeCompare(b[1])).map(([key,name])=>option(key,name)).join('')}
    </select></label>${filter?'':'<small>For agency filing only. This does not share files with the client.</small>'}`;
  }
  const numLabel=()=>index?.numberLabel||'Project #';
  const numberOf=f=>index?.numbers?.[f?.id]||'';
  const projectTitle=f=>projectRules.title(numLabel(),numberOf(f),f.name,index?.clients?.[index.links[f.id]]);
  const numberField=f=>`<label>${esc(numLabel())} (optional)<input name="number" maxlength="64" value="${esc(numberOf(f))}" autocomplete="off"></label>`;
  function folderPath(f){
    const parts=[];
    while(f){parts.unshift(projectTitle(f));if(index&&!f.parent&&index.links[f.id])parts.unshift(clientName(f));f=folders.find(x=>x.id===f.parent);}
    return parts.join(' / ');
  }
  async function projectReport(id){
    const snapshot=epoch, workspace=org(), name=state.organization.name;
    const reviews=on('proofs')?await api('list'):[];
    if(snapshot!==epoch||org()!==workspace)return;
    const latest=[...new Set(reviews.map(v=>v.id))].map(key=>reviews.filter(v=>v.id===key).sort((a,b)=>b.version-a.version)[0]);
    const roots=folders.filter(f=>(!f.parent&&matchesClient(f))||f.id===id);
    const d=dialog('Project report','',`
      <p>Select projects to include their current files and subfolders.</p>
      ${roots.map(f=>`<label><input style="width:auto" type="checkbox" name="project" value="${f.id}" ${id===f.id?'checked':''}> ${esc(folderPath(f))}</label>`).join('')}
      <label>Event or year (optional)<input name="eventName" maxlength="120" placeholder="Spaceship Trade Show 2026"></label>
      <label>Recap (optional)<textarea name="recap" maxlength="2500" placeholder="What was produced? What should we repeat or change?"></textarea></label>
      ${latest.length?`<details><summary>Include proof decisions</summary><p>Choose the relevant proofs. Check dates before including an older version.</p>${latest.map(v=>`<label><input style="width:auto" type="checkbox" name="review" value="${v.id}"> ${esc(v.title)} · ${esc(v.filename)} · ${date(v.created)} · ${esc(v.status)}</label>`).join('')}</details>`:''}
      <button type="button" class="st-primary" data-report-build>Preview report</button>
      <div data-report-result></div>`);
    const build=d.querySelector('[data-report-build]'),result=d.querySelector('[data-report-result]');
    const valid=()=>d.isConnected&&snapshot===epoch&&org()===workspace;
    build.onclick=async()=>{
      if(!valid())return;
      const form=new FormData(d.querySelector('form')),chosen=new Set(form.getAll('project'));
      if(!chosen.size){result.textContent='Select at least one project.';return}
      const titles=roots.filter(f=>chosen.has(f.id)).map(f=>folderPath(f));
      for(let size=-1;size!==chosen.size;){size=chosen.size;for(const f of folders)if(chosen.has(f.parent))chosen.add(f.id)}
      const included=folders.filter(f=>chosen.has(f.id));
      const assets=state.brandAssets.filter(a=>a.organization_id===workspace&&included.some(f=>f.files.includes(a.id)));
      assets.push(...included.flatMap(docs));
      const selected=latest.filter(v=>form.getAll('review').includes(v.id));
      const counts=new Map();
      for(const v of selected)counts.set(v.status,(counts.get(v.status)||0)+1);
      build.disabled=true;result.textContent='Preparing report…';
      try{
        const records=[];
        for(const a of assets){
          if(!valid())return;
          let pic='';
          if(!a.folder&&/\.(png|jpg|jpeg|webp|pdf|svg|ai|eps|emb|dst)$/i.test(a.original_filename)){
            try{const tile=await brandPreviews.workspaceLogo(a);if(/^data:image\/(webp|png|jpeg);base64,/.test(tile.src))pic=`<img style="background:${tile.darkSurface?'#243643':'#f5f6f7'}" src="${esc(tile.src)}">`}catch{}
          }
          records.push(`<article>${pic}<b>${esc(a.name)}</b><p>${esc(a.original_filename)}</p><small>${esc(included.filter(f=>f.id===a.folder||f.files.includes(a.id)).map(folderPath).join(' · '))} · Uploaded ${date(a.created_at)}</small></article>`);
        }
        if(!valid())return;
        const report=`<!doctype html><meta charset="utf-8"><title>Project report</title><style>@page{margin:16mm}body{font:14px/1.5 system-ui;color:#172f38;margin:20px;overflow-wrap:anywhere}h1{line-height:1.1}h2{break-after:avoid;font-size:19px}article{break-inside:avoid;display:flow-root;border-top:1px solid #ccd6db;padding:14px 0}img{width:24%;height:80px;object-fit:contain;float:right;margin-left:10px}small{color:#455860}p{margin:4px 0;white-space:pre-line}</style>
        <small>PROJECT REPORT · ${esc(name)} · ${new Date().toLocaleDateString()}</small><h1>${esc(form.get('eventName')||titles.join(' · '))}</h1>
        <p>${esc(titles.join(' · '))}</p><p>${assets.length} linked files · ${selected.length} selected proofs</p>
        <b>${[...counts].map(([key,count])=>esc(key)+' '+count).join(' · ')}</b>
        <p>${esc(form.get('recap'))}</p>
        ${records.length?'<h2>Current project files</h2>'+records.join(''):''}
        ${selected.length?'<h2>Proof decisions</h2>'+selected.map(v=>`<article><b>${esc(v.title)} · ${esc(v.status)}</b>${reviews.filter(x=>x.id===v.id).sort((a,b)=>b.version-a.version).map(x=>`<p>Version ${Number(x.version)} · ${esc(x.filename)} · ${esc(x.status)} · ${x.decided?'Decided '+date(x.decided):'Created '+date(x.created)}</p>`).join('')}</article>`).join('')+'<small>Proof approval does not confirm production or delivery.</small>':''}`;
        result.innerHTML='<button type="button" disabled>Print / Save PDF</button><iframe title="Project report preview" style="width:100%;height:55vh;border:0"></iframe>';
        const frame=result.querySelector('iframe'),print=result.querySelector('button');
        frame.onload=()=>{print.disabled=false};
        frame.srcdoc=report;
        print.onclick=()=>{if(valid())frame.contentWindow.print()};
      }finally{build.disabled=false}
    };
  }
  const docStore=()=>sb.storage.from('project-documents');
  const formats='.pdf,.ai,.eps,.png,.jpg,.jpeg,.svg,.webp,.tif,.tiff,.psd,.indd,.zip,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.emb,.dst';
  const docs=f=>(f?.documents||[]).map(a=>({...a,folder:f.id,name:a.original_filename}));
  function rootOf(f){
    while(f?.parent)f=folders.find(x=>x.id===f.parent);
    return f?.id;
  }
  function reusable(f){
    const root=rootOf(f),client=index?.links[root];
    return folders.filter(x=>x.id!==f.id&&(rootOf(x)===root||(client&&index.links[rootOf(x)]===client))).flatMap(docs);
  }
  function documents(f){
    if(!Array.isArray(f?.documents))return '';
    return `<div class="st-bar"><h3>Documents</h3>${reusable(f).length?button('reuse-doc','Reuse artwork',f.id):''}</div>
      ${docs(f).map(a=>`<div class="st-row"><div class="st-grow" style="min-width:0;overflow-wrap:anywhere"><strong>${esc(a.name)}</strong>${projectRules.mismatch(numberOf(f),a.original_filename)?`<p class="error">Check job number. File shows ${esc(projectRules.mismatch(numberOf(f),a.original_filename))}, project shows ${esc(numberOf(f))}.</p>`:""}<p>Uploaded ${date(a.created_at)}${a.proof&&on('proofs')?' · '+esc(a.status)+' · v'+a.version:''}</p></div>
      <div class="st-buttons">${button('get-doc','Download',a.id)}
      ${on('proofs')?(a.proof?button('doc-review','View proof',a.proof):'')+(usable(a)?(projectRules.internal(a.original_filename)?'<details><summary>Internal document</summary>'+button('doc-proof','Use as proof…',a.id)+'</details>':button('doc-proof',a.proof?'New proof':'Send for approval',a.id,!a.proof)):'<small>Upload a PDF or image for review.</small>'):''}</div></div>`).join('')||'<p>Upload artwork here to keep it separate from the Brand Library.</p>'}`;
  }
  async function fetchDoc(a){
    const {data,error}=await docStore().download(a.file_path);
    if(error)throw error;
    return data;
  }
  async function saveDoc(form,id,rev){
    const folder=folders.find(f=>f.id===id),workspace=org();
    const source=form.elements.source?reusable(folder).find(a=>a.id===form.elements.source.value):null;
    const files=source?[new File([await fetchDoc(source)],source.name)]:Array.from(form.elements.art.files);
    const status=form.querySelector('[role=status]');
    for(const file of files){
      if(!file.name.trim().split('.').slice(0,-1).join(''))throw Error('Please name the file before uploading.');
      if(!file.size||file.size>52428800)throw Error('Choose nonempty files up to 50 MB each.');
      if(!formats.split(',').includes('.'+file.name.split('.').pop().toLowerCase())||!file.name.includes('.'))throw Error('Unsupported file type. Try a PDF or ZIP.');
    }
    for(const file of files){
      if(rev!==epoch||workspace!==org()||!form.closest('dialog')?.open)return;
      const name=file.name.replace(/[^a-zA-Z0-9_. -]/g,'_').trim().slice(-200);
      status.textContent='Saving '+file.name+'…';
      const {error}=await docStore().upload(workspace+'/'+id+'/'+crypto.randomUUID()+'/'+name,file,{upsert:false});
      if(error){status.textContent='';throw error;}
      if(form.elements.art){
        const rest=new DataTransfer();
        for(const item of Array.from(form.elements.art.files).slice(1))rest.items.add(item);
        form.elements.art.files=rest.files;
      }
    }
  }
  function projectPage(id,smart=false){
    const f=folders.find(x=>x.id===id);
    const sub=folders.filter(x=>x.parent===(f?.id||null)&&(f||matchesClient(x)));
    const files=state.brandAssets.filter(a=>f?.files.includes(a.id));
    const publishing=typeof magazine!=='undefined'&&magazine.enabled()&&!jobView&&!smart;
    return panel(`${f?button('folder','← Back',f.parent||''):''}
      <div class="st-bar"><div class="st-grow"><h2>${esc(f?projectTitle(f):label())}</h2><p>${f?(f.parent?esc(folderPath(f)):f.documents?f.documents.length+' documents · '+files.length+' library files':files.length+' linked '+(files.length===1?'file':'files')):publishing?'Choose a publication to work on its issues.':'Organize files without copying them.'}</p></div>
      <div class="st-buttons">${!publishing&&folders.length?button('project-report','Project report',id||''):''}${f?button('rename','Rename',id)+(f.documents?(!f.parent&&smartEnabled()&&canLink()?'<details><summary>Other file options</summary>'+button('upload-doc','Upload artwork',id)+button('add-file','Choose from Brand Library',id)+'</details>':button('upload-doc','Add files',id,true)+button('add-file','Choose from Brand Library',id)):button('add-file','Add file',id,true)):''}${publishing&&!f?'':!f&&smartEnabled()?'<button class="st-primary" data-sp="quick" data-sp-zone="quick">New project</button><button hidden data-st="new-folder" data-id="">Start blank</button>':button('new-folder',f?'New folder':'New project',id,!f)}</div></div>
      ${f?.documents&&canLink()?(!f.parent&&smartEnabled()?quickZone(f.id):'')+'<div data-smart-meta></div>':''}
      ${!index&&canLink()&&jobView?'<p>Client links could not load. Refresh to retry.</p>':''}
      ${index&&!f?`<div class="st-bar">${clientPicker(clientFilter,true)}
        <input style="flex:1 1 210px;min-width:0" type="search" data-project-search aria-label="Search projects" placeholder="Search by ${esc(numLabel())}, project or client">
        ${button('number-label','Number settings')}</div><p hidden data-search-empty>No matching projects.</p>`:''}
      ${index&&f&&!f.parent?`<div class="st-bar"><strong>Client · ${esc(clientName(f))}</strong>${index.links[id]===null?'':button('edit-number',(numberOf(f)?'Edit ':'Add ')+numLabel(),id)+button('link-client',index.links[id]?'Change client':'Link client',id)}</div>`:''}
      ${publishing?'<div data-magazine></div>':''}
      ${sub.map(x=>`<div class="st-row"><button class="st-grow st-name" data-st="folder" data-id="${x.id}">${workspaceIcon('projects')}${esc(projectTitle(x))}</button>${index&&!f?'<strong>'+esc(clientName(x))+'</strong>':''}<small>${x.files.length+(x.documents?.length||0)} files · ${folders.filter(t=>t.parent===x.id).length} folders</small></div>`).join('')}
      ${documents(f)}
      ${files.length&&f.documents?'<h3>Brand Library files</h3>':''}
      ${files.map(a=>`<div class="st-row"><div class="st-grow"><strong>${esc(a.name)}</strong><p>${esc(a.original_filename)}</p></div><div class="st-buttons"><button data-brand-download="${a.id}">Download</button>${on('proofs')&&usable(a)?button('new-proof','Create proof',a.id):''}${button('detach','Remove',a.id)}</div></div>`).join('')}
      ${!publishing&&!f?.documents&&!files.length&&!sub.length?`<p class="st-empty">${f?'Add a file from the Brand Library or create a folder.':index&&clientFilter?'No projects here yet. Choose New project to get started.':'Create a project for a job or campaign issue.'}</p>`:''}`);
  }
  const stateTag=v=>`<span class="st-state" data-status="${v.status}">${v.status}</span>`;
  let returnIssue='',emailAfterPublish='';
  const manualFields=()=>`
      <label>Approved by<input name="person" required maxlength="100" placeholder="Approver’s name"></label>
      <label>Approval method<select name="method" required><option value="">Select a method</option>
      ${['Email','Phone','In person','Text message','Internal sign-off','Other'].map(m=>`<option>${m}</option>`).join('')}</select></label>
      <label>Notes (optional)<textarea name="note" maxlength="1000" placeholder="Date, message or reference"></textarea></label>
  `;
  function manual(v){
    if(!manage()||!v?.media||!v.token||v.status!=='Awaiting review')return;
    const d=dialog('Record manual approval','manual',`
      <p><strong>${esc(v.title)}</strong> · Version ${v.version}<br>${esc(v.filename)}</p>
      ${manualFields()}
      <p>This closes the review link and stops future reminders. No email will be sent. Your account and the time will be recorded.</p>
      <label class="st-row"><input type="checkbox" required name="confirm" value="yes">I confirm this exact version is approved for production.</label>`,
      'Record approval',v.id);
    Object.assign(d.querySelector('form').dataset,{workspace:org(),version:v.version});
  }
  function proofPage(id){
    const list=versions.filter(v=>v.id===id);
    const v=list[0];
    if(!v){
      const unique=[...new Set(versions.map(x=>x.id))].map(key=>versions.find(x=>x.id===key));
      return panel(`<div class="st-bar"><div class="st-grow"><h2>Artwork reviews</h2><p>Share a link and track each decision.</p></div><div class="st-buttons">${button('proof','Refresh')}${!ads()||state.delegatedAccess?'':button('ad-proof','New ad proof')}${button('new-proof','Create proof','',true)}</div></div>
        ${unique.length?'<input type="search" data-find-proof aria-label="Search proofs" placeholder="Search by title or status">':''}
        ${unique.map(x=>`<div class="st-row"><div class="st-grow"><button class="st-name" data-st="proof" data-id="${x.id}">${esc(x.title)}</button><p>Version ${x.version} · ${date(x.created)}</p></div>${stateTag(x)}${button('proof','Open',x.id)}</div>`).join('')||'<p class="st-empty">Choose a file from the Brand Library to start your first review.</p>'}`);
    }
    return panel(`<div class="st-stack">${'<div>'+button('proof','← All proofs')+(v.document_folder&&canLink()?button('return-project','Back to project',v.document_folder):'')+(returnIssue?button('return-issue','Back to issue',returnIssue):'')+'</div>'}
      <div class="st-bar"><div class="st-grow"><h2>${esc(v.title)}</h2><p>Version ${v.version} · ${esc(v.filename)}</p></div>${stateTag(v)}</div>
      <div class="proof-focus"><div data-current-art>Loading artwork…</div><aside class="st-stack">
      ${v.decided?`<div class="st-feedback"><strong>${esc(v.reviewer)}</strong><p class="st-note">${esc(v.feedback)}</p></div>`:''}
      ${v.token?`<label>Review link<input readonly data-link value="${location.origin}/review.html#${v.token}"></label>
      <p>Anyone with this link can respond once until ${new Date(v.expires).toLocaleString('en-US',{timeZone:'America/Chicago',dateStyle:'medium',timeStyle:'short'})} Central. Share it only with the intended reviewer.</p>
      <div class="st-buttons">${button('email','Email proof',id,true)}${v.media&&v.status==='Awaiting review'?button('manual','Record manual approval',id):''}${button('copy','Copy link')}${button('revoke','Revoke link',id)}<span role="status"></span></div>`:''}
      <div class="st-buttons">${button('revise','New version',id)}${button('proof','Refresh',id)}</div>
      </aside></div></div>
      <details class="proof-history"><summary>Version history and comments (${list.length})</summary>
      ${list.map(x=>`<div class="st-row"><div class="st-grow"><strong>Version ${x.version}</strong> · ${date(x.created)}<p>${esc(x.filename)}</p>
      ${x.decided?`<div class="st-feedback">${esc(x.reviewer)} · ${esc(new Date(x.decided).toLocaleString())}<p class="st-note">${esc(x.feedback)}</p></div>`:''}</div>${stateTag(x)}${button('preview','View',x.version)}</div>`).join('')}</details>`);
  }
  async function render(view,id='',target=''){
    const rev=++epoch,composeMail=view==='proofs'&&id&&emailAfterPublish===id;
    emailAfterPublish='';
    content.innerHTML=ready;
    try{
      const data=view==='projects'?await readFolders(rev):await api('list');
      if(rev!==epoch)return;
      current=id;
      if(view==='projects'){
        folders=data;
        const byId=new Map(data.map(f=>[f.id,f]));
        const isIssue=f=>{
          while(f?.parent)f=byId.get(f.parent);
          return f?.issue;
        };
        if(jobView)folders=data.filter(f=>!isIssue(f));
        else if(jobs())folders=data.filter(f=>isIssue(f)!==false);
        const root=folders.find(f=>f.id===id);
        const smart=!jobView&&magazine.enabled()&&root?.documents&&smartEnabled()
          ?await api('get',{folder:rootOf(root)},'ditto_smart_projects').catch(()=>null):null;
        if(rev!==epoch)return;
        content.innerHTML=projectPage(id,!!smart?.details);
        if(!id&&jobView&&smartEnabled())content.querySelector('.st-panel').dataset.spZone='quick';
        const info=content.querySelector('[data-smart-meta]');
        const path=smartProof;smartProof='';
        if(info&&id){
          (smart?Promise.resolve(smart):api('get',{folder:id},'ditto_smart_projects')).then(meta=>{
            if(rev!==epoch||!info.isConnected||!meta?.details)return;
            const heading=magazine.enabled()?[meta.client,meta.number].filter(Boolean).map(esc).join(' · '):'';
            info.innerHTML=`<div class="st-row"><div class="st-grow"><strong>${heading||'Project details'}</strong><p>${Object.entries(meta.details).filter(([,v])=>v).map(([k,v])=>esc(k)+' · '+esc(String(v))).join(' &nbsp; / &nbsp; ')}</p></div><button type="button" data-sp="edit" data-folder="${esc(id)}">Edit details</button></div>`;
          }).catch(()=>{});
          if(path&&on('proofs')){
            const folder=folders.find(f=>f.id===id),doc=docs(folder).find(x=>x.file_path===path);
            if(doc)compose(doc.id,null,folder);
          }
        }
        const host=content.querySelector('[data-magazine]');
        if(host)magazine.mount(host,id,next=>render('projects',next),!!folders.find(f=>f.id===id)?.parent,null,target);
        else if(target){
          const button=[...content.querySelectorAll('[data-st=get-doc]')].find(b=>b.dataset.id===target);
          const row=button?.closest('.st-row');
          if(row){row.classList.add('dash-focus');row.scrollIntoView({block:'center'});button.focus({preventScroll:true})}
        }
      }
      else{
        versions=data;content.innerHTML=proofPage(id);
        if(composeMail)approvalMail.open(versions.find(x=>x.id===id&&x.token));
        const search=content.querySelector('[data-find-proof]');
        if(search)search.oninput=()=>{
          for(const row of content.querySelectorAll('.st-row'))row.hidden=!row.textContent.toLowerCase().includes(search.value.trim().toLowerCase());
        };
        const art=content.querySelector('[data-current-art]');
        if(art)try{
          const images=await api('preview',{proof:id,version:versions.find(v=>v.id===id).version});
          if(rev===epoch&&images?.length)showPages(art,images);
          else if(rev===epoch)art.textContent='No preview available.';
        }catch{art.textContent='Preview unavailable. Refresh to retry.';}
      }
    }catch(e){if(rev===epoch)content.innerHTML=panel('<p>'+esc(e.message)+'</p>'+button(view==='projects'?'folder':'proof','Retry',id));}
  }
  function linkFile(f){
    const available=state.brandAssets.filter(a=>!f.files.includes(a.id));
    dialog('Add file','attach',available.length?pickFiles(available):'<p>No more library files to add.</p>'+button('library','Brand Library'),available.length?'Add file':'',f.id);
  }
  function compose(id,old,folder,source){
    const files=(folder?docs(folder):state.brandAssets).filter(usable).filter(a=>!folder||a.id===id||!projectRules.internal(a.original_filename));
    if(folder&&files.some(a=>a.id===id&&projectRules.internal(a.original_filename))&&!confirm('This looks like internal paperwork. Continue to the proof preview only if you intend to share this document.'))return;
    const a=files.find(a=>a.id===id);
    const d=dialog(old?'New version':'Create proof','publish',
      files.length?`<label>Proof title<input required name="name" maxlength="140" ${old?'readonly':''} value="${esc(old?.title||a?.name?.slice(0,140))}"></label>
        ${folder?pickFiles(files,id).replace('Brand Library file','Project document'):pickFiles(files,id)}<p>${old?'A new version closes the previous link. ':''}Every page will be visible to anyone with the link. Check the preview before sharing.</p>
        <div data-images></div>`:'<p>'+(folder?'Add artwork to this project first. Internal paperwork is excluded.':'Upload a PDF, compatible Illustrator file or image to your Brand Library first.')+'</p>'+button('library','Brand Library'),
      files.length?(folder?'Continue to email':'Create review link'):'',old?.id||'');
    if(folder)d.querySelector('form').dataset.folder=folder.id;
    const form=d.querySelector('form');
    if(!files.length)return;
    if(source)form.projectSource=source;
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
        source=await brandPreviews.openSource(asset,folder?await fetchDoc(asset):await brandPreviews.original(asset));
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
  document.addEventListener('input',e=>{
    if(!e.target.matches('[data-project-search]'))return;
    const q=e.target.value.toLowerCase().replace(/[\s#-]+/g,'');
    let hits=0;
    for(const b of content.querySelectorAll('[data-st=folder]')){
      const item=folders.find(x=>x.id===b.dataset.id);
      const match=[projectTitle(item),clientName(item),numberOf(item)].some(v=>v.toLowerCase().replace(/[\s#-]+/g,'').includes(q));
      b.closest('.st-row').style.display=match?'':'none';
      if(match)hits++;
    }
    content.querySelector('[data-search-empty]').hidden=!q||hits>0;
  });
  document.addEventListener('change',e=>{
    if(e.target.matches('[data-client-filter]')){
      clientFilter=e.target.value;content.innerHTML=projectPage('');
      if(smartEnabled())content.querySelector('.st-panel').dataset.spZone='quick';
    }
    if(e.target.closest('[data-st-form=configure]'))syncFeatures(e.target.form);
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
      if(st==='project-report')await projectReport(id);
      if(st==='return-issue'){nextId=id;show('projects');}
      if(st==='folder')await render('projects',id);
      if(st==='proof')await render('proofs',id);
      const here=folders.find(x=>x.id===current);
      if(st==='return-project'){nextId=id;show('jobs');}
      if(st==='upload-doc')dialog('Upload artwork','save-doc',`<label>Choose files for ${esc(f.name)}<input type="file" name="art" multiple required accept="${formats}"></label><p>Up to 50 MB each. Use a PDF or image for approval. Originals stay in this project.</p><span role="status"></span>`,'Upload',id);
      if(st==='reuse-doc')dialog('Reuse artwork','save-doc',`<label>Copy from<select name="source" required><option value="">Choose a document</option>${reusable(f).map(a=>`<option value="${a.id}">${esc(folderPath(folders.find(x=>x.id===a.folder)))} · ${esc(a.name)} · ${date(a.created_at)}</option>`).join('')}</select></label><p>Creates a separate copy. Prior approvals stay with the original.</p><span role="status"></span>`,'Copy to project',id);
      if(st==='get-doc'){
        const a=docs(here).find(x=>x.id===id),blob=await fetchDoc(a);
        if(rev!==epoch)return;
        const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download=a.name;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      }
      if(st==='doc-proof')compose(id,null,here);
      if(st==='doc-review'){nextId=id;show('proofs');}
      if(st==='ad-proof')await mediaLibrary.upload();
      if(st==='revise'&&old?.media)await mediaLibrary.revise(id);
      else if(st==='revise'&&old?.document_folder){
        jobView=true;
        const all=await readFolders(rev);if(rev!==epoch)return;
        folders=all;
        const list=all.filter(f=>!all.find(x=>x.id===rootOf(f))?.issue);
        folders=list;
        const folder=list.find(x=>x.id===old.document_folder);
        if(!folder?.documents)throw Error('Project documents unavailable.');
        compose('',old,folder);
      }
      else if(st==='new-proof'||st==='revise')compose(id,old,null,st==='new-proof'&&state.currentView==='projects'&&here?.documents&&canLink()?here:null);
      if(st==='email')await approvalMail.open(versions.find(v=>v.id===id),returnIssue);
      if(st==='copy'){
        const input=content.querySelector('[data-link]');input.select();
        try{await navigator.clipboard.writeText(input.value);if(rev===epoch)content.querySelector('[role=status]').textContent='Link copied';}
        catch{if(rev===epoch)content.querySelector('[role=status]').textContent='Copy the selected link.';}
      }
      if(st==='preview'){
        const images=await api('preview',{proof:current,version:Number(id)});
        if(rev===epoch)showPages(dialog('Version '+id,'','<div data-images></div>').querySelector('[data-images]'),images);
      }
      if(st==='manual')manual(versions.find(x=>x.id===id));
      if(st==='revoke'&&confirm('Close this link? It cannot be reopened.')){
        await api('revoke',{proof:id,version:old.version});if(rev===epoch)render('proofs',id);
      }
      if(st==='client-projects'){
        const agency=state.delegatedAccess?.partnerOrganizationId;
        if(agency)await returnToAgencyWorkspace('clients');
        if((!agency||org()===agency)&&canLink()){clientFilter=id;nextId='';show('jobs');}
      }
      if(st==='number-label')dialog('Project number settings',st,`<label>Label for ${esc(state.organization.name)}<input name="label" maxlength="30" value="${esc(numLabel())}" placeholder="Project #"></label><small>Examples include Job #, PO # and N #. Changing this label keeps all existing numbers.</small>`,'Save');
      if(st==='edit-number')dialog(f.name,st,numberField(f)+`<input type="hidden" name="prior" value="${esc(numberOf(f))}">`,'Save',id);
      if(st==='link-client'&&index&&f&&!f.parent)
        dialog('Client for '+f.name,st,clientPicker(index.links[id]||'')+`<input type="hidden" name="previous" value="${esc(index.links[id]||'')}">`,'Save',id);
      if(st==='new-folder'||st==='rename')dialog(st==='rename'?'Rename':id?'New folder':'New project',st,
        `<label>Name<input name="name" maxlength="100" required value="${esc(st==='rename'?f.name:'')}"></label>${index&&!id&&st==='new-folder'?numberField()+clientPicker(clientFilter):''}`,'Save',id);
      if(st==='add-file'&&content.querySelector('[data-mag-add]')){content.querySelector('[data-mag-add]').click();return;}
      if(st==='add-file'){if(!jobView&&magazine.enabled())throw Error('The issue picker is unavailable. Refresh and try again.');linkFile(f);}
      if(st==='file-folder'){
        jobView=true;
        const all=await readFolders(rev);if(rev!==epoch)return;
        folders=all;
        const list=all.filter(f=>!all.find(x=>x.id===rootOf(f))?.issue);
        folders=list;
        dialog('Add to folder','place',list.length?`<label>Destination<select name="folder">${list.map(x=>`<option value="${x.id}">${esc(folderPath(x))}</option>`).join('')}</select></label>`:'<p>Create a project first.</p>'+button('open-projects','Open projects'),list.length?'Add file':'',id);
      }
      if(st==='open-projects')show('jobs');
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
      if(action==='manual'){
        if(org()!==form.dataset.workspace)throw Error('Workspace changed.');
        await api('manual',{...args,proof:id,version:Number(version)},'ditto_manual_art');
        form.closest('dialog').close();
        if(rev===epoch){
          if(state.currentView==='proofs'&&current===id)await render('proofs',id);
          else studio.openProof(id);
        }
        return;
      }
      if(action==='configure'){
        form.querySelector('[role=status]').textContent='';form.querySelector('[role=alert]').textContent='';
        const update={...options,label:args.label.trim()||'Projects'};
        for(const input of form.querySelectorAll('[type=checkbox]'))update[input.name]=input.checked;
        if(directAdmin()){
          update.jobs=update.projects;
          update.projects=update.jobs||update.publishing;
        }
        if(on('proofs')&&!update.proofs&&!confirm('Pause all active proof links in this workspace?'))return;
        const saved=await api('configure',update);
        if(rev!==epoch)return;
        options=saved;applyRoleView();
        const section=form.closest('.st-panel');
        section.outerHTML=settings();
        const fresh=content.querySelector('[data-st-form=configure]');
        syncFeatures(fresh);
        fresh.closest('details').open=true;fresh.querySelector('[role=status]').textContent='Features saved';
        return;
      }
      if(action==='save-doc'){
        const modal=form.closest('dialog'),close=modal.querySelector('[data-st=close]');
        close.disabled=true;modal.oncancel=e=>e.preventDefault();
        try{await saveDoc(form,id,rev);}
        finally{close.disabled=false;modal.oncancel=null;}
        if(rev===epoch){form.closest('dialog')?.close();render('projects',id);}
        return;
      }
      if(action==='publish'){
        if(form.projectSource?.files.includes(args.asset))args.source_folder=form.projectSource.id;
        if(form.dataset.folder){args.folder=form.dataset.folder;args.document=args.asset;delete args.asset;}
        if(!form.pages)return;
        form.elements.asset.disabled=true;
        const proof=await api('publish',{...args,proof:id||null,version:version||null,images:form.pages});
        if(rev===epoch){
          if(args.document)emailAfterPublish=proof;
          nextId=proof;show('proofs');
        }
        return;
      }
      const result=action==='number-label'?await assignment('label',args):
        action==='edit-number'?await assignment('number',{...args,folder:id}):
        action==='link-client'?await assignment('link',{...args,folder:id}):
        action==='new-folder'&&!id&&(args.client||args.number?.trim())?await assignment('create',args):
        await api({'new-folder':'create_folder',place:'attach'}[action]||action,
        action==='place'?{folder:args.folder,asset:id}:{...args,folder:id||null});
      if(rev!==epoch)return;
      form.closest('dialog').close();
      if(clientFilter&&(action==='link-client'||(action==='new-folder'&&!id)))clientFilter=args.client||'none';
      if(action==='place'){nextId=args.folder;show('jobs');}
      else render('projects',action==='new-folder'?result:id);
    }catch(e){if(rev===epoch)report(form,e);}
    finally{btn.disabled=false;if(form.elements.asset)form.elements.asset.disabled=false;}
  });
  return {publishing,jobs,ads,openJob:(id,target='')=>{dashboardTarget=target;nextId=id;show('jobs')},smartEnabled,smartZone,quickZone,manualFields,manual,actions,load,on,canLink,openMedia:(id,pages)=>{dashboardTarget=id;show(pages?'publicationlibrary':'adlibrary')},openIssue:(id,target='')=>{dashboardTarget=target;nextId=id;show('projects')},openProof:(id,issue='')=>{returnIssue=issue;nextId=id;show('proofs')}};
})();
