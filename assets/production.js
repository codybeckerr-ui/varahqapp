/* Presets are copied, never linked to templates after selection. */
const productKinds={print:'Print',social:'Social media',digital:'Digital',large:'Large format'};
function stockProduct(kind,[name,width,height,x,y]){
  const print=['print','large'].includes(kind),large=kind==='large';
  return {name,kind,width,height,...(print?{autoBleed:true}:{}),bleed:print?x??.125:0,safe:print?large ? .5 : .125:x??0,
    safeY:print?large ? .5 : .125:y??0,dpi:print?large?150:300:0,marks:false,pages:1,...foldDefaults(name),
    format:print?'pdf':'png',color:print?'CMYK':'sRGB',quality:95,review:false};
}
let productStore={org:null,list:[]};
async function loadProducts(org){
  productStore={org,list:[]};
  if(!state.actualIsAdmin || (state.delegatedAccess && !state.delegatedAccess.grant.can_manage_templates))return;
  try{
    const [own,inherited]=await Promise.all([sb.from('production_presets').select('*').eq('organization_id',org).order('name'),sb.rpc('ditto_inherited',{org})]);
    if(own.error||inherited.error)throw own.error||inherited.error;
    if(state.organization.id===org)productStore={org,list:[...own.data,...inherited.data]};
  }catch(e){if(state.organization.id===org)productStore={org,list:[],failed:true};}
}
function productChoices(kind){
  const saved=productStore.org===state.organization.id?productStore.list.filter(x=>x.spec?.kind===kind):[];
  return [...saved.map(x=>({label:(x.organization_id===state.organization.id?'Company':'Agency')+(x.is_default?' default':'')+' · '+x.name,spec:x.spec,default:x.is_default})),
    ...products[kind].map(item=>({label:item[0],group:productGroup.get(item),spec:stockProduct(kind,item)}))];
}
const specOption=(value,label,selected)=>`<option value="${html(value)}" ${selected?'selected':''}>${html(label)}</option>`;
function productSummary(s){
  if(!s)return 'Use the original PDF and existing download options.';
  const inches=s.format==='pdf';
  const dim=(w,h)=>Number(w.toFixed(4))+' × '+Number(h.toFixed(4));
  if(!inches)return dim(s.width,s.height)+' px · sRGB · '+s.format.toUpperCase()+' · No bleed';
  return 'Trim '+dim(s.width,s.height)+' in · '+(s.autoBleed?'Output ':'Upload ')+dim(s.width+2*s.bleed,s.height+2*s.bleed)+' in including bleed · '+s.pages+' page'+(s.pages===1?'':'s')+' · PDF';
}
function productEditor(s,mode,locked=false){
  const kind=s?.kind, print=s?.format==='pdf',unit=print?'in':'px';
  const num=(key,label,min,max,step='any')=>`<label>${label}<input type="number" inputmode="${step===1?'numeric':'decimal'}" data-spec="${key}" value="${html(s[key])}" min="${min}" max="${max}" step="${step}" required></label>`;
  const toggle=(key,label)=>`<label class="spec-check"><input type="checkbox" data-spec="${key}" ${s[key]?'checked':''}>${label}</label>`;
  const choices=kind?productChoices(kind):[];
  const same=choices.findIndex(x=>Object.keys(x.spec).every(k=>x.spec[k]===s[k]));
  return `<section class="production" data-editor="${mode}">
    <h3>Size & output</h3>
    ${productStore.failed?'<p role="alert">Saved sizes are unavailable. Reload before using company defaults.</p>':''}
    <fieldset ${locked?'disabled':''}>
    ${locked?'':'<button type="button" class="btn outline" data-catalog>Find a product</button>'}
    <div class="spec-grid">
      <label>Asset type<select data-product-kind>${specOption('','Original PDF settings',!kind)}${Object.entries(productKinds).map(([k,v])=>specOption(k,v,kind===k)).join('')}</select></label>
      ${s?`<label>Size preset<select data-product-size>${choices.map((x,i)=>specOption(i,x.label+' · '+displaySize(x.spec),same===i)).join('')}${specOption('custom','Custom size',same<0)}</select></label>
        <label class="spec-wide">Preset name<input data-spec="name" maxlength="80" value="${html(s.name)}" required></label>
        ${num('width','Width ('+unit+')',print ? .25 : 1,print?196:12000,print?'any':1)}
        ${num('height','Height ('+unit+')',print ? .25 : 1,print?196:12000,print?'any':1)}
        ${print?`${num('bleed','Bleed per edge (in)',0,2)}${num('dpi','Image target (PPI)',36,1200,1)}
          ${num('pages','Pages / sides',1,10,1)}
          <label>PDF color<select data-spec="color">${specOption('CMYK','DeviceCMYK',s.color==='CMYK')}${specOption('Embedded','Embedded CMYK intent',s.color==='Embedded')}${specOption('Preserve','Keep source colors',s.color==='Preserve')}</select></label>`:
          `<label>Download<select data-spec="format">${specOption('png','PNG',s.format==='png')}${specOption('jpg','JPG',s.format==='jpg')}</select></label>${s.format==='jpg'?num('quality','JPEG quality',40,100,1):''}`}
        ${num('safe','Safe left / right ('+unit+')',0,print?24:6000)}
        ${num('safeY','Safe top / bottom ('+unit+')',0,print?24:6000)}
        ${print?`<label class="spec-wide">Fold guides<select data-spec="fold">${Object.entries({'':'No folds',half:'Half · vertical',halfY:'Half · horizontal',thirds:'Thirds · vertical',thirdsY:'Thirds · horizontal',gate:'Gate · vertical',gateY:'Gate · horizontal'}).map(([v,l])=>specOption(v,l,(s.fold||'')===v)).join('')}</select></label>`:''}
        ${print?toggle('autoBleed','Add missing bleed at finished size')+toggle('marks','Add crop marks'):''}
        ${toggle('review','Require a second person to approve downloads')}
      `:''}
    </div>
    <p class="spec-summary" aria-live="polite">${html(productSummary(s))}</p>
    ${s&&!locked?`<div class="spec-controls">
      <button type="button" class="btn outline" data-spec-action="swap">Rotate size</button>
      ${mode==='builder'?'<button type="button" class="btn outline" data-spec-action="check">Check artwork</button>':''}
      <button type="button" class="btn outline" data-spec-action="copy">Duplicate preset</button>
      <button type="button" class="btn outline" data-spec-action="save">Save preset</button>
      <label class="spec-check"><input type="checkbox" data-spec-default>Make default for ${productKinds[kind].toLowerCase()}${state.organization.organization_type==='partner'?' and share with active clients':''}</label>
    </div><small>Edits apply to this template. Save a preset to reuse it. ${kind==='large'?'Confirm finishing allowances with your printer.':''}</small>`:''}
    </fieldset><div class="spec-status" role="status"></div></section>`;
}
function readProduct(root){
  const kind=root.querySelector('[data-product-kind]').value;
  if(!kind)return null;
  const spec=stockProduct(kind,products[kind][0]);
  for(const input of root.querySelectorAll('[data-spec]')){
    spec[input.dataset.spec]=input.type==='checkbox'?input.checked:input.type==='number'?Number(input.value):input.value;
  }
  if(!spec.fold)delete spec.fold;
  spec.name=spec.name.trim();
  return spec;
}
function paintGuides(s){
  const canvas=document.getElementById('templateCanvas');
  if(!canvas)return;
  canvas.querySelectorAll('.art-guide,.panel-band').forEach(x=>x.remove());
  if(!s)return;
  if(needsBleed(workflow.pages[workflow.page],s))s={...s,bleed:0};
  addFoldGuides(canvas,s);
  const x=s.width+2*s.bleed,y=s.height+2*s.bleed;
  for(const [label,dx,dy] of [['trim',s.bleed,s.bleed],['safe',s.bleed+s.safe,s.bleed+s.safeY]]){
    if(!dx&&!dy)continue;
    const guide=document.createElement('span');
    guide.className='art-guide '+label;
    guide.style.inset=100*dy/y+'% '+100*dx/x+'%';
    canvas.append(guide);
  }
}
function syncProduct(root,s,replace){
  if(root.dataset.editor==='builder'){
    workflow.production=s;
    workflow.inferredBleed=false;
    markDirty();
    paintGuides(s);
  }
  if(replace)root.outerHTML=productEditor(s,root.dataset.editor);
  else{
    root.querySelector('.spec-summary').textContent=productSummary(s);
    root.querySelector('.spec-status').textContent='';
    const select=root.querySelector('[data-product-size]');
    if(select)select.value='custom';
  }
}
content.addEventListener('input',e=>{
  const el=e.target,root=el.closest('[data-editor]');
  if(!root||!el.matches('[data-spec]'))return;
  syncProduct(root,readProduct(root),['format','fold'].includes(el.dataset.spec));
});
content.addEventListener('change',e=>{
  const el=e.target,root=el.closest('[data-editor]');
  if(!root)return;
  if(el.matches('[data-product-kind]')){
    if(!el.value)return syncProduct(root,null,true);
    const items=productChoices(el.value);
    syncProduct(root,{...(items.find(item=>item.default)||items.find(item=>!('default' in item))).spec},true);
  }else if(el.matches('[data-product-size]')){
    const s=readProduct(root);
    syncProduct(root,el.value==='custom'?{...s,name:'Custom'}:{...productChoices(s.kind)[Number(el.value)].spec},true);
  }
});
content.addEventListener('click',async e=>{
  const btn=e.target.closest('[data-spec-action]');
  if(!btn)return;
  const root=btn.closest('[data-editor]'),s=readProduct(root),message=root.querySelector('.spec-status');
  const org=state.organization.id;
  if(btn.dataset.specAction==='copy'){
    const input=root.querySelector('[data-spec=name]');
    input.value=(s.name.slice(0,72)+' copy').trim();
    root.querySelector('[data-spec-default]').checked=false;
    input.dispatchEvent(new Event('input',{bubbles:true}));input.select();return;
  }
  if(btn.dataset.specAction==='swap')return syncProduct(root,rotateSpec(s),true);
  for(const input of root.querySelectorAll('[data-spec]'))if(!input.reportValidity())return;
  btn.disabled=true;
  try{
    if(btn.dataset.specAction==='check'){
      message.textContent='Checking the master PDF…';
      const result=await templateRequest('preflight',{production:s,fields:workflow.fields});
      message.textContent='Dimensions and editable areas passed. '+result.warnings.join(' ');
      return;
    }
    const {production}=await templateRequest('validate_preset',{production:s});
    const make_default=root.querySelector('[data-spec-default]').checked;
    if(!root.isConnected||org!==state.organization.id)return;
    const exists=productStore.list.find(x=>x.organization_id===org&&x.name===production.name);
    const previous=productStore.list.find(x=>x.organization_id===org&&x.is_default&&x.spec.kind===production.kind);
    if((exists||make_default&&previous)&&!confirm('Update the saved preset or default? Existing templates keep their settings.'))return;
    const {error}=await sb.rpc('save_ditto_preset',{org,settings:production,make_default});
    if(error)throw error;
    if(org!==state.organization.id)return;
    await loadProducts(org);
    if(root.isConnected){
      if(root.dataset.editor==='settings')show('settings');else root.outerHTML=productEditor(s,root.dataset.editor);
      content.querySelector('.spec-status').textContent='Preset saved for '+state.organization.name+'.';
    }
  }catch(error){message.textContent='Check required · '+error.message;}
  finally{btn.disabled=false;}
});

