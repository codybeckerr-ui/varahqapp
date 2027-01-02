const agencyWorkspace = { clients: [], loading: false, showCreateClient: false, busy: false, query: '', industry:'', members: [], templates: [], generatedAssets: [], brandAssets: [] };

const workspacePaths = {
  home:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  clients:'M4 21V3h11v18M15 10h5v11M2 21h20M8 8h3M8 12h3M8 16h3',
  templates:'M5 3h10l4 4v14H5z M14 3v5h5M9 12h6M9 16h4',
  builder:'M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4',
  brandkit:'M3 5h7l2 3h9v12H3z M3 11h18',
  profile:'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21v-2a8 6 0 0 1 16 0v2',
  requests:'M4 4h16v13H9l-5 4z M8 9h8M8 13h5',
  approvals:'M5 3h14v18H5z M8 12l3 3 5-6',
  team:'M15 20v-2a6 5 0 0 0-12 0v2M12.5 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0M16 4q6 3 0 6M17 13q5 1 4 7',
  reports:'M4 4v16h17M9 15v-4M14 15V5M19 15V9',
  storage:'M4 4h16l2 10v6H2v-6z M2 14h20M6 17h2',
  settings:'M3 7h5m4 0h9M3 17h9m4 0h5M12 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M16 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  mylibrary:'M6 3h12v18l-6-4-6 4z',
  downloads:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
  arrow:'M5 12h14m-6-6 6 6-6 6'
};
function workspaceIcon(key) {
  return `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${workspacePaths[key]}"/></svg>`;
}
function refreshNavIcons(nav) {
  for (const [view, button] of Object.entries(nav)) {
    if (!button.querySelector('svg')) button.insertAdjacentHTML('afterbegin', workspaceIcon(view));
  }
}

