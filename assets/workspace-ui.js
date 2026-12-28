// Workspace presentation only. Commands continue through the existing workflow handlers.
function designCard(t, compact=false, saved=false) {
  const published=t.status==='published', spec=t.production_spec;
  const id=html(t.id), name=html(t.name), category=html(t.library_category||'General');
  const format=html((spec?.format||'pdf').toUpperCase());
  const size=spec?.width && spec?.height ? html(spec.width)+' × '+html(spec.height)+(format==='PDF'?' in':' px') : category;
  const target=published?'data-personalize-template':'data-open-template';
  return `<article class="design-card">
    <button class="design-art" ${target}="${id}" aria-label="${published?'Personalize':'Set up'} ${name}" ${published?'data-cover="'+id+'"':''}>
      <span>${workspaceIcon('templates')}${format}</span>
    </button>
    <div class="design-body"><div class="design-title"><strong>${name}</strong>${!compact&&state.isAdmin?`<span class="pill" data-status="${html(t.status)}">${html(t.status)}</span>`:''}</div>
      <small>${size} · ${format}</small>
      ${compact?'':`${t.description?`<p class="muted">${html(t.description)}</p>`:''}
      ${state.isAdmin&&!saved?`<details><summary>Category · ${category}</summary><div class="category-editor"><input data-template-category-input="${id}" list="templateCardCategoryOptions" maxlength="80" value="${category}" aria-label="Category for ${name}"><button type="button" class="btn outline" data-save-template-category="${id}">Save category</button></div></details>`:''}`}
      <div class="workflow-actions">
        ${!compact&&!saved&&state.isAdmin?`<button class="btn outline" data-open-template="${id}">${published?'View template':'Set up template'}</button>`:''}
        ${published?`<button class="${compact?'text-link':'btn'}" data-personalize-template="${id}">Personalize ${compact?'→':''}</button>${compact?'':libraryToggleButton('template',t.id)}`:''}
      </div></div></article>`;
}

function templateLibrary(){
  return `<div class="page-heading"><div><h2>Templates</h2><p>${state.isAdmin?'Manage drafts and published designs for your team.':'Choose a design to personalize with your details.'}</p></div>
    ${state.isAdmin?'<button class="btn" data-new-template aria-controls="addDesign" aria-expanded="false">＋ New template</button>':''}</div>
    ${state.isAdmin?'<div id="addDesign" hidden>'+uploadPanel()+'</div>'+categoryDatalist('templateCardCategoryOptions'):''}
    <div class="design-tools"><label class="find-design">${workspaceIcon('search')}<input type="search" id="designQuery" aria-label="Search templates" placeholder="Search templates"></label>
      <select id="designFormat" aria-label="Filter by format"><option value="">All formats</option>${[...new Set(state.templates.map(t=>t.production_spec?.format||'pdf'))].map(f=>specOption(f,f.toUpperCase())).join('')}</select>
      ${state.isAdmin?'<select id="designStatus" aria-label="Filter by status"><option value="">All statuses</option><option value="published">Published</option><option value="testing">Testing</option><option value="draft">Draft</option></select>':''}
      <select id="designOrder" aria-label="Sort templates"><option value="recent">Recently updated</option><option value="name">Name A–Z</option></select>
    </div><div class="designs" id="designGrid"></div><div id="designPages"></div>`;
}

function populateDesigns(page=1){
  const grid=document.getElementById('designGrid');
  if(!grid)return;
  const term=document.getElementById('designQuery').value.trim().toLowerCase();
  const format=document.getElementById('designFormat').value;
  const status=document.getElementById('designStatus')?.value;
  const list=state.templates.filter(t=>(!format||(t.production_spec?.format||'pdf')===format)&&(!status||status===t.status)&&
    [t.name,t.description,t.library_category||'General'].join(' ').toLowerCase().includes(term));
  if(document.getElementById('designOrder').value==='name')list.sort((a,b)=>a.name.localeCompare(b.name));
  const start=(page-1)*6, batch=list.slice(start,start+6);
  grid.innerHTML=batch.map(t=>designCard(t)).join('');
  const empty=state.templates.length?'No templates match these filters.':state.isAdmin?'Upload a PDF to create your first template.':'No templates have been published yet.';
  document.getElementById('designPages').innerHTML=`<p role="status">${list.length?'Showing '+(start+1)+'–'+(start+batch.length)+' of '+list.length+' templates':empty}</p>
    ${list.length>6?`<button class="btn outline" data-batch="${page-1}" ${page===1?'disabled':''}>Previous</button><button class="btn outline" data-batch="${page+1}" ${start+6>=list.length?'disabled':''}>Next</button>`:''}`;
  observeDesigns();
}