function offerPrintRequest(asset_id){
  const form=document.createElement('form');
  const {id:template_id,revision}=workflow.template;
  const organization_id=state.organization.id;
  form.className='spec-controls';
  form.innerHTML='<label>Print quantity<input type="number" min="1" max="100000" required></label><button class="btn outline">Request printing</button><small role="status">Internal request only. No order or charge.</small>';
  form.onsubmit=async e=>{
    e.preventDefault();
    const button=form.querySelector('button');
    button.disabled=true;
    const {error}=await sb.from('ditto_requests').insert({organization_id,template_id,revision,asset_id,quantity:Number(form.querySelector('input').value)});
    form.querySelector('small').textContent=error?error.message:'Request sent to your team. No order has been placed.';
    button.disabled=!error;
  };
  document.getElementById('downloadResult').append(form);
}

views.requests=()=>'<section class="card"><h2>Proofs & print requests</h2><p>Approvals apply only to the submitted details and template version. Print requests stay within your team.</p><div id="requestRows" aria-live="polite">Loading requests…</div></section>';
const showWithProducts=show;
show=function(view){
  showWithProducts(view);
  if(state.currentView==='requests')loadRequests();
};
async function loadRequests(){
  const root=document.getElementById('requestRows');
  if(!root)return;
  const reviewer=state.delegatedAccess?state.delegatedAccess.grant.can_review_approvals:state.isAdmin;
  let query=sb.from('ditto_requests').select('*,templates(name,revision,status),profiles!ditto_requests_user_id_fkey(full_name)').eq('organization_id',state.organization.id).order('created_at',{ascending:false});
  if(!reviewer)query=query.eq('user_id',state.userId);
  const {data,error}=await query;
  if(!root.isConnected)return;
  if(error){root.textContent=error.message;return;}
  root.innerHTML=data.map(item=>{
    const own=item.user_id===state.userId;
    const stale=!item.asset_id&&(item.templates?.revision!==item.revision||item.templates?.status!=='published');
    const decision=reviewer&&!own&&!stale&&item.status==='pending';
    return `<article class="request-item" data-id="${html(item.id)}"><h3>${html(item.templates?.name||'Template')} · ${item.asset_id?'Print × '+html(item.quantity):'Proof'}</h3>
      <p>${own?'You':html(item.profiles?.full_name||'Team member')} · ${new Date(item.created_at).toLocaleString()} · <strong>${stale?'Version changed — submit again':html(item.status)}</strong></p>
      <div class="spec-controls">
      ${!stale&&!item.asset_id?'<button class="btn outline" data-request="preview">View proof</button>':''}
      ${decision?'<button class="btn" data-request="approved">Approve</button><button class="btn outline" data-request="declined">Decline</button>':''}
      ${own&&!stale&&!item.asset_id&&item.status==='approved'?'<button class="btn" data-request="open">Open for download</button>':''}
      </div><div role="status"></div></article>`;
  }).join('')||'<p>No requests yet.</p>';
  root.onclick=async e=>{
    const button=e.target.closest('[data-request]');
    if(!button)return;
    const row=button.closest('[data-id]'),message=row.querySelector('[role=status]');
    const item=data.find(r=>r.id===row.dataset.id);
    const action=button.dataset.request;
    button.disabled=true;
    try{
      if(action==='open'){
        await openTemplate(item.template_id,'personalize');
        if(workflow.template?.id!==item.template_id||state.currentView!=='personalize')return;
        for(const f of workflow.fields)if(f.user_editable)workflow.values[f.variable_name]=item.field_values[f.variable_name];
        paintWorkflow();
      }else if(action==='preview'){
        const page=Number(button.dataset.page||0);
        const result=await templateRequest('review_preview',{request_id:item.id,template_id:item.template_id,page});
        const img=new Image();img.alt='Proof page '+(page+1);img.src='data:image/png;base64,'+result.file;
        message.replaceChildren(img);
        if(result.pages>1){
          button.dataset.page=(page+1)%result.pages;
          button.textContent='View page '+(Number(button.dataset.page)+1);
        }
      }else{
        const {error}=await sb.from('ditto_requests').update({status:action}).eq('id',item.id).eq('status','pending').select('id').single();
        if(error)throw error;
        if(root.isConnected)await loadRequests();
      }
    }catch(error){message.textContent=error.message;}
    finally{button.disabled=false;}
  };
}