// Layout preferences contain card IDs only. Rebuild content from current permissions on every render.
const homeChoices = new Map();
let teamHome=null;
async function loadTeamHome(workspace){
  teamHome=null;
  if(state.delegatedAccess||state.organization.organization_type==='partner')return;
  try {
    const {data,error}=await sb.rpc('ditto_home',{workspace});
    if(!error&&state.organization.id===workspace)teamHome={workspace,data};
  }catch{} // A preference failure should never block sign-in.
}
function employeeHomeSettings(){
  if(state.delegatedAccess||state.organization.organization_type==='partner')return '';
  if(teamHome?.workspace!==state.organization.id)return '<p>Employee Home settings unavailable. Refresh to retry.</p>';
  return homeLayout('team',{
    ...(studio.on('templates')?{templates:{label:'Templates',visible:true}}:{}),
    ...(studio.on('downloads')?{recent:{label:'Recent files',visible:true}}:{}),
    ...(studio.on('templates')&&studio.on('mylibrary')?{favorites:{label:'Saved templates',visible:false}}:{}),
    ...(studio.on('requests')?{requests:{label:'Approvals and requests',visible:false}}:{}),
    actions:{label:'Quick actions',visible:true},metrics:{label:'Workspace totals',visible:false}
  });
}
async function saveTeamHome(form,layout){
  const workspace=state.organization.id;
  const msg=form.querySelector('[role=alert]');
  if(form.busy)return;
  form.busy=true;msg.textContent='Saving…';
  try{
    const {data,error}=await sb.rpc('ditto_home',{workspace,layout});
    if(error)throw error;
    if(workspace!==state.organization.id)return;
    teamHome={workspace,data};
    const box=form.closest('details');
    const temp=document.createElement('div');temp.innerHTML=employeeHomeSettings();
    const next=temp.querySelector('form');
    next.querySelector('[role=alert]').textContent=data?'Employee default saved.':'Employee default reset.';
    if(box)form.replaceWith(next);
  }catch{msg.textContent='Could not save the layout. Please retry.';}
  finally{form.busy=false;}
}
const dashboardKey=role=>['ditto.home.v1',state.userId,state.organization.id,role].join(':');
async function loadPersonalDashboards(workspace){
  if(state.delegatedAccess)return;
  const roles=state.isAdmin?[state.organization.organization_type==='partner'?'agency':'company','employee']:['employee'];
  await Promise.all(roles.map(async audience=>{
    const key=dashboardKey(audience);
    try{
      const {data,error}=await sb.rpc('dashboard_views',{workspace,audience});
      if(error||workspace!==state.organization.id||key!==dashboardKey(audience))return;
      if(data&&typeof data==='object'&&!Array.isArray(data)){
        homeChoices.set(key,data);
        try{localStorage.setItem(key,JSON.stringify(data))}catch{}
      }
    }catch{}
  }));
}
const activeDashboards=new Map();
function dashboard(role,cards){
  const key=dashboardKey(role);
  let config=homeChoices.get(key);
  if(!config)try{config=JSON.parse(localStorage.getItem(key))}catch{}
  const defaults=role==='employee'&&teamHome?.workspace===state.organization.id?teamHome.data:null;
  const links=[...document.querySelectorAll('.nav [data-view]')].filter(b=>!b.hidden&&b.dataset.view!=='home');
  const layouts=Array.isArray(config?.layouts)?config.layouts.slice(0,4).filter(x=>x&&typeof x==='object'):[];
  if(!layouts.length)layouts.push({name:'My dashboard',...(config?.order?config:{})});
  const index=Number.isInteger(config?.index)&&layouts[config.index]?config.index:0;
  const active=layouts[index];
  const shortcuts=links.filter(b=>!Array.isArray(active.shortcuts)||active.shortcuts.includes(b.dataset.view));
  cards.shortcuts={label:'Shortcuts',body:`<section class="dash-tile"><h3>Shortcuts</h3><div class="st-buttons studio">${shortcuts.map(b=>`<button type="button" onclick="show('${b.dataset.view}')">${html(b.textContent)}</button>`).join('')}</div></section>`};
  cards.notes={label:'Personal notes',body:`<section class="dash-tile"><h3>Personal notes</h3><p class="dash-notes">${html(active.notes||'Add a note in Edit dashboard.')}</p></section>`};
  const clients=role==='agency'?agencyWorkspace.clients.filter(c=>c.status==='active'&&c.access?.can_view):[];
  if(role==='agency'){
    cards.pinned={label:'Favorite clients',body:`<section class="dash-tile"><h3>Favorite clients</h3><div class="studio st-buttons">
      ${clients.filter(c=>Array.isArray(active.pinned)&&active.pinned.includes(c.id)).map(c=>`<button type="button" data-client-details="${html(c.id)}">${html(agencyClientOrganization(c)?.name)}</button>`).join('')||'Select clients in Edit dashboard.'}</div></section>`};
    if(studio.smartEnabled())cards.quickProject={label:'New project',body:`<section class="dash-tile">${studio.quickZone()}</section>`};
    if(studio.smartEnabled())cards.smartProjects={label:'Import multiple projects',body:`<section class="dash-tile">${studio.smartZone()}</section>`};
    cards.upload={label:'Import brand files',body:`<section class="dash-tile"><h3>Import brand files</h3><button class="btn outline" data-smart-import="agency">Import client artwork</button></section>`};
  }
  const tile=(id,label,source)=>{
    cards[id]={label,source,body:`<section class="dash-tile"><h3>${html(label)}</h3><div data-work-list="${id}" data-source="${source}">Loading…</div></section>`};
  };
  if(links.some(b=>b.dataset.view==='brandkit'))tile('brandFiles','Recent brand files','brand');
  if(role==='agency'||(role==='company'&&studio.publishing())){
    const publisher=studio.publishing();
    if(publisher){
      for(const [id,label] of Object.entries({issues:'Active issues',deadlines:'Artwork deadlines',printDates:'Print dates',layouts:'Issue layouts',missing:'Missing artwork',published:'Published issues'}))tile(id,label,'issues');
      if(studio.on('proofs'))for(const [id,label] of Object.entries({reviews:'Pending proofs',changes:'Changes requested',ready:'Approved proofs',expired:'Expired proofs'}))tile(id,label,'issues');
      if(studio.ads())tile('recentAds','Recent client ads','media');
      tile('recentPages','Recent magazine pages','media');
    }
    if(!publisher&&studio.ads())tile('recentAds','Recent client ads','media');
    {
      if(role==='agency'&&studio.jobs()){
        tile('jobs','Client projects','projects');
        tile('jobFiles','Recent project uploads','projects');
        tile('unassigned','Projects without a client','projects');
      }
      if(!publisher&&studio.on('proofs'))for(const [id,label] of Object.entries({reviews:'Pending proofs',changes:'Changes requested',ready:'Approved proofs',expired:'Expired proofs'}))tile(id,label,'proofs');
    }
    if(role==='agency')tile('incoming','Client uploads to review','incoming');
    if(role==='agency')tile('newClients','Recently added clients','clients');
    if(role==='agency'&&studio.on('approvals'))tile('templateQueue','Template reviews','clients');
  }
  if(role==='company'&&!studio.publishing()&&studio.on('proofs'))tile('reviews','Pending proofs','proofs');
  const ids=Object.keys(cards);
  const valid=list=>Array.isArray(list)?[...new Set(list.filter(id=>ids.includes(id)))]:[];
  const normalize=layout=>{
    const source=Array.isArray(layout.shown)?layout:defaults;
    const shown=valid(source?.shown);
    return {...layout,order:[...new Set([...valid(source?.order),...ids])],shown:shown.length?shown:ids.filter(id=>cards[id].visible),
      sizes:Object.fromEntries(ids.map(id=>[id,[1,2,3,4].includes(layout.sizes?.[id])?layout.sizes[id]:4]))};
  };
  const current=normalize(active);
  if((role==='agency'||role==='company'&&studio.publishing())&&!Array.isArray(active.shown)&&!Array.isArray(active.order)){
    if(!studio.publishing()&&role==='agency'&&!Array.isArray(defaults?.shown)){
      const work=['clients','incoming','changes','reviews'].filter(k=>cards[k]);
      current.order=[...work,...current.order.filter(k=>!work.includes(k))];
      current.shown=[...new Set([...work,...current.shown])];
    }
    const lead=studio.publishing()?'issues':'';
    if(cards[lead]){
      current.order=[lead,...current.order.filter(k=>k!==lead)];
      current.shown=[lead,...current.shown.filter(k=>k!==lead)];
    }
  }
  for(const id of ids){
    const shortcuts={reports:'reports',notes:'edit'};
    if(Object.hasOwn(shortcuts,id))cards[id].body+=`<button class="dash-more" type="button" data-dash-view="${shortcuts[id]}">${({reports:'View reports',notes:'Edit notes'})[id]} →</button>`;
  }
  activeDashboards.clear();
  activeDashboards.set(key,{key,role,links,cards,clients,index,layouts:layouts.map(normalize)});
  return `<div class="dash-toolbar" data-dash-key="${html(key)}">${layouts.length>1?`<select aria-label="Dashboard layout">${layouts.map((l,i)=>`<option value="${i}" ${index===i?'selected':''}>${html(l.name)}</option>`).join('')}</select>`:''}<button type="button" data-edit-dash title="Edit dashboard" aria-label="Edit dashboard">${workspaceIcon("settings")}<span>Edit dashboard</span></button><span role="status"></span></div>
    <div class="home-stack dash-grid">${current.order.filter(id=>current.shown.includes(id)).map(id=>`<div class="dash-cell" data-widget="${id}" data-scope="${html(current.scopes?.[id]||'')}" data-limit="${[0,3,5,10].includes(current.limits?.[id])?current.limits[id]:5}" style="--span:${current.sizes[id]}">${cards[id].body}</div>`).join('')}</div>`;
}
const dashStatus={reviews:'Awaiting review',changes:'Changes requested',ready:'Approved',expired:'Expired'};
async function fillDashboard(){
  const boxes=[...content.querySelectorAll('[data-work-list]')];
  if(!boxes.length)return;
  const workspace=state.organization.id;
  const row=(attrs,title,detail='',extra='')=>`<button type="button" class="dash-jump ${extra}"  ${attrs}><span>${html(title)}${detail?`<small>${html(detail)}</small>`:''}</span>${workspaceIcon('arrow')}</button>`;
  const rpc=async(fn,action)=>{
    const {data,error}=await sb.rpc(fn,{workspace,...(action?{action,args:{}}:{})});
    if(error||!data)throw Error();
    return data;
  };
  const day=d=>d?new Date(d+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}):'';
  const recent=(a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||''));
  const go=(id,k)=>`data-dash-issue="${html(id)}" data-task="${k}"`;
  function issueRows(data,k){
    const pref=i=>data.preferences?.[i.id]||{};
    const date=i=>k==='printDates'?pref(i).print:i.deadline;
    return data.issues.slice().sort((a,b)=>(date(a)||'9999').localeCompare(date(b)||'9999')).flatMap(i=>{
      const published=pref(i).stage==='Published',count=i.counts?.[dashStatus[k]];
      if((['issues','layouts','deadlines','printDates','missing'].includes(k)&&published)||(k==='published'&&!published))return [];
      if(dashStatus[k]&&!count||k==='missing'&&!i.missing||['printDates','deadlines'].includes(k)&&!date(i))return [];
      const detail=dashStatus[k]?count+' '+dashStatus[k].toLowerCase():k==='missing'?i.missing+' awaiting artwork':
        k==='printDates'?'Print '+day(date(i)):k==='deadlines'?'Artwork due '+day(date(i)):
        [i.pages+' pages',i.deadline?'Due '+day(i.deadline):''].filter(Boolean).join(' · ');
      const actions=k==='issues'?Object.entries({...(studio.on('proofs')?{reviews:'pending',changes:'changes',expired:'expired'}:{}),missing:'missing'}).map(([task,label])=>{
        const n=task==='missing'?i.missing:i.counts?.[dashStatus[task]];
        return n?`<button type="button" ${go(i.id,task)}>${Number(n)} ${task==='changes'&&Number(n)===1?'change':label}</button>`:'';
      }).join(''):'';
      return [`<div>${row(go(i.id,k),i.name,detail)}${actions?'<div class="dash-tasks">'+actions+'</div>':''}</div>`];
    });
  }
  function entries(source,data,k){
    if(source==='incoming')return data.flatMap(file=>{
      const client=agencyWorkspace.clients.find(c=>c.id===file.relationship_id&&c.access?.can_manage_brand&&c.access?.can_view);
      return client?[row(`data-incoming="${html(client.id)}" data-file-key="${html(file.submission)}-${file.file_index}"`,file.filename,agencyClientOrganization(client)?.name)]:[];
    });
    if(source==='issues')return issueRows(data,k);
    if(source==='brand')return state.brandAssets.slice().sort(recent).map(a=>row(`data-asset-preview="${html(a.id)}"`,a.name,a.original_filename,'bp-open'));
    if(source==='clients'){
      if(k==='templateQueue')return agencyWorkspace.templates.filter(t=>t.status==='testing').map(t=>row(`data-open-agency-template="${html(t.organization_id)}" data-template-id="${html(t.id)}"`,t.name,'Review template'));
      return agencyWorkspace.clients.filter(c=>c.access?.can_view&&c.status==='active').sort(recent).map(c=>row(`data-client-details="${html(c.id)}"`,agencyClientOrganization(c)?.name||'Client','Manage client'));
    }
    if(source==='proofs'){
      const latest=new Map();
      for(const v of data)if(!latest.has(v.id)||v.version>latest.get(v.id).version)latest.set(v.id,v);
      return [...latest.values()].filter(v=>v.status===dashStatus[k]&&!(k==='reviews'&&v.document_folder&&projectRules.internal(v.filename))).map(v=>row(`data-dash-proof="${html(v.id)}"`,v.title,'Version '+v.version+(v.filename && v.filename!==v.title?' · '+v.filename:'')));
    }
    if(source==='media'){
      const pages=k==='recentPages';
      return data.items.filter(a=>a.publisher===workspace&&a.latest&&a.status!=='Withdrawn'&&(a.client===workspace)===pages)
        .sort((a,b)=>String(b.date).localeCompare(String(a.date))).map(a=>row(`data-dash-media="${html(a.id)}" data-pages="${pages}"`,a.name,(pages?a.category:a.clientName)+' · '+a.status));
    }
    const [folders,index]=data,byId=new Map(folders.map(f=>[f.id,f]));
    const root=f=>f.parent&&byId.has(f.parent)?root(byId.get(f.parent)):f;
    const label=f=>projectRules.title(index.numberLabel,index.numbers?.[f.id],f.name,index.clients[index.links[f.id]]);
    const allowed=folders.filter(f=>!root(f).issue&&index.links[root(f).id]!==null);
    const docs=allowed.flatMap(f=>(f.documents||[]).map(d=>({...d,folder:f}))).sort(recent);
    if(k==='jobFiles')return docs.map(d=>row(`data-dash-job="${html(d.folder.id)}" data-doc="${html(d.id)}"`,d.original_filename,label(root(d.folder))));
    const sorted=[...new Set([...docs.map(d=>root(d.folder)),...allowed.filter(f=>!f.parent)])];
    return sorted.filter(f=>k!=='unassigned'||!index.links[f.id]).map(f=>row(`data-dash-job="${html(f.id)}"`,label(f),index.clients[index.links[f.id]]||'No client'));
  }
  const sources={incoming:()=>rpc('agency_incoming_artwork'),issues:()=>rpc('publication_desk'),projects:agencyFind.projects,proofs:()=>rpc('ditto_workspace','list'),media:()=>rpc('ditto_media','list')};
  await Promise.all([...new Set(boxes.map(b=>b.dataset.source))].map(async source=>{
    const group=boxes.filter(b=>b.dataset.source===source);
    try{
      const data=await sources[source]?.();
      if(workspace!==state.organization.id)return;
      for(const box of group){
        if(!box.isConnected)continue;
        const scope=box.closest('[data-scope]').dataset.scope;
        const subset=source==='issues'&&scope?{...data,issues:data.issues.filter(i=>i.publication===scope)}:data;
        if(scope&&source==='issues'){
          const el=document.createElement('small');el.className='dash-scope';
          el.textContent=subset.issues[0]?.title||'Selected publication';box.before(el);
        }
        const rows=entries(source,subset,box.dataset.workList),limit=Number(box.closest('[data-limit]').dataset.limit)||rows.length;
        const paint=all=>{
          box.innerHTML=rows.slice(0,all?rows.length:limit).join('')||'<p>Nothing here yet.</p>';
          if(rows.length>limit){
            const more=document.createElement('button');more.type='button';more.className='dash-more';
            more.textContent=all?'Show fewer':'Show all ('+rows.length+')';more.onclick=()=>paint(!all);box.append(more);
          }
        };
        paint(false);
      }
    }catch{group.forEach(b=>b.innerHTML='<button type="button" class="dash-more" data-dash-view="home">Could not load. Retry</button>')}
  }));
}
async function saveDashboard(model,index,layouts,root){
  if(root.busy||model.key!==dashboardKey(model.role))return;
  root.busy=true;
  const status=root.querySelector('[role=status]');
  status.textContent='Saving…';
  const config={index,layouts};
  try{
    const {error}=await sb.rpc('dashboard_views',{workspace:state.organization.id,audience:model.role,config});
    if(error)throw error;
    if(!root.isConnected||model.key!==dashboardKey(model.role))return;
    homeChoices.set(model.key,config);
    try{localStorage.setItem(model.key,JSON.stringify(config))}catch{}
    root.close?.();show('home');
  }catch{
    status.textContent='Could not sync. Try again.';
    if(root.matches('.dash-toolbar'))root.querySelector('select').value=model.index;
  }finally{root.busy=false}
}
function editDashboard(model){
  const {cards,index,links,clients}=model,layouts=structuredClone(model.layouts);
  let selected=index,drag,publications=[];
  function scopeOptions(id){
    const chosen=current().scopes?.[id]||'';
    const all=publications.slice();
    if(chosen&&!all.some(([key])=>key===chosen))all.push([chosen,'Selected publication']);
    return '<option value="">All publications</option>'+all.map(([key,title])=>`<option value="${html(key)}" ${key===chosen?'selected':''}>${html(title)}</option>`).join('');
  }
  const el=document.createElement('dialog');
  el.className='studio st-dialog dash-editor';el.setAttribute('aria-label','Edit dashboard');
  el.innerHTML=`<div class="st-bar"><h2 class="st-grow">Edit dashboard</h2><button data-cancel>Cancel</button><button class="st-primary save-home">Save layout</button></div>
    <p role="status"></p><div class="st-buttons"><input aria-label="Layout name" maxlength="36"><button data-copy>Duplicate layout</button><button data-delete>Delete layout</button><button data-home-reset>Reset to default</button></div>
    <div class="dash-arrange"><div><p>Drag to reorder, or use the arrows. Widths adjust on smaller screens.</p><div class="dash-grid"></div></div>
    <aside><h3>All widgets</h3><small>Choose a widget to add or remove it.</small><input type="search" data-find-widget aria-label="Find widgets" placeholder="Find a widget"><div data-add-list></div><div data-options></div></aside></div>`;
  document.body.append(el);el.onclose=()=>el.remove();el.showModal();
  const q=s=>el.querySelector(s);
  const current=()=>layouts[selected];
  function filterWidgets(){
    const query=q('[data-find-widget]').value.trim().toLowerCase();
    for(const b of el.querySelectorAll('[data-add-list] button'))b.hidden=!b.querySelector('span').textContent.toLowerCase().includes(query);
  }
  function paint(){
    const v=current(),ids=v.order.filter(id=>v.shown.includes(id));
    q('input').value=v.name||'My dashboard';
    q('[data-delete]').disabled=layouts.length===1;
    q('[data-copy]').disabled=layouts.length>=4;
    q('.dash-grid').innerHTML=ids.map((id,i)=>`<section draggable="true" data-drag="${id}" style="--span:${v.sizes[id]}">
      <strong>⠿ ${cards[id].label}</strong>
      <div class="dash-fields"><select aria-label="${cards[id].label} width">${['Quarter','Half','Three quarters','Full'].map((n,j)=>`<option value="${j+1}" ${j+1===v.sizes[id]?'selected':''}>${n}</option>`).join('')}</select>
      ${cards[id].source==='issues'?`<select data-scope-picker="${id}" aria-label="${cards[id].label} publication">${scopeOptions(id)}</select>`:''}
      ${cards[id].source?`<select data-limit-picker aria-label="${cards[id].label} list length">${[3,5,10,0].map(n=>`<option value="${n}" ${(v.limits?.[id]??5)===n?'selected':''}>${n?'Show '+n:'Show all'}</option>`).join('')}</select>`:''}
      </div><div class="st-buttons"><button aria-label="Earlier" data-step="-1" ${i?'':'disabled'}>←</button><button aria-label="Later" data-step="1" ${i===ids.length-1?'disabled':''}>→</button><button data-top ${i?'':'disabled'}>Top</button><button data-remove aria-label="Remove ${cards[id].label}">×</button></div></section>`).join('')||'<p>Add a widget to get started.</p>';
    q('[data-add-list]').innerHTML=Object.keys(cards).sort((a,b)=>cards[a].label.localeCompare(cards[b].label)).map(id=>`<button type="button" ${ids.includes(id)?'data-hide-widget':'data-add'}="${id}" aria-pressed="${ids.includes(id)}"><span>${cards[id].label}</span><b>${ids.includes(id)?'✓ Added':'+ Add'}</b></button>`).join('');
    filterWidgets();
    q('[data-options]').innerHTML=(ids.includes('pinned')?`<label>Favorite clients<select multiple aria-label="Favorite clients">${clients.map(c=>`<option value="${html(c.id)}" ${Array.isArray(v.pinned)&&v.pinned.includes(c.id)?'selected':''}>${html(agencyClientOrganization(c)?.name)}</option>`).join('')}</select></label>`:'')+(ids.includes('notes')?`<label>Personal notes<textarea rows="5" maxlength="1200">${html(v.notes||'')}</textarea></label>`:'')+
      (ids.includes('shortcuts')?'<h3>Shortcut buttons</h3>'+links.map(b=>`<label><input type="checkbox" value="${b.dataset.view}" ${!Array.isArray(v.shortcuts)||v.shortcuts.includes(b.dataset.view)?'checked':''}> ${html(b.textContent)}</label>`).join(''):'');
  }
  function move(id,target){
    const v=current(),index=v.order.indexOf(target);
    if(index<0||!v.order.includes(id))return;
    v.order.splice(v.order.indexOf(id),1);v.order.splice(index,0,id);paint();
  }
  el.ondragstart=e=>{drag=e.target.closest('[data-drag]')?.dataset.drag;if(drag)e.dataTransfer.setData('text/plain',drag)};
  el.ondragover=e=>{if(drag)e.preventDefault()};
  el.ondrop=e=>{e.preventDefault();move(drag,e.target.closest('[data-drag]')?.dataset.drag);drag=null};
  el.ondragend=()=>drag=null;
  el.oninput=e=>{
    const v=current(),t=e.target;
    if(t.matches('[data-find-widget]'))return filterWidgets();
    if(t.matches('[data-scope-picker]')){v.scopes={...v.scopes,[t.dataset.scopePicker]:t.value};return}
    if(t.matches('[data-limit-picker]')){v.limits={...v.limits,[t.closest('[data-drag]').dataset.drag]:Number(t.value)};return}
    if(t.multiple){v.pinned=[...t.selectedOptions].map(o=>o.value);return}
    if(t.matches('select')){
      const cell=t.closest('[data-drag]');
      v.sizes[cell.dataset.drag]=Number(t.value);
      cell.style.setProperty('--span',t.value);
    }
    if(t===q('input'))v.name=t.value;
    if(t.matches('textarea'))v.notes=t.value;
    if(t.type==='checkbox')v.shortcuts=[...el.querySelectorAll('input:checked')].map(b=>b.value);
  };
  el.onclick=e=>{
    const b=e.target.closest('button');if(!b||el.busy)return;
    const v=current(),id=b.closest('[data-drag]')?.dataset.drag;
    if(b.matches('[data-cancel]'))return el.close();
    if(b.matches('[data-copy]')){layouts.push({...structuredClone(v),name:'Layout '+(layouts.length+1)});selected=layouts.length-1}
    if(b.matches('[data-delete]')){layouts.splice(selected,1);selected=0}
    if(b.matches('[data-home-reset]'))return saveDashboard(model,selected,layouts.map((l,i)=>i===selected?{name:l.name}:l),el);
    if(b.matches('.save-home')){
      if(!v.shown.length||!String(v.name||'').trim()){q('[role=status]').textContent='Name your layout and add at least one widget.';return}
      return saveDashboard(model,selected,layouts,el);
    }
    if(b.dataset.add&&!v.shown.includes(b.dataset.add)){
      v.shown.push(b.dataset.add);
      v.order=[...v.order.filter(x=>x!==b.dataset.add),b.dataset.add];
    }
    if(b.dataset.hideWidget)v.shown=v.shown.filter(x=>x!==b.dataset.hideWidget);
    if(b.matches('[data-top]'))v.order=[id,...v.order.filter(x=>x!==id)];
    if(b.matches('[data-remove]'))v.shown=v.shown.filter(x=>x!==id);
    if(b.dataset.step){
      const ids=v.order.filter(x=>v.shown.includes(x));
      return move(id,ids[ids.indexOf(id)+Number(b.dataset.step)]);
    }
    paint();
  };
  paint();
  if(cards.issues)(async()=>{
    try{
      const {data}=await sb.rpc('publication_desk',{workspace:state.organization.id});
      if(!el.isConnected||!data?.issues)return;
      publications=[...new Map(data.issues.map(i=>[i.publication,i.title]))];
      el.querySelectorAll('[data-scope-picker]').forEach(t=>t.innerHTML=scopeOptions(t.dataset.scopePicker));
    }catch{}
  })();
}
document.addEventListener('click',e=>{
  const tool=e.target.closest('[data-edit-dash]');
  if(tool)editDashboard(activeDashboards.get(tool.closest('[data-dash-key]').dataset.dashKey));
  const link=e.target.closest('[data-dash-issue]');
  if(link)studio.openIssue(link.dataset.dashIssue,link.dataset.task);
  const jump=e.target.closest('[data-dash-view],[data-dash-proof],[data-dash-job],[data-dash-media]')?.dataset;
  if(!jump)return;
  if(jump.dashView==='edit'){
    content.querySelector('[data-edit-dash]')?.click();
    document.querySelector('.dash-editor textarea')?.focus();
  }else if(jump.dashView)show(jump.dashView);
  if(jump.recentOutput){
    const root=document.getElementById('downloadList');
    if(root){
      const observer=new MutationObserver(()=>{
        observer.disconnect();
        const file=[...root.querySelectorAll('[data-download-id]')].find(el=>el.dataset.downloadId===jump.recentOutput);
        if(file){file.closest('.download-row').classList.add('dash-focus');file.focus()}
      });
      observer.observe(root,{childList:true});setTimeout(()=>observer.disconnect(),15000);
    }
  }
  if(jump.dashProof)studio.openProof(jump.dashProof);
  if(jump.dashJob)studio.openJob(jump.dashJob,jump.doc||'');
  if(jump.dashMedia)studio.openMedia(jump.dashMedia,jump.pages==='true');
});
document.addEventListener('change',e=>{
  const bar=e.target.closest('.dash-toolbar');
  if(!bar)return;
  const m=activeDashboards.get(bar.dataset.dashKey);
  saveDashboard(m,Number(e.target.value),m.layouts,bar);
});

