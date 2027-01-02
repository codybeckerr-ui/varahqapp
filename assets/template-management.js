// The server checks the same organization and grant again under a row lock.
const templateManagement=(()=>{
  const allowed=()=>state.isAdmin&&!state.previewAsUser&&(!state.delegatedAccess||
    (state.delegatedAccess.grant?.can_view&&state.delegatedAccess.grant.can_manage_templates));
  const labels={details:'Edit details',archive:'Delete',restore:'Restore',edit:'Edit design'};
  function button(t,action){
    return `<button type="button" class="guide-link tm-${action}" data-tm="${action}" data-tid="${html(t.id)}"
      aria-label="${labels[action]} · ${html(t.name)}">${labels[action]}</button>`;
  }
  function actions(t){
    if(!allowed())return '';
    return `<div class="tm-actions">${button(t,'details')}${t.status==='published'&&!t.download_only?button(t,'edit'):''}${button(t,'archive')}</div>`;
  }
  function deleted(){
    if(!allowed())return '';
    const rows=(state.deletedTemplates||[]).filter(t=>t.organization_id===state.organization.id);
    if(!rows.length)return '';
    return `<details class="card tm-trash"><summary>Deleted templates (${rows.length})</summary>
      ${rows.map(t=>`<div class="tm-row"><strong>${html(t.name)}</strong>${button(t,'restore')}</div>`).join('')}</details>`;
  }
  function fields(t){
    return `<label>Template name<input name="name" required maxlength="120" value="${html(t.name)}"></label>
      <label>Category<input name="category" required maxlength="80" list="tmCategories" value="${html(t.library_category||'General')}"></label>
      ${categoryDatalist('tmCategories')}
      <label>Description<textarea name="description" rows="3" maxlength="500">${html(t.description)}</textarea></label>
      ${t.status==='published'?'<p class="muted">Saving these details keeps the template published.</p>':''}`;
  }
  content.addEventListener('click',event=>{
    const trigger=event.target.closest('[data-tm]');
    if(!trigger||!allowed()||document.querySelector('.tm-dialog'))return;
    const action=trigger.dataset.tm,org=state.organization.id,user=state.userId;
    const rows=action==='restore'?state.deletedTemplates:state.templates;
    const t=rows?.find(x=>x.id===trigger.dataset.tid&&x.organization_id===org);
    if(!t||!Object.hasOwn(labels,action))return;
    const restore=action==='restore',edit=action==='edit',details=action==='details';
    const prompt=details?'Edit template details':restore?'Restore template?':edit?'Return to draft?':'Delete template?';
    const note=restore?'This template will return as a private draft. Review it before publishing.':
      edit?'The team will lose access until you test and publish the edited design again. Existing downloads will remain available.':
      'This removes the template from the library and team gallery. Existing downloads are kept. You can restore it as a private draft from Deleted templates.';
    const dlg=document.createElement('dialog');
    dlg.className='tm-dialog';
    dlg.setAttribute('aria-labelledby','tmTitle');
    dlg.innerHTML=`<form><h2 id="tmTitle">${prompt}</h2>
      ${details?fields(t):`<strong>${html(t.name)}</strong><p>${note}</p>`}
      <p role="alert"></p><div class="workflow-actions"><button type="button" class="btn outline" data-close>Cancel</button>
      <button type="submit" class="btn ${action==='archive'?'tm-danger':''}">${details?'Save details':restore?'Restore draft':edit?'Unpublish and edit':'Delete template'}</button></div></form>`;
    const form=dlg.querySelector('form'),status=dlg.querySelector('[role=alert]');
    let busy=false;
    dlg.oncancel=e=>{if(busy)e.preventDefault()};
    dlg.onclose=()=>dlg.remove();
    dlg.querySelector('[data-close]').onclick=()=>dlg.close();
    const active=()=>state.organization?.id===org&&state.userId===user&&allowed()&&trigger.isConnected;
    form.onsubmit=async e=>{
      e.preventDefault();
      if(busy)return;
      if(!active()){dlg.close();return}
      const payload=Object.fromEntries(new FormData(form));
      if(details&&(!payload.name.trim()||!payload.category.trim())){
        status.textContent='Enter a name and category.';return;
      }
      busy=true;
      for(const el of form.elements)el.disabled=true;
      status.textContent='';
      let saved=false;
      try{
        const {error}=await sb.rpc('manage_template',{p_company:org,p_id:t.id,p_revision:t.revision,
          p_updated:t.updated_at,p_action:action,p_details:payload});
        if(error)throw error;
        saved=true;
        if(!active()){dlg.close();return}
        await loadTemplates();
        dlg.close();
        if(!active())return;
        if(edit){await openTemplate(t.id);return}
        show('templates');
        const message=document.createElement('p');
        message.className='notice';message.setAttribute('role','status');
        message.textContent=details?'Template details updated.':restore?'Template restored as a private draft.':'Template moved to Deleted templates.';
        const list=content.querySelector('.templates,.empty,.tm-trash');
        if(list)list.before(message);else content.prepend(message);
        message.tabIndex=-1;message.focus();
      }catch(error){
        if(!active()){dlg.close();return}
        status.textContent=saved?'Change saved. Refresh Templates to see it.':error.message||'Unable to update the template. Refresh and try again.';
      }finally{
        busy=false;
        for(const el of form.elements)el.disabled=false;
        if(saved)form.querySelector('[type=submit]').disabled=true;
      }
    };
    document.body.append(dlg);dlg.showModal();
    dlg.querySelector(details?'input':'[data-close]').focus();
  });
  return {allowed,actions,deleted};
})();