function agencyAccessPanel(){
  if(!state.isAdmin||state.delegatedAccess||state.organization.organization_type!=='partner')return '';
  const clients=agencyWorkspace.clients.filter(c=>c.status==='active'&&c.access?.can_manage_members&&c.access.can_view);
  const admins=organizationAdmin.members.filter(m=>m.user_id!==state.userId&&['owner','admin'].includes(m.role));
  if(!clients.length||!admins.length)return '<p class="notice">To assign client access, add an agency admin and a client you can manage.</p>';
  return `<form id="assignClient" class="production"><h3>Agency admin access</h3>
    <p>Choose the client and the permissions this admin should have. Saving replaces your previous assignment.</p>
    <div class="spec-grid"><label>Client<select name="client">${clients.map(c=>specOption(c.id,agencyClientOrganization(c)?.name,false)).join('')}</select></label>
    <label>Agency admin<select name="person">${admins.map(m=>specOption(m.user_id,m.profiles?.full_name||m.profiles?.email||m.user_id,false)).join('')}</select></label>
    ${[['templates','Manage templates'],['brand','Manage brand'],['settings','Manage settings'],['approvals','Review requests']].map(([k,v])=>`<label class="spec-check"><input name="right" type="checkbox" value="${k}">${v}</label>`).join('')}</div>
    <div class="spec-controls"><button class="btn">Assign access</button><button class="btn outline" value="remove">Revoke access</button></div><p role="status"></p></form>`;
}
const originalTeamView=teamView;
teamView=()=>originalTeamView()+agencyAccessPanel();
views.team=teamView;
content.addEventListener('submit',async e=>{
  const form=e.target;
  if(form.id!=='assignClient')return;
  e.preventDefault();
  const data=new FormData(form);
  const remove=e.submitter?.value==='remove';
  if(!remove&&data.getAll('right').includes('approvals')&&!data.getAll('right').includes('templates')){
    form.querySelector('[role=status]').textContent='Include template access so this admin can view the proof.';return;
  }
  if(remove&&!confirm('Revoke this admin’s access to the selected client?'))return;
  const {error}=await sb.rpc('ditto_delegate',{rel:data.get('client'),person:data.get('person'),rights:remove?[]:['view',...data.getAll('right')]});
  form.querySelector('[role=status]').textContent=error?error.message:remove?'Access revoked.':'Access saved.';
});