function homeLayout(role, cards) {
  if(role!=='team')return dashboard(role,cards);
  const team=role==='team';
  const key = ['ditto.home.v1',state.userId,state.organization.id,role].join(':');
  const ids = Object.keys(cards);
  const defaults = ids.filter(id=>cards[id].visible);
  let saved = homeChoices.get(key);
  if (!saved) try { saved=JSON.parse(localStorage.getItem(key)); } catch {}
  if(team||(!saved&&role==='employee'))saved=teamHome?.workspace===state.organization.id?teamHome.data:null;
  const valid = list => Array.isArray(list) ? [...new Set(list.filter(id=>ids.includes(id)))] : [];
  const order = [...new Set([...valid(saved?.order),...ids])];
  const shown = saved ? valid(saved.shown) : defaults;
  if (!shown.length) shown.push(...defaults);
  const rows = order.map((id,i)=>`<div data-card-id="${id}">
    <label><input type="checkbox" ${shown.includes(id)?'checked':''}> ${cards[id].label}</label>
    <button type="button" data-move="-1" aria-label="Move ${cards[id].label} up" ${i?'':'disabled'}>↑</button>
    <button type="button" data-move="1" aria-label="Move ${cards[id].label} down" ${i===order.length-1?'disabled':''}>↓</button></div>`).join('');
  return `<style>
  .home-options{margin:10px 0 16px;color:var(--ink);font-size:14px}
  .home-options summary{cursor:pointer;font-weight:700;width:fit-content;margin-left:auto;padding:9px 12px;border-radius:9px;background:white;border:1px solid var(--line)}
  .home-options form{max-width:440px;margin:8px 0 0 auto;padding:16px;background:white;border:1px solid var(--line);border-radius:14px}
  .home-options [data-card-id]{display:flex;gap:6px;align-items:center;padding:6px 0}
  .home-options label{display:flex;align-items:center;gap:9px;flex:1}
  .home-options input{width:18px;height:18px;accent-color:var(--g)}
  .home-options button{cursor:pointer;padding:9px 13px;border-radius:8px;background:#f0f3f5;color:#18242d;border:0}
  .home-options button:disabled{opacity:.38}
  .home-options .save-home{background:var(--g);color:var(--on-g)}
  .home-stack{display:grid;grid-template-columns:minmax(0,1fr);gap:18px}
  .home-stack .agency-work-grid,.home-stack .desk-body{grid-template-columns:minmax(0,1fr);margin:0}
  .home-stack .desk-body aside{grid-template-columns:1fr}
  </style><details class="home-options"><summary>${team?'Employee Home defaults':'Customize Home'}</summary>
  <form data-layout-key="${html(key)}" ${team?'data-team-home':''}><p>${team?'Set the starting layout for employees. Personal layouts take priority.':'Choose and arrange cards for this browser.'}</p>${rows}
  <p role="alert"></p><button type="submit" class="save-home">Save layout</button>
  <button type="button" data-home-reset>Reset to default</button></form></details>
  ${team?'':'<div class="home-stack">'+order.filter(id=>shown.includes(id)).map(id=>cards[id].body).join('')+'</div>'}`;
}
document.addEventListener('click',event=>{
  const button = event.target.closest('.home-options button');
  if (!button) return;
  const form=button.form;
  if (button.hasAttribute('data-home-reset')) {
    if(form.hasAttribute('data-team-home'))return saveTeamHome(form,{});
    homeChoices.delete(form.dataset.layoutKey);
    try { localStorage.removeItem(form.dataset.layoutKey); } catch {}
    show('home');
  } else if (button.dataset.move) {
    const row=button.closest('[data-card-id]');
    const rows=[...form.querySelectorAll('[data-card-id]')];
    const target=rows[rows.indexOf(row)+Number(button.dataset.move)];
    if (!target) return;
    if (button.dataset.move==='1') target.after(row); else target.before(row);
    form.querySelectorAll('[data-card-id]').forEach((item,i)=>{
      item.querySelector('[data-move="-1"]').disabled=i===0;
      item.querySelector('[data-move="1"]').disabled=i===rows.length-1;
    });
    (button.disabled?row.querySelector('button:enabled'):button)?.focus();
  }
});
document.addEventListener('submit',event=>{
  const form=event.target;
  if (!form.matches('form[data-layout-key]')) return;
  event.preventDefault();
  const key=form.dataset.layoutKey;
  const rows=[...form.querySelectorAll('[data-card-id]')];
  const ids=list=>list.map(row=>row.dataset.cardId);
  const value={order:ids(rows),shown:ids(rows.filter(row=>row.querySelector('input').checked))};
  if (!value.shown.length) {form.querySelector('[role=alert]').textContent='Choose at least one card.';return;}
  if(form.hasAttribute('data-team-home'))return saveTeamHome(form,value);
  homeChoices.set(key,value);
  try {localStorage.setItem(key,JSON.stringify(value));} catch {}
  show('home');
});