// Only request visible published covers, two at a time. Keep data in memory per workspace.
const coverCache=new Map();
let coverWatcher, coverScope='', coverJobs=[], coversActive=0;
async function drainCovers(){
  while(coversActive<2 && coverJobs.length){
    const button=coverJobs.shift();
    if(!button.isConnected)continue;
    const scope=coverScope,id=button.dataset.cover;
    const t=state.templates.find(t=>t.id===id&&t.status==='published');
    if(!t)continue;
    const key=id+':'+t.revision;
    coversActive++;
    try{
      let src=coverCache.get(key);
      if(!src){
        const result=await templateRequest('personalize',{template_id:id});
        if(scope!==coverScope||!result.preview||result.template?.id!==id)continue;
        src='data:image/png;base64,'+result.preview;
        if(coverCache.size>=12)coverCache.delete(coverCache.keys().next().value);
        coverCache.set(key,src);
      }
      if(!button.isConnected)continue;
      const img=new Image();
      img.alt='';img.decoding='async';img.src=src;
      await img.decode();
      if(button.isConnected&&scope===coverScope)button.replaceChildren(img);
    }catch{/* The format label and normal open action stay available. */}
    finally{coversActive--;}
  }
}
function observeDesigns(){
  coverWatcher?.disconnect();
  coverJobs=[];
  const scope=[state.userId,state.organization?.id,state.isAdmin,state.previewAsUser].join(':');
  if(scope!==coverScope){coverScope=scope;coverCache.clear();}
  if(!window.IntersectionObserver)return;
  coverWatcher=new IntersectionObserver((entries,observer)=>{
    for(const entry of entries)if(entry.isIntersecting){
      observer.unobserve(entry.target);
      coverJobs.push(entry.target);
    }
    drainCovers();
  });
  content.querySelectorAll('[data-cover]').forEach(el=>coverWatcher.observe(el));
}

async function pendingReviews(root){
  // Mirror the Requests view: never offer review of one's own or superseded proof.
  try{
    const {data,error}=await sb.from('ditto_requests')
      .select('id,asset_id,revision,created_at,templates(name,revision,status),profiles!ditto_requests_user_id_fkey(full_name)')
      .eq('organization_id',state.organization.id).eq('status','pending').neq('user_id',state.userId)
      .order('created_at',{ascending:false}).limit(20);
    if(error||!root.isConnected)return;
    const rows=data.filter(r=>r.asset_id||(r.templates?.status==='published'&&r.templates.revision===r.revision)).slice(0,3);
    if(!rows.length)return;
    root.innerHTML=`<div class="section-heading"><h3>Waiting for your approval</h3><button class="text-link" data-route="requests">All requests →</button></div>`+
      rows.map(r=>`<div class="file-line"><div><strong>${html(r.templates?.name||'Template')}</strong><small>${html(r.profiles?.full_name||'Team member')} · ${r.asset_id?'Print request':'Proof'} · ${new Date(r.created_at).toLocaleDateString()}</small></div>
        <span class="review-status">Needs review</span><button class="btn outline" data-review-id="${html(r.id)}">Review</button></div>`).join('');
    root.hidden=false;
  }catch{/* The full requests page remains independently accessible. */}
}

function mountWorkspace(view){
  const name=state.profile?.full_name||state.profile?.email||'My profile';
  document.getElementById('accountName').textContent=name;
  const initials=name.trim().split(/\s+/).map(word=>word[0]).slice(0,2).join('').toUpperCase();
  shell.querySelectorAll('.user-initials').forEach(el=>el.textContent=initials);
  document.getElementById('organizationEyebrow').textContent=state.organization?.name||'Workspace';
  markWorkspaceView(view);
  const pending=document.getElementById('pendingReviews');
  if(pending&&state.isAdmin&&!state.delegatedAccess)pendingReviews(pending);
  if(view==='templates')populateDesigns();
  else observeDesigns();
}
function markWorkspaceView(view){
  const section=view==='clienthome'?'home':view==='personalize'?'templates':view;
  shell.querySelectorAll('.nav button').forEach(el=>{
    el.classList.toggle('active',el.dataset.view===section);
    if(el.dataset.view===section)el.setAttribute('aria-current','page');
    else el.removeAttribute('aria-current');
  });
}
content.addEventListener('input',e=>{
  if(e.target.closest('.design-tools'))populateDesigns();
});
content.addEventListener('click',e=>{
  const target=e.target.closest('button');
  if(!target)return;
  const d=target.dataset;
  if(d.route)show(d.route);
  if('newTemplate' in d&&state.isAdmin){
    if(!document.getElementById('addDesign'))show('templates');
    const panel=document.getElementById('addDesign');
    if(!panel)return;
    panel.hidden=!panel.hidden;
    content.querySelector('[data-new-template]').setAttribute('aria-expanded',String(!panel.hidden));
    if(!panel.hidden)document.getElementById('templateFile').focus();
  }
  if(d.batch){
    populateDesigns(Number(d.batch));
    const first=content.querySelector('.design-art');
    first?.focus({preventScroll:true});first?.scrollIntoView({block:'start'});
  }
  if(d.reviewId){
    show('requests');
    const root=document.getElementById('requestRows');
    if(!root)return;
    const observer=new MutationObserver(()=>{
      observer.disconnect();
      const row=[...root.querySelectorAll('.request-item')].find(item=>item.dataset.id===d.reviewId);
      if(row){row.tabIndex=-1;row.focus();row.scrollIntoView({block:'center'});}
    });
    observer.observe(root,{childList:true});
  }
  if(d.scale){
    const stage=content.querySelector('.proof-stage');
    const zoom=Math.min(300,Math.max(100,Number(stage.dataset.zoom||100)+Number(d.scale)*25));
    stage.dataset.zoom=zoom;
    stage.querySelector('img').style.width=zoom+'%';
    content.querySelector('.proof-scale output').textContent=zoom+'%';
    content.querySelector('[data-scale="-1"]').disabled=zoom===100;
    content.querySelector('[data-scale="1"]').disabled=zoom===300;
  }
});