views.profile=()=>`${!state.isAdmin&&!state.delegatedAccess?portraitPanel():''}<section class="card"><h2>Personal details</h2><p>These details fill approved fields when you open a template.</p>
  <form id="dittoProfile" class="settings-form">
  ${[['full_name','Full name'],['title','Job title'],['phone','Phone'],['website','Website']].map(([k,label])=>`<label>${label}<input name="${k}" maxlength="120" value="${html(state.profile?.[k]||'')}"></label>`).join('')}
  <button class="btn">Save profile</button><p role="status"></p></form></section>
  <section class="production"><h3>Account access</h3><p>${html(state.profile?.email)}</p><form id="dittoPassword" class="settings-form">
    <label>New password<input type="password" minlength="12" autocomplete="new-password" required></label>
    <button class="btn">Set password</button><p role="status"></p></form></section>`;
content.addEventListener('submit',async e=>{
  const form=e.target;
  if(!['dittoProfile','dittoPassword'].includes(form.id))return;
  e.preventDefault();
  form.querySelector('button').disabled=true;
  const msg=form.querySelector('[role=status]');
  try{
    if(form.id==='dittoPassword'){
      const {error}=await sb.auth.updateUser({password:form.querySelector('input').value});
      form.reset();
      if(error)throw error;
      msg.textContent='Password saved.';
    }else{
      const values=Object.fromEntries(new FormData(form));
      const {error}=await sb.from('profiles').update(values).eq('id',state.userId).select('id').single();
      if(error)throw error;
      Object.assign(state.profile,values);
      msg.textContent='Profile saved.';
    }
  }catch(error){msg.textContent=error.message;}
  finally{form.querySelector('button').disabled=false;}
});
const baseSettings=views.settings;
views.settings=()=>{
  const org=state.organization.id;
  const available=productStore.org===org?productStore.list:[];
  if(!state.isAdmin||state.delegatedAccess&&!state.delegatedAccess.grant.can_manage_templates)return baseSettings();
  return baseSettings()+`<section class="production"><h3>Reusable sizes</h3><p>Defaults apply when you choose an asset type. Your company’s default takes precedence over its agency’s.</p>
  ${available.map(x=>`<article class="request-item"><strong>${html(x.name)}</strong> · ${x.organization_id!==org?'Agency default':x.is_default?'Default':'Saved preset'}
  <p>${html(productSummary(x.spec))}</p>${x.organization_id===org?`<button class="btn outline" data-remove-preset="${html(x.id)}">Remove preset</button>`:''}</article>`).join('')||'<p>No custom sizes saved yet.</p>'}
  <p role="status"></p></section>`+productEditor(null,'settings');
};
content.addEventListener('click',async e=>{
  const btn=e.target.closest('[data-remove-preset]');
  if(!btn||!confirm('Remove this preset? Existing templates will keep their settings.'))return;
  const org=state.organization.id;
  const {error}=await sb.from('production_presets').delete().eq('id',btn.dataset.removePreset).eq('organization_id',org).select('id').single();
  if(error){btn.closest('.production').querySelector('[role=status]').textContent=error.message;return;}
  if(org===state.organization.id&&btn.isConnected){
    await loadProducts(org);
    if(btn.isConnected)btn.closest('.request-item').remove();
  }
});