function workspaceHome(admin) {
  const name = state.profile?.full_name?.trim().split(/\s+/)[0] || 'there';
  const published = state.templates.filter(t => t.status === 'published');
  const favorites=published.filter(t=>state.personalItems.some(item=>item.template_id===t.id));
  const query = state.homeQuery.trim().toLowerCase();
  const matches = query ? published.filter(t => [t.name,t.description,t.library_category].join(' ').toLowerCase().includes(query)) : published.slice(0,5);
  const metrics = [
    ['templates','Published templates',published.length],
    ['brandkit','Approved brand files',state.brandAssets.filter(a=>a.approved).length],
    admin ? ['team','Team members',state.counts.members] : ['mylibrary','Saved items',state.personalItems.length],
    ['downloads','Generated files',admin ? state.organizationAssetCount : state.userAssetCount]
  ];
  const actions = admin
    ? [['templates','Upload a template'],['brandkit','Brand library'],['team','Manage team'],['settings','Settings']]
    : [['templates','All templates'],['brandkit','Brand files'],['mylibrary','Saved'],['downloads','Downloads']];
  const empty = query ? 'No templates match your search.' : admin ? 'Upload a PDF to create your first template.' : 'Published designs from your team will appear here.';
  return `<div class="desk">
    <section class="desk-intro">
      <div><h2>Welcome back, ${html(name)}.</h2><p>Choose a template to personalize or pick up a recent file.</p></div>
      <button class="btn" onclick="show('templates')">${workspaceIcon('templates')} Browse templates</button>
    </section>
    ${homeLayout(admin?'company':'employee', {
      ...(studio.on('templates') ? {templates: {label:'Templates',visible:true,body:`<div class="desk-body">
      <section class="desk-list">
        <div class="desk-heading"><h3>Ready for you</h3><label>${workspaceIcon('search')}<input aria-label="Search published templates" type="search" data-home-search value="${html(state.homeQuery)}" placeholder="Search templates"></label></div>
        ${matches.length ? designGallery(matches,false) : `<p role="status">${empty}</p>`}
        ${query ? '' : '<button class="desk-link" onclick="show(\'templates\')">View all templates →</button>'}
      </section>
      </div>`}} : {}),
      ...(studio.on('downloads') ? {recent: {label:'Recent files',visible:true,body:`<div class="desk-body"><aside><section><h3>Recent files</h3>
          ${state.recentGeneratedAssets.filter(a=>state.organization?.id!=="fecadf19-7430-4acb-b889-7e194a85cd24"||state.templates.some(t=>t.id===a.template_id&&t.status==="published")).map(a=>`<div class="desk-file"><button class="dash-more" data-dash-view="downloads" data-recent-output="${html(a.id)}">${html(a.templates?.name || 'Generated file')} →</button><small>${html((a.output_format || '').toUpperCase())} · ${new Date(a.created_at).toLocaleDateString()}</small></div>`).join('') || '<p>Files you generate will appear here.</p>'}
          <button class="desk-link" onclick="show('downloads')">View downloads →</button>
        </section>
      </aside></div>`}} : {}),
      ...(!state.delegatedAccess&&studio.on('templates')&&studio.on('mylibrary')?{favorites:{label:'Saved templates',visible:false,body:`<div class="desk-body"><section class="desk-list"><h3>Saved templates</h3>
        ${favorites.slice(0,5).map(t=>`<article class="desk-row"><i>${workspaceIcon('templates')}</i><div><strong>${html(t.name)}</strong></div>
          <button ${t.download_only?'data-fixed-get':'data-personalize-template'}="${html(t.id)}">${t.download_only?'Download PDF':'Personalize'} ${workspaceIcon('arrow')}</button></article>`).join('')||'<p>Save a template to see it here.</p>'}
        <button class="desk-link" onclick="show('mylibrary')">${admin?'Open My Library':'Open Saved'} →</button></section></div>`}}:{}),
      ...(studio.on('requests')?{requests:{label:'Approvals and requests',visible:false,body:`<div class="desk-body"><section class="desk-list"><h3>Approvals and requests</h3><button class="desk-link" onclick="show('requests')">Track proofs and print requests →</button></section></div>`}}:{}),
      actions: {label:'Quick actions',visible:true,body:`<div class="desk-body"><aside>
        <section><h3>Quick actions</h3>${actions.map(([view,label])=>`<button class="desk-action" onclick="show('${view}')">${workspaceIcon(view)}${label}${workspaceIcon('arrow')}</button>`).join('')}</section>
        </aside></div>`},
      metrics: {label:'Workspace totals',visible:false,body:`<section class="desk-stats" aria-label="Workspace overview">
      ${metrics.map(([view,label,count])=>`<button onclick="show('${view}')">${workspaceIcon(view)}<strong>${html(count)}</strong><span>${label}</span></button>`).join('')}
    </section>`}
    })}
  </div>`;
}

function organizationAdminDashboard() { return workspaceHome(true); }
userDashboardView = () => workspaceHome(false);

function agencyClientOrganization(relationship) {
  return Array.isArray(relationship.organizations) ? relationship.organizations[0] : relationship.organizations;
}

async function loadAgencyData() {
  if (state.organization?.organization_type !== 'partner') { agencyWorkspace.clients = []; return; }
  agencyWorkspace.loading = true;
  const { data, error } = await sb.from('organization_relationships').select('id,status,created_at,client_organization_id,organizations!organization_relationships_client_organization_id_fkey(id,name,slug,website,industry,specialty,team_size,primary_color,secondary_color,background_color,theme_logo_primary,theme_logo_secondary)').eq('managing_organization_id', state.organization.id).order('created_at', {ascending:false});
  agencyWorkspace.loading = false;
  if (error) throw error;
  const relationships = data || [];
  if (!relationships.length) { agencyWorkspace.clients = []; agencyWorkspace.members = []; agencyWorkspace.templates = []; agencyWorkspace.generatedAssets = []; agencyWorkspace.brandAssets = []; return; }
  const { data: grants, error: grantError } = await sb.from('organization_access_grants').select('relationship_id,can_view,can_manage_templates,can_manage_brand,can_manage_members,can_manage_settings,can_review_approvals').eq('user_id', state.userId).in('relationship_id', relationships.map(relationship => relationship.id));
  if (grantError) throw grantError;
  const grantsByRelationship = new Map((grants || []).map(grant => [grant.relationship_id, grant]));
  agencyWorkspace.clients = relationships.map(relationship => ({...relationship, access:grantsByRelationship.get(relationship.id) || null}));
  const clientIds = agencyWorkspace.clients.filter(relationship => relationship.status === 'active' && relationship.access?.can_view).map(relationship => relationship.client_organization_id);
  if (!clientIds.length) { agencyWorkspace.members = []; agencyWorkspace.templates = []; agencyWorkspace.generatedAssets = []; agencyWorkspace.brandAssets = []; return; }
  const [membersResult, templatesResult, generatedResult, brandResult] = await Promise.all([
    sb.from('organization_members').select('organization_id,user_id,role,created_at').in('organization_id', clientIds),
    sb.from('templates').select('id,organization_id,name,status,library_category,updated_at').in('organization_id', clientIds),
    sb.from('generated_assets').select('id,organization_id,template_id,output_format,created_at').in('organization_id', clientIds).order('created_at', {ascending:false}).limit(500),
    sb.from('brand_assets').select('id,organization_id,name,original_filename,size_bytes,category,created_at').in('organization_id', clientIds)
  ]);
  agencyWorkspace.members = membersResult.data || [];
  agencyWorkspace.templates = (templatesResult.data || []).filter(t=>t.status!=='archived');
  agencyWorkspace.generatedAssets = generatedResult.data || [];
  agencyWorkspace.brandAssets = brandResult.data || [];
}