function agencyCopyView(t){
  if(!state.isAdmin||state.organization.organization_type!=='partner'||state.delegatedAccess||t.status!=='published')return '';
  const clients=agencyWorkspace.clients.filter(r=>r.status==='active'&&r.access?.can_view&&r.access?.can_manage_templates);
  if(!clients.length)return '';
  return `<form id="copyMaster" class="production"><h3>Share a client draft</h3>
    <p>Copy the original artwork and output settings. Configure fields and fonts in the client workspace before publishing. Personalizations and downloads stay here.</p>
    <div class="spec-controls"><label>Client<select name="target" required><option value="">Choose client</option>${clients.map(r=>specOption(r.client_organization_id,agencyClientOrganization(r)?.name,false)).join('')}</select></label>
    <button class="btn">Copy as draft</button></div><p role="status"></p></form>`;
}
content.addEventListener('submit',async e=>{
  const form=e.target;
  if(form.id!=='copyMaster')return;
  e.preventDefault();
  const target=form.elements.target.value,t=workflow.template;
  const client=agencyWorkspace.clients.find(r=>r.client_organization_id===target&&r.status==='active'&&r.access?.can_manage_templates);
  if(!client||!confirm('Share the master PDF with '+agencyClientOrganization(client).name+' as a private draft?'))return;
  const message=form.querySelector('[role=status]');
  const bucket=sb.storage.from('template-masters'),id=crypto.randomUUID(),path=target+'/'+id+'/master.pdf';
  form.querySelector('button').disabled=true;
  try{
    const source=await bucket.download(t.master_file_path);
    if(source.error)throw source.error;
    const put=await bucket.upload(path,source.data,{contentType:'application/pdf',upsert:false});
    if(put.error)throw put.error;
    const {error}=await sb.from('templates').insert({id,name:t.name,organization_id:target,status:'draft',created_by:state.userId,library_category:t.library_category||'General',production_spec:t.production_spec||null,master_file_path:path});
    if(error){await bucket.remove([path]);throw error;}
    message.textContent='Draft created. Open the client workspace to configure it.';
  }catch(error){message.textContent=error.message;form.querySelector('button').disabled=false;}
});