function agencyClientRow(relationship) {
  const client = agencyClientOrganization(relationship);
  const initial = (client?.name || 'C').trim().slice(0,1).toUpperCase();
  const available = relationship.status === 'active' && relationship.access?.can_view;
  return `<article class="agency-client-card"><span class="client-mark">${html(initial)}</span><div><strong>${html(client?.name || 'Client organization')}</strong><small>${html(client?.industry || 'Industry not set')}${client?.website?` · ${html(client.website)}`:''}</small></div><span class="status-dot ${relationship.status === 'active' ? '' : 'paused'}">${html(relationship.status)}</span><button class="btn outline" type="button" data-client-details="${relationship.id}" ${available?'':'disabled'}>${available?'Manage client':'Access not assigned'}</button></article>`;
}

function agencyFormatBytes(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

function agencyClientStats(relationship) {
  const id = relationship.client_organization_id;
  const templates = agencyWorkspace.templates.filter(item => item.organization_id === id);
  const generated = agencyWorkspace.generatedAssets.filter(item => item.organization_id === id);
  const brand = agencyWorkspace.brandAssets.filter(item => item.organization_id === id);
  return { users:agencyWorkspace.members.filter(item => item.organization_id === id).length, templates:templates.length, pending:templates.filter(item => item.status === 'testing').length, generated:generated.length, storage:brand.reduce((sum,item)=>sum + Number(item.size_bytes || 0),0) };
}

function agencyMetric(value, label, note = '') {
  const view=({'Total Clients':'clients','Total Client Users':'clients','Pending Approvals':'approvals','Assets Generated':studio.on('reports')?'reports':'clients','Storage Used':'storage'})[label];
  return `<article class="agency-kpi"><div><strong>${html(value)}</strong>${view?`<button class="dash-more" data-dash-view="${view}">${html(label)} →</button>`:`<span>${html(label)}</span>`}${note?`<small>${html(note)}</small>`:''}</div></article>`;
}

function agencyMonthlyChart() {
  const now = new Date();
  const months = Array.from({length:9}, (_,offset) => {
    const date = new Date(now.getFullYear(), now.getMonth() - 8 + offset, 1);
    const key = `${date.getFullYear()}-${date.getMonth()}`;
    return {key,year:date.getFullYear(),label:date.toLocaleDateString(undefined,{month:'short'}),count:0};
  });
  const byKey = new Map(months.map(month => [month.key, month]));
  agencyWorkspace.generatedAssets.forEach(asset => { const date = new Date(asset.created_at); const month = byKey.get(`${date.getFullYear()}-${date.getMonth()}`); if (month) month.count += 1; });
  const total = months.reduce((sum, month) => sum + month.count, 0);
  if (!total) return '<div class="agency-chart-empty"><strong>No activity in the last 9 months</strong><span>No tracked files were generated during this period.</span></div>';
  const max = Math.max(1, ...months.map(month => month.count));
  return `<div class="agency-bars">${months.map(month=>`<div class="agency-bar-column" title="${month.label} ${month.year} · ${month.count} generated assets"><div class="agency-bar-value">${month.count || ''}</div><div class="agency-bar-track"><i style="height:${month.count ? month.count / max * 100 : 0}%"></i></div><span>${month.label}</span></div>`).join('')}</div>`;
}

function agencyAssetTypes() {
  const counts = {pdf:0,png:0,jpg:0};
  agencyWorkspace.generatedAssets.forEach(asset => { if (counts[asset.output_format] !== undefined) counts[asset.output_format] += 1; });
  const total = counts.pdf + counts.png + counts.jpg;
  if (!total) return '<div class="agency-chart-empty agency-chart-empty-compact"><strong>No file types to report</strong><span>PDF, PNG, and JPG totals will appear after files are generated.</span></div>';
  const pdf = total ? counts.pdf / total * 100 : 0;
  const png = total ? counts.png / total * 100 : 0;
  const background = total ? `conic-gradient(#0f4a38 0 ${pdf}%,#3f8f6e ${pdf}% ${pdf+png}%,#8bc3a7 ${pdf+png}% 100%)` : 'conic-gradient(#e5ebe8 0 100%)';
  return `<div class="agency-type-layout"><div class="agency-donut" style="background:${background}"><span><strong>${total}</strong><small>Total</small></span></div><div class="agency-legend"><div><i class="pdf"></i><span>PDF</span><strong>${counts.pdf}</strong></div><div><i class="png"></i><span>PNG</span><strong>${counts.png}</strong></div><div><i class="jpg"></i><span>JPG</span><strong>${counts.jpg}</strong></div></div></div>`;
}

function clientRows(matches){
  if(matches.length)return matches.map(agencyClientTableRow).join('');
  const empty=!agencyWorkspace.clients.length;
  return `<tr><td colspan="8"><div class="agency-table-empty"><strong>${empty?'No clients yet':'No clients match your search'}</strong><span>${empty?'Add your first client.':'Try another name or industry.'}</span><button class="btn" type="button" data-open-add-client>${empty?'Add Your First Client':'Add Client'}</button></div></td></tr>`;
}

function agencyClientTableRow(relationship) {
  const client = agencyClientOrganization(relationship);
  const stats = agencyClientStats(relationship);
  const available = relationship.status === 'active' && relationship.access?.can_view;
  return `<tr><td data-label="Client"><span class="client-table-name"><i>${html((client?.name || 'C').slice(0,1).toUpperCase())}</i><strong>${html(client?.name || 'Client organization')}</strong></span></td><td data-label="Industry"><span class="client-industry">${html(client?.industry || 'Unassigned')}${client?.specialty?`<small>${html(client.specialty)}</small>`:''}</span></td><td data-label="Users">${stats.users}</td><td data-label="Templates">${stats.templates}</td><td data-label="Pending"><span class="pending-count ${stats.pending?'has-pending':''}">${stats.pending}</span></td><td data-label="Storage">${agencyFormatBytes(stats.storage)}</td><td data-label="Status"><span class="client-status ${relationship.status}">${html(relationship.status)}</span></td><td data-label="Actions">${available&&studio.canLink?.()?`<button class="client-menu" type="button" data-st="client-projects" data-id="${relationship.id}">Projects</button> `:''}<button class="client-menu"  type="button" data-client-details="${relationship.id}" ${available?'':'disabled'} aria-label="Manage ${html(client?.name || 'client')}">Manage</button></td></tr>`;
}

function agencyRecentActivity() {
  const clients = new Map(agencyWorkspace.clients.map(relationship => [relationship.client_organization_id, agencyClientOrganization(relationship)?.name || 'Client']));
  const activities = [
    ...agencyWorkspace.generatedAssets.map(asset => ({client:asset.organization_id,date:asset.created_at,icon:'↧',title:'Asset generated',detail:`${String(asset.output_format).toUpperCase()} · ${clients.get(asset.organization_id) || 'Client'}`})),
    ...agencyWorkspace.templates.map(template => ({client:template.organization_id,date:template.updated_at,icon:template.status === 'published'?'✓':'T',title:template.status === 'published'?'Template published':'Template updated',detail:`${template.name} · ${clients.get(template.organization_id) || 'Client'}`})),
    ...agencyWorkspace.clients.map(relationship => ({client:relationship.client_organization_id,date:relationship.created_at,icon:'+',title:'Client added',detail:clients.get(relationship.client_organization_id) || 'Client'}))
  ].sort((a,b)=>new Date(b.date)-new Date(a.date)).slice(0,7);
  if (!activities.length) return '<div class="agency-activity-empty">Client activity will appear here. <button class="dash-more" data-dash-view="clients">Open clients →</button></div>';
  const assigned=new Map(agencyWorkspace.clients.filter(c=>c.status==='active'&&c.access?.can_view).map(c=>[c.client_organization_id,c.id]));
  return `<div class="agency-activity-list">${activities.map(item=>`<div><i>${item.icon}</i><span><button class="dash-more" type="button" data-client-details="${html(assigned.get(item.client)||'')}" ${assigned.has(item.client)?'':'disabled'}>${html(item.title)} →</button><small>${html(item.detail)}</small><time>${new Date(item.date).toLocaleDateString()}</time></span></div>`).join('')}</div>`;
}

function agencyDashboardView() {
  const activeClients = agencyWorkspace.clients.filter(client => client.status === 'active');
  const filteredClients = agencyWorkspace.clients.filter(industries.matches);
  const pending = agencyWorkspace.templates.filter(template => template.status === 'testing').length;
  const storage = agencyWorkspace.brandAssets.reduce((sum,asset)=>sum + Number(asset.size_bytes || 0),0);
  const totalUsers = agencyWorkspace.members.length;
  return `<section class="agency-page-heading"><div><h2>${studio.publishing()&&!studio.jobs()?'Publisher':'Agency'} Dashboard</h2><p>${html(state.organization.name)} · ${activeClients.length} active ${activeClients.length === 1 ? 'client' : 'clients'}</p></div><div class="import-entry home-actions">${studio.publishing()?'<button class="btn" onclick="show(\'projects\')">Open publications</button>':studio.jobs()?`<button class="btn" ${studio.smartEnabled()?'data-sp-zone="quick" data-sp="quick"':'onclick="show(\'jobs-new\')"'}><span aria-hidden="true">+</span> New project</button>`:'<button class="btn agency-add-client" type="button" data-open-add-client>+ Add client</button>'}
    ${!studio.publishing()&&studio.on('clientNav')?`<button class="btn outline" data-smart-import="agency">Upload artwork</button>${studio.on('proofs')?'<button class="btn outline" data-dash-view="proofs">Prepare proof</button>':''}`:''}</div></section>
    ${pending && studio.on('approvals') ? `<div class="desk-review" role="status"><strong>${pending} ${pending===1?'template needs':'templates need'} review</strong><button onclick="show('approvals')">Review templates →</button></div>` : ''}
    ${homeLayout('agency', {
      tools:{label:'Quick actions',visible:false,body:`<section class="agency-card"><h3>Quick actions</h3><div class="studio st-buttons">
        ${['clients','projects','jobs','proofs','adlibrary','publicationlibrary','brandkit','requests'].map(k=>{
          const b=document.querySelector('.nav [data-view="'+k+'"]');
          return !b||b.hidden?'':`<button type="button" onclick="show('${k}')">${html(b.textContent)}</button>`;
        }).join('')}</div></section>`},
clients: {label:'Clients',visible:true,body:`<section class="agency-work-grid"><article class="agency-card agency-clients-card"><div class="agency-card-heading agency-table-heading"><h3>Clients</h3>${industries.filter()}<label>${workspaceIcon('search')}<input type="search" aria-label="Search clients" data-agency-client-search value="${html(agencyWorkspace.query)}" placeholder="Search clients…"></label></div><div class="agency-table-wrap"><table class="agency-client-table"><thead><tr><th>Client</th><th>Industry</th><th>Users</th><th>Templates</th><th>Pending</th><th>Storage</th><th>Status</th><th>Actions</th></tr></thead><tbody>${clientRows(filteredClients)}</tbody></table></div><div class="agency-table-footer"><span>Showing ${filteredClients.length} of ${agencyWorkspace.clients.length} clients</span></div></article></section>`},
      activity: {label:'Recent activity',visible:true,body:`<section class="agency-work-grid"><aside class="agency-card agency-activity-card"><div class="agency-card-heading"><h3>Recent Activity</h3></div>${agencyRecentActivity()}</aside></section>`},
      stats: {label:'Workspace totals',visible:false,body:`<section class="agency-kpi-grid">${agencyMetric(agencyWorkspace.clients.length,'Total Clients',activeClients.length ? `${activeClients.length} active` : 'Add your first client')}${agencyMetric(totalUsers,'Total Client Users',totalUsers ? 'Across managed accounts' : 'No client users yet')}${studio.on('approvals')?agencyMetric(pending,'Pending Approvals',pending ? 'Templates awaiting review' : 'Nothing waiting'):''}${agencyMetric(agencyWorkspace.generatedAssets.length,'Assets Generated',agencyWorkspace.generatedAssets.length>=500?'Latest 500 files':'Across client accounts')}${studio.on('storage')?agencyMetric(agencyFormatBytes(storage),'Storage Used',`${agencyWorkspace.brandAssets.length} tracked files`):''}</section>`},
      ...(studio.on('reports') ? {reports: {label:'Activity charts',visible:false,body:agencyCharts()}} : {})
    })}`;
}

function agencyApprovalsView() {
  const pending = agencyWorkspace.templates.filter(template => template.status === 'testing');
  const clients = new Map(agencyWorkspace.clients.map(relationship => [relationship.client_organization_id, agencyClientOrganization(relationship)?.name || 'Client']));
  return `<section class="agency-page-heading"><div><h2>Publish tested templates</h2><p>Review client templates that have completed testing and are waiting to be published.</p></div></section><article class="agency-card">${pending.length?`<div class="agency-approval-list">${pending.map(template=>`<div><span><strong>${html(template.name)}</strong><small>${html(clients.get(template.organization_id) || 'Client organization')}</small></span><button class="btn outline" type="button" data-open-agency-template="${template.organization_id}" data-template-id="${template.id}">Open Client</button></div>`).join('')}</div>`:'<div class="agency-table-empty"><strong>No pending approvals</strong><span>Templates in testing will appear here.</span></div>'}</article>`;
}

function agencyCharts() {
  // The query returns the latest 500 files. File types use that entire result.
  const capped = agencyWorkspace.generatedAssets.length >= 500;
  return `<section class="agency-analytics-grid">
    <article class="agency-card agency-chart-card">
      <div class="agency-card-heading"><h3>Client Overview</h3><span>Assets Generated · 9 months${capped?' · Latest 500 files':''}</span></div>
      ${agencyMonthlyChart()}
    </article>
    <article class="agency-card">
      <div class="agency-card-heading"><h3>Asset Types</h3><span>${capped?'Latest 500 files':'All tracked files'}</span></div>
      ${agencyAssetTypes()}
    </article>
  </section>`;
}

function agencyReportsView() {
  return `<section class="agency-page-heading"><div><h2>Reports</h2><p>Track asset generation across the client organizations you manage.</p></div></section>${agencyCharts()}`;
}

function agencyStorageView() {
  const storage = agencyWorkspace.brandAssets.reduce((sum,asset)=>sum + Number(asset.size_bytes || 0),0);
  const byType = new Map();
  agencyWorkspace.brandAssets.forEach(asset => byType.set(asset.category, (byType.get(asset.category) || 0) + Number(asset.size_bytes || 0)));
  return `<section class="agency-page-heading"><div><h2>Storage</h2><p>Storage currently tracked across accessible client brand libraries.</p></div></section><section class="agency-kpi-grid storage-kpis">${agencyMetric(agencyFormatBytes(storage),'Tracked Storage')}${agencyMetric(agencyWorkspace.brandAssets.length,'Brand Files')}${agencyMetric(agencyWorkspace.clients.filter(client=>client.access?.can_view).length,'Accessible Clients')}</section><article class="agency-card"><div class="agency-card-heading"><h3>Storage by File Type</h3><span>Brand Library</span></div>${byType.size?`<div class="agency-storage-breakdown">${[...byType.entries()].sort((a,b)=>b[1]-a[1]).map(([type,size])=>`<div><span>${html(type)}</span><strong>${agencyFormatBytes(size)}</strong></div>`).join('')}</div>`:'<div class="agency-table-empty"><strong>No client files yet</strong><span>Uploaded brand files will be included here.</span></div>'}</article>`;
}

views.approvals = agencyApprovalsView;
views.reports = agencyReportsView;
views.storage = agencyStorageView;

function clientCreateForm() {
  return `<div class="client-create-layout"><form id="agencyClientForm" class="card settings-form"><div class="eyebrow">NEW CLIENT WORKSPACE</div><h2>Create an independent client</h2><p class="muted">This creates the organization and connects it to ${html(state.organization.name)}. Client ownership remains separate.</p><label for="clientName">Organization name</label><input id="clientName" name="name" maxlength="120" required placeholder="Smith Realty Group"><label for="clientWebsite">Website <span class="muted">(optional)</span></label><input id="clientWebsite" name="website" type="url" maxlength="255" placeholder="https://example.com">${industries.fields()}<button class="btn" type="submit">Create Client Workspace</button><button class="btn outline" type="button" data-cancel-add-client>Cancel</button><div id="agencyClientMessage" class="form-message" role="status" aria-live="polite"></div></form><aside class="card client-create-note"><div class="eyebrow">HOW ACCESS WORKS</div><h3>The client stays independent</h3><p>Ditto creates a separate organization for the client. Your agency receives a scoped management relationship; the client’s templates, files, users, and branding remain attached to that client account.</p></aside></div>`;
}

function clientsView() {
  if (agencyWorkspace.showCreateClient) return clientCreateForm();
  const filtered = agencyWorkspace.clients.filter(industries.matches);
  return `<section class="agency-page-heading"><div><h2>Clients</h2><p>Manage the organizations connected to ${html(state.organization.name)}.</p></div><div class="import-entry">${state.organization.id==='103bfc08-181f-421d-ad78-1be52342452a'&&state.isAdmin&&!state.delegatedAccess?'<button type="button" class="btn outline" data-quick-inbox>Client uploads</button>':''}${state.isAdmin&&!state.delegatedAccess?'<button type="button" class="btn outline" data-smart-import="agency">Import brand files</button>':""}<button class="btn agency-add-client" type="button" data-open-add-client>+ Add client</button></div></section>${agencyWorkspace.loading?'<div class="agency-card"><p>Loading clients…</p></div>':`<article class="agency-card agency-clients-card"><div class="agency-card-heading agency-table-heading"><h3>Client Accounts</h3>${industries.filter()}<label>${workspaceIcon('search')}<input type="search" aria-label="Search clients" data-agency-client-search value="${html(agencyWorkspace.query)}" placeholder="Search clients…"></label></div><div class="agency-table-wrap"><table class="agency-client-table"><thead><tr><th>Client</th><th>Industry</th><th>Users</th><th>Templates</th><th>Pending</th><th>Storage</th><th>Status</th><th>Actions</th></tr></thead><tbody>${clientRows(filtered)}</tbody></table></div><div class="agency-table-footer"><span>Showing ${filtered.length} of ${agencyWorkspace.clients.length} clients</span></div></article>`}`;
}

function managedClientDashboard() {
  const access=state.delegatedAccess?.grant||{};
  const brand=access.can_view&&access.can_manage_brand;
  const templates=access.can_view&&access.can_manage_templates&&studio.on('templates');
  const files=brand?state.brandAssets.filter(a=>a.organization_id===state.organization.id):[];
  const featured=files.slice().sort((a,b)=>Number(!!b.is_primary_logo)-Number(!!a.is_primary_logo)).slice(0,3);
  const masters=templates?state.allTemplates.slice(0,3):[];
  const tools=[
    brand?'<button type="button" class="quick-action" data-client-uploads>Upload link & history <span>→</span></button>':'',
    studio.ads()?'<button class="quick-action" onclick="show(\'adlibrary\')">Ad Library <span>→</span></button>':'',
    state.delegatedAccess?.agencyProjects?`<button class="quick-action" data-st="client-projects" data-id="${html(state.delegatedAccess.relationshipId)}">Agency projects <span>→</span></button>`:'',
    access.can_manage_members?`<button class="quick-action" onclick="show('team')">Client team (${state.counts.members}) <span>→</span></button>`:'',
    access.can_manage_settings?`<button class="quick-action" onclick="show('settings')">Client settings <span>→</span></button>`:''
  ].join('');
  const library=brand?`<article class="dashboard-panel co-library">
    <button class="co-heading" type="button" onclick="show('brandkit')">
      ${workspaceIcon('brandkit')}<h3>Brand Library</h3><span>${files.length}</span><b>→</b>
    </button>
    <p>Logos, brand colors and reusable artwork</p>
    ${featured.map(a=>`<div class="co-row">${assetPreview(a)}
      <div><strong>${html(a.name||a.original_filename)}</strong><small>${a.is_primary_logo?'Workspace logo':html(brandCategory(a))}</small></div>
      <button class="co-link" data-brand-download="${html(a.id)}" aria-label="Download ${html(a.name||a.original_filename)}">Download</button></div>`).join('')||'<div class="co-empty">Add the client’s logos and approved artwork here.</div>'}
    <button type="button" class="btn" onclick="show('brandkit')">Open Brand Library →</button>
  </article>`:'';
  const designs=templates?`<article class="dashboard-panel co-templates">
    <button type="button" class="co-heading" onclick="show('templates')">
      ${workspaceIcon('templates')}<h3>Templates</h3><span>${state.allTemplates.length}</span><b>→</b>
    </button>
    <p>Editable designs for the client’s team</p>
    ${masters.map(t=>`<div class="co-row"><span class="co-art">${workspaceIcon('templates')}</span>
      <div><strong>${html(t.name)}</strong><small>${html(t.library_category||'General')} · ${html(t.status||'Draft')}</small></div>
      <button class="co-link" data-open-template="${html(t.id)}" aria-label="Configure ${html(t.name)}">Configure</button></div>`).join('')||'<div class="co-empty">Upload a master PDF to create the first template.</div>'}
    <button type="button" class="btn outline" onclick="show('templates')">Open Templates →</button>
  </article>`:'';
  return `<section class="dashboard-heading"><div><h2>${html(state.organization.name)}</h2></div></section>
    ${library||designs?`<section aria-label="Client resources" class="co-resources">${library}${designs}</section>`:''}
    <section class="dashboard-panel co-management"><h3>Client management</h3>
      ${tools?`<div class="quick-actions">${tools}</div>`:'<p class="muted">No management tools are assigned to your account for this client.</p>'}
      ${studio.on('downloads')?`<button type="button" class="co-link" onclick="show('downloads')">Generated files (${state.organizationAssetCount}) →</button>`:''}
    </section>`;
}

views.clienthome = managedClientDashboard;

async function activateManagedClient(relationship) {
  const client = agencyClientOrganization(relationship);
  if (!client || relationship.status !== 'active' || !relationship.access?.can_view) throw new Error('Client access is not assigned to your agency account.');
  const partnerOrganizationId = state.organization.id;
  state.delegatedAccess = { agencyAds:studio.ads(), agencyProjects:studio.canLink?.(), partnerOrganizationId, relationshipId:relationship.id, grant:relationship.access };
  state.organization = {...client,parentPalette:workspaceColors.effective(state.organization)};
  state.actualIsAdmin = true;
  state.previewAsUser = false;
  state.isAdmin = true;
  state.currentView = 'clienthome';
  state.homeQuery = '';
  state.homeCategory = 'All';
  state.templates = [];
  state.allTemplates = [];
  state.deletedTemplates = [];
  state.brandAssets = [];
  state.allBrandAssets = [];
  state.personalItems = [];
  state.recentGeneratedAssets = [];
  library.categoryFilter = 'All';
  library.generatedAssets = [];
  organizationAdmin.members = [];
  workflow.template = null;
  workflow.fields = [];
  const organizationId = client.id;
  const [membersResult, assetsResult, userAssetsResult, recentAssetsResult] = await Promise.all([
    sb.from('organization_members').select('*', {count:'exact',head:true}).eq('organization_id', organizationId),
    sb.from('generated_assets').select('*', {count:'exact',head:true}).eq('organization_id', organizationId),
    sb.from('generated_assets').select('*', {count:'exact',head:true}).eq('organization_id', organizationId).eq('user_id', state.userId),
    sb.from('generated_assets').select('id,template_id,output_format,created_at,user_id,templates(name)').eq('organization_id', organizationId).order('created_at', {ascending:false}).limit(5)
  ]);
  const error = membersResult.error || assetsResult.error || userAssetsResult.error || recentAssetsResult.error;
  if (error) throw error;
  state.organizationAssetCount = assetsResult.count || 0;
  state.userAssetCount = userAssetsResult.count || 0;
  state.recentGeneratedAssets = recentAssetsResult.data || [];
  state.counts = {templates:0,members:membersResult.count || 0,assets:state.organizationAssetCount};
  await Promise.all([loadTemplates(), loadLibraryState(), loadProducts(client.id),studio.load()]);
  applyOrganizationTheme();
  document.getElementById('sidebarOrganization').textContent = client.name;
  document.getElementById('organizationLogoFallback').textContent = client.name;
  document.getElementById('mobileOrganizationFallback').textContent = client.name;
  document.getElementById('organizationEyebrow').textContent = client.name.toUpperCase();
  document.getElementById('managedClientName').textContent = client.name;
  applyRoleView();
  renderWorkspaceSwitcher();
  show('clienthome');
}

async function returnToAgencyWorkspace(destination='home') {
  const partnerOrganizationId = state.delegatedAccess?.partnerOrganizationId;
  if (!partnerOrganizationId) return;
  document.getElementById('managedClientNotice').classList.add('hidden');
  content.innerHTML = '<div class="card"><p class="muted">Returning to your agency dashboard…</p></div>';
  await activateOrganization(partnerOrganizationId);
  show(destination);
}

views.clients = clientsView;
adminDashboardView = function() {
  return state.organization?.organization_type === 'partner' ? agencyDashboardView() : organizationAdminDashboard();
};

const dashboardApplyRoleView = applyRoleView;
applyRoleView = function() {
  dashboardApplyRoleView();
  agencyFind.reset();
  const delegated = state.delegatedAccess;
  const nav = Object.fromEntries([...document.querySelectorAll('.nav button')].map(button => [button.dataset.view, button]));
  if (delegated) {
    const access = delegated.grant;
    nav.clients.hidden = true;
    nav.home.textContent = 'Client Overview';
    nav.templates.hidden = !access.can_manage_templates;
    nav.builder.hidden = !access.can_manage_templates;
    nav.team.hidden = !access.can_manage_members;
    nav.settings.hidden = !access.can_manage_settings;
    nav.brandkit.hidden = !access.can_manage_brand;
    nav.mylibrary.hidden = true;
    nav.downloads.hidden = false;
    nav.approvals.hidden = true;
    nav.reports.hidden = true;
    nav.storage.hidden = true;
    nav.team.textContent = 'Client Team';
    nav.settings.textContent = 'Client Settings';
    document.querySelector('.side').classList.remove('agency-side');
    document.getElementById('sidebarRole').textContent = 'Managed Client';
    document.getElementById('rolePreviewToggle').classList.add('hidden');
    document.getElementById('previewNotice').classList.add('hidden');
    document.getElementById('managedClientNotice').classList.remove('hidden');
    refreshNavIcons(nav);
    document.body.classList.remove('agency-mode');
    document.getElementById('agencyTopbar').classList.add('hidden');
    return;
  }
  const partnerAdmin = state.organization?.organization_type === 'partner' && state.isAdmin;
  document.getElementById('managedClientNotice').classList.add('hidden');
  nav.clients.hidden = !partnerAdmin;
  nav.home.textContent = partnerAdmin ? 'Agency Dashboard' : 'Dashboard';
  nav.team.textContent = partnerAdmin ? 'Agency Team' : 'Team';
  nav.settings.textContent = partnerAdmin ? 'Agency Settings' : 'Settings';
  nav.mylibrary.hidden = partnerAdmin;
  nav.downloads.hidden = partnerAdmin;
  nav.approvals.hidden = !partnerAdmin;
  nav.reports.hidden = !state.isAdmin;
  nav.storage.hidden = !partnerAdmin;
  document.querySelector('.side').classList.toggle('agency-side', partnerAdmin);
  refreshNavIcons(nav);
  document.body.classList.toggle('agency-mode', partnerAdmin);
  document.getElementById('agencyTopbar').classList.toggle('hidden', !partnerAdmin);
  if (partnerAdmin) {
    document.getElementById('sidebarRole').textContent = state.membership?.role === 'owner' ? 'Agency Owner' : 'Agency Admin';
    const name = state.profile?.full_name || state.profile?.email || 'Agency Admin';
    document.getElementById('agencyAvatar').textContent = name.split(/\s+/).map(part=>part[0]).join('').slice(0,2).toUpperCase();
    document.getElementById('agencyUserName').textContent = name;
    document.getElementById('agencyOrganizationName').textContent = state.organization.name;

  }
};

const dashboardShow = show;
show = function(view) {
  agencyFind.reset();
  if (state.delegatedAccess) {
    const access = state.delegatedAccess.grant;
    const allowed = {adlibrary:studio.ads(),projects:access.can_manage_brand,proofs:access.can_manage_brand,profile:true,requests:true,clienthome:true,home:true,templates:access.can_manage_templates,builder:access.can_manage_templates,brandkit:access.can_manage_brand,team:access.can_manage_members,settings:access.can_manage_settings,downloads:true};
    if (!allowed[view]) view = 'clienthome';
    if (view === 'home') view = 'clienthome';
    dashboardShow(view);
    title.textContent = {profile:'My profile',requests:'Requests',clienthome:'Client Overview',templates:'Client Templates',builder:'Template Builder',brandkit:'Client Brand Library',team:'Client Team',settings:'Client Settings',downloads:'Client Files'}[view] || 'Client Overview';
    document.querySelectorAll('.nav button').forEach(button => button.classList.toggle('active', button.dataset.view === (view === 'clienthome' ? 'home' : view)));
    return;
  }
  const partnerAdmin = state.organization?.organization_type === 'partner' && state.isAdmin;
  if (view === 'clients' && !partnerAdmin) view = 'home';
  if (view==='reports' && !state.isAdmin) view='home';
  if (['approvals','storage'].includes(view) && !partnerAdmin) view = 'home';
  dashboardShow(view);
  if (partnerAdmin && view === 'home') title.textContent = studio.publishing()&&!studio.jobs()?'Publisher Dashboard':'Agency Dashboard';
  if (partnerAdmin && view === 'team') title.textContent = 'Agency Team';
  if (partnerAdmin && view === 'settings') title.textContent = studio.publishing()&&!studio.jobs()?'Publisher Settings':'Agency Settings';
  if (partnerAdmin && view === 'approvals') title.textContent = 'Approvals';
  if (state.isAdmin && view === 'reports') title.textContent = 'Reports';
  if (partnerAdmin && view === 'storage') title.textContent = 'Storage';
};

async function createAgencyClient(form) {
  if (agencyWorkspace.busy) return;
  agencyWorkspace.busy = true;
  const button = form.querySelector('button[type=submit]');
  const message = document.getElementById('agencyClientMessage');
  button.disabled = true;
  message.className = 'form-message muted';
  message.textContent = 'Creating the independent client workspace…';
  try {
    const { data, error } = await sb.functions.invoke('partner-management', { body: { action:'create_client', partner_organization_id:state.organization.id, name:form.elements.name.value.trim(), website:form.elements.website.value.trim() || null, industry:form.elements.industry.value.trim() || null } });
    if (error) { let detail=error.message; try { detail=(await error.context.json()).error||detail; } catch {} throw new Error(detail); }
    if (data?.error) throw new Error(data.error);
    const specialty=form.elements.specialty.value.trim();
    if(specialty){
      try{
        const result=await sb.from('organizations').update({specialty}).eq('id',data.client.id).select('id').single();
        if(result.error)throw result.error;
      }catch{alert('The client was created. Save the specialty in Client Settings.');}
    }
    agencyWorkspace.query='';agencyWorkspace.industry='';
    agencyWorkspace.showCreateClient = false;
    await loadAgencyData();
    show('clients');
  } catch (error) {
    message.className = 'form-message error';
    message.textContent = error.message || 'The client workspace could not be created.';
    button.disabled = false;
  } finally { agencyWorkspace.busy = false; }
}

content.addEventListener('click', async event => {
  if (event.target.closest('[data-open-add-client]')) { agencyWorkspace.showCreateClient = true; show('clients'); return; }
  if (event.target.closest('[data-cancel-add-client]')) { agencyWorkspace.showCreateClient = false; show('clients'); return; }
  if (event.target.closest('[data-return-to-agency]')) { await returnToAgencyWorkspace(); return; }
  const approvalTemplate = event.target.closest('[data-open-agency-template]');
  if (approvalTemplate) {
    const relationship = agencyWorkspace.clients.find(item => item.client_organization_id === approvalTemplate.dataset.openAgencyTemplate);
    if (!relationship) return;
    content.innerHTML = '<div class="card"><p class="muted">Opening the client template…</p></div>';
    try { await activateManagedClient(relationship); await openTemplate(approvalTemplate.dataset.templateId); }
    catch (error) { await returnToAgencyWorkspace('clients').catch(() => {}); content.insertAdjacentHTML('afterbegin', `<div class="notice error">${html(error.message || 'The template could not be opened.')}</div>`); }
    return;
  }
  const details = event.target.closest('[data-client-details]');
  if(details)await openAgencyClient(details);
});
async function openAgencyClient(details){
    const relationship = agencyWorkspace.clients.find(item => item.id === details.dataset.clientDetails);
    if (!relationship) return;
    content.innerHTML = '<div class="card"><p class="muted">Opening the client workspace…</p></div>';
    try { await activateManagedClient(relationship); }
    catch (error) {
      const message = error.message || 'The client workspace could not be opened.';
      await returnToAgencyWorkspace('clients').catch(() => {});
      content.insertAdjacentHTML('afterbegin', `<div class="notice error">${html(message)}</div>`);
    }
  }


// Keep both filters independent. Updating the rows preserves focus, selection and IME composition.
content.addEventListener('input', ({target})=>{
  if(!target.matches('[data-agency-client-search]'))return;
  agencyWorkspace.query=target.value;
  const card=target.closest('.agency-clients-card');
  const matches=agencyWorkspace.clients.filter(industries.matches);
  card.querySelector('tbody').innerHTML=clientRows(matches);
  card.querySelector('.agency-table-footer span').textContent='Showing '+matches.length+' of '+agencyWorkspace.clients.length+' clients';
});

const agencyFind=(()=>{
  const input=document.getElementById('agencyGlobalSearch'),scope=document.getElementById('agencyScope');
  const box=input.closest('.agency-global-search'),list=box.querySelector('[data-art-results]');
  let pending,revision=0,workspace;
  const enabled=()=>state.isAdmin&&!state.delegatedAccess&&state.organization?.organization_type==='partner';
  function close(){
    revision++;list.hidden=true;list.replaceChildren();
  }
  function reset(){
    close();pending=null;input.value='';
    if(workspace!==state.organization?.id||!enabled()){
      workspace=state.organization?.id;
      agencyWorkspace.query='';agencyWorkspace.industry='';
    }
    scope.value='Clients';
    scope.querySelector('[value="Projects"]').disabled=!(enabled()&&studio.jobs());
    scope.querySelector('[value="Projects"]').hidden=scope.querySelector('[value="Projects"]').disabled;
    describe();
  }
  function describe(){
    input.placeholder='Search '+scope.value.toLowerCase();
    input.setAttribute('aria-label',input.placeholder+' across workspace');
  }
  // Reuse the dashboard's in-flight project list. Never fetch artwork to search its metadata.
  function projects(){
    const id=state.organization.id;
    if(pending?.id===id)return pending.request;
    const read=async(fn,action)=>{
      const {data,error}=await sb.rpc(fn,{workspace:id,action,args:{}});
      if(error||!data)throw Error('Projects unavailable');
      return data;
    };
    const request=Promise.all([read('ditto_workspace','folders'),read('ditto_project_clients','list')]);
    pending={id,request};
    request.catch(()=>{if(pending?.request===request)pending=null});
    return request;
  }
  function projectRows([folders,index],files,add){
    const byId=new Map(folders.map(f=>[f.id,f]));
    for(const f of folders){
      let root=f;
      while(root.parent&&byId.has(root.parent))root=byId.get(root.parent);
      if(root.issue||index.links[root.id]===null)continue;
      const client=index.clients[index.links[root.id]]||'';
      const name=projectRules.title(index.numberLabel,index.numbers?.[f.id],f.name,client);
      const attrs='data-dash-job="'+html(f.id)+'"';
      if(!files)add(attrs,name,client||'Project',f.name,client);
      else for(const doc of f.documents||[])add(attrs+' data-doc="'+html(doc.id)+'"',doc.original_filename||doc.name,[client,name].filter(Boolean).join(' · '),doc.name,client);
    }
  }
  async function search(){
    close();
    const term=input.value.toLowerCase().trim(),id=state.organization?.id,serial=revision;
    if(!term||!enabled()||agencyWorkspace.loading)return;
    const files=scope.value==='Files',clients=scope.value==='Clients',matches=[];
    const active=()=>serial===revision&&enabled()&&state.organization.id===id;
    const add=(attrs,name,detail,extra='',client='')=>{
      const title=String(name||'').toLowerCase();
      const rank=title===term?0:title.startsWith(term)?1:title.includes(term)?2:
        industries.clientMatch(client,term)||[detail,extra].join(' ').toLowerCase().includes(term)?3:4;
      if(rank<4)matches.push({attrs,name,detail,rank});
    };
    const permitted=new Map();
    for(const c of agencyWorkspace.clients){
      if(c.status!=='active'||!c.access?.can_view)continue;
      const org=agencyClientOrganization(c);
      if(!org)continue;
      if(clients)add('data-client-details="'+html(c.id)+'"',org.name,org.industry||'Client',org.specialty,org.name);
      if(files&&c.access.can_manage_brand)permitted.set(c.client_organization_id,{id:c.id,name:org.name});
    }
    if(files)for(const a of agencyWorkspace.brandAssets){
      const c=permitted.get(a.organization_id);
      if(c)add('data-incoming="'+html(c.id)+'" data-open-art="'+html(a.id)+'"',a.original_filename||a.name,c.name+' · Brand Library',a.name,c.name);
    }
    list.hidden=false;
    let notice='';
    if(!clients&&studio.jobs()){
      list.textContent='Searching…';
      try{
        const data=await projects();
        if(!active())return;
        projectRows(data,files,add);
      }catch{
        if(!active())return;
        notice='Could not load projects. Try again.';
      }
    }
    matches.sort((a,b)=>a.rank-b.rank||String(a.name).localeCompare(b.name));
    list.innerHTML=matches.slice(0,20).map(r=>'<button type="button" '+r.attrs+'><span><strong>'+html(r.name)+'</strong><small>'+html(r.detail)+'</small></span><span aria-hidden="true">→</span></button>').join('');
    if(!matches.length&&!notice)notice='No matching '+scope.value.toLowerCase()+'.';
    if(matches.length>20)notice+=' Showing the first 20 matches. Refine your search.';
    if(notice)list.insertAdjacentHTML('beforeend','<small>'+html(notice)+'</small>');
  }
  scope.onchange=()=>{describe();input.focus();search()};
  input.oninput=search;
  input.onclick=()=>{if(list.hidden)search()};
  box.addEventListener('keydown',e=>{
    const buttons=[...list.querySelectorAll('button')],i=buttons.indexOf(e.target);
    if(e.key==='Escape'){e.preventDefault();close();input.focus()}
    if(e.target===scope||e.isComposing)return;
    if(e.key==='ArrowDown'&&buttons.length){e.preventDefault();buttons[(i+1)%buttons.length].focus()}
    if(e.key==='ArrowUp'&&i>=0){e.preventDefault();(buttons[i-1]||input).focus()}
    if(e.key==='Enter'&&e.target===input&&buttons.length){e.preventDefault();buttons[0].click()}
  });
  document.addEventListener('pointerdown',e=>{if(!list.hidden&&!box.contains(e.target))close()});
  document.addEventListener('focusin',e=>{if(!list.hidden&&!box.contains(e.target))close()});
  list.addEventListener('click',e=>{
    const b=e.target.closest('button');
    if(!b||!enabled())return;
    if(b.dataset.dashJob){e.stopPropagation();studio.openJob(b.dataset.dashJob,b.dataset.doc||'')}
    if(b.dataset.clientDetails)openAgencyClient(b);
    if(b.dataset.incoming)openIncomingFile(b);
    close();
  });
  return {reset,projects};
})();

document.getElementById('exitManagedClient').addEventListener('click', () => returnToAgencyWorkspace().catch(error => {
  content.innerHTML = `<div class="card"><p class="error">${html(error.message || 'The agency dashboard could not be opened.')}</p></div>`;
}));

content.addEventListener('submit', event => {
  if (event.target.id !== 'agencyClientForm') return;
  event.preventDefault();
  createAgencyClient(event.target);
});