const agencyReports=views.reports;
views.reports=()=>{
  if(!state.isAdmin)return '';
  if(state.organization.organization_type==='partner')return agencyReports();
  const groups=['draft','testing','published'];
  return `<section class="card"><h2>Team activity</h2><p>${html(state.organization.name)} · ${state.counts.members} members · ${state.organizationAssetCount} generated files</p>
  ${groups.map(status=>`<h3>${status==='testing'?'Awaiting publication':status==='draft'?'Drafts':'Published'} · ${state.templates.filter(t=>t.status===status).length}</h3>
  ${state.templates.filter(t=>t.status===status).map(t=>`<div class="download-row"><span>${html(t.name)}</span><button class="btn outline" data-open-template="${html(t.id)}">Inspect</button></div>`).join('')}`).join('')}</section>`;
};

function portraitPanel(){
  const src=memberPortrait();
  return `<section class="card portrait-panel">
    ${src?`<img src="${html(src)}" width="76" height="76" alt="Your headshot">`:''}
    <div><h2>Headshot</h2><p>Use a PNG or JPG for editable headshot fields. The photo stays on this browser and is sent to Ditto to personalize your designs. Use a private device.</p>
      <input type="file" id="memberPhoto" aria-label="Choose a headshot" accept="image/png,image/jpeg">
      ${src?'<button class="btn outline" data-forget-photo>Remove photo</button>':''}
      <p role="status"></p>
    </div></section>`;
}
content.addEventListener('change',async({target})=>{
  if(target.id!=='memberPhoto'||!target.files.length)return;
  const file=target.files[0], key=photoKey(), msg=target.parentNode.querySelector('[role=status]');
  let bitmap;
  try{
    if(file.size>16000000||!['image/jpeg','image/png'].includes(file.type))throw Error();
    bitmap=await createImageBitmap(file);
    if(!target.isConnected||target.files[0]!==file||key!==photoKey())return;
    const canvas=document.createElement('canvas');
    let scale=Math.min(1,1800/Math.max(bitmap.width,bitmap.height)),data;
    do{
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));
      canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
      data=canvas.toDataURL('image/png');
      scale*=.8;
    }while(data.length>950000);
    localStorage.setItem(key,data);
    galleryCache.clear();
    target.closest('section').outerHTML=portraitPanel();
    content.querySelector('.portrait-panel [role=status]').textContent='Headshot saved in this browser.';
  }catch{msg.textContent='Could not save the photo. Check browser storage and choose a PNG or JPG under 16 MB.';}
  finally{bitmap?.close();}
});
content.addEventListener('click',({target})=>{
  if(!target.matches('[data-forget-photo]'))return;
  localStorage.removeItem(photoKey());
  galleryCache.clear();
  target.closest('section').outerHTML=portraitPanel();
  document.getElementById('memberPhoto').focus();
});
