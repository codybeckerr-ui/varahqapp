/* Admin setup and member generation share template identity, never design authority. */
const workflow = { template: null, fields: [], fonts: [], pages: [], warnings: [], selected: 0, values: {}, preview: '', report: null, dirty: false, busy: false, mode: 'builder', fontQuery: '' };
const apiBase = location.protocol === 'file:' ? 'https://dittosuite.com' : '';
const workflowPublishableKey = 'sb_publishable_R4UOrzo-lb95ExANWotdPw_2VSADYzc';
const html = escapeHtml;
function northlineDemo(){
  return state.organization?.id==='fecadf19-7430-4acb-b889-7e194a85cd24' &&
    location.hostname.endsWith('.vercel.app') && location.hostname!=='varahqapp.vercel.app';
}
async function templateRequest(action, extra = {}, gateway = false) {
  if(northlineDemo() && gateway && ['test','generate'].includes(action)){
    gateway=false;
    action='demo_'+action;
  }
  const {data:{session}} = await sb.auth.getSession();
  if (!session) throw new Error('Please sign in again.');
  const response = await fetch(gateway ? 'https://wzgfzopxltgfkejpofat.supabase.co/functions/v1/template-workflow' : `${apiBase}/api/template`, {
    method:'POST', headers:{'Content-Type':'application/json',Authorization:`Bearer ${session.access_token}`, ...(gateway ? {apikey: workflowPublishableKey} : {})},
    body:JSON.stringify({action,template_id:workflow.template?.id,...extra})
  });
  let result;
  try { result = await response.json(); } catch { throw new Error('The template service is unavailable. Please try again shortly.'); }
  if (!response.ok || result.error) throw new Error(result.error || 'The template action failed.');
  return result;
}
function workflowMessage(message, error=false) {
  const box = document.getElementById('workflowMessage');
  if(box) { box.className=`form-message ${error?'error':'success'}`; box.textContent=message; box.scrollIntoView({block:'nearest'}); }
}
async function runWorkflow(task) {
  if(workflow.busy) return;
  if(content.querySelector('[data-picture][aria-busy=true]')){workflowMessage('Wait for your image to finish loading.',true);return;}
  workflow.busy=true;
  const guide=content.querySelector('.guided');
  if(guide)guide.inert=true;
  const enabledInputs=[...document.querySelectorAll('#content input:not(:disabled), #content select:not(:disabled), .nav button:not(:disabled)')];
  enabledInputs.forEach(el=>el.disabled=true);
  document.querySelectorAll('[data-workflow]').forEach(b=>b.disabled=true);
  try { await task(); } catch(error) { workflowMessage(error.message,true); }
  finally {if(guide)guide.inert=false;enabledInputs.forEach(el=>{if(el.isConnected)el.disabled=false;});workflow.busy=false;document.querySelectorAll('[data-workflow]').forEach(b=>b.disabled=false);updateWorkflowButtons();}
}
function updateWorkflowButtons() {
  const publish=document.getElementById('publishTemplate');
  if(publish) publish.disabled=workflow.busy || workflow.dirty || workflow.template?.status!=='testing';
}
function tryAutomaticSample(){
  const w=workflow;
  if(!w.autoSample||w.busy||w.mode!=='builder'||w.step!==1||w.advanced||
     w.template.status!=='draft'||!w.fields.length||state.currentView!=='builder'||
     w.fields.some(f=>isPicture(f)||!f.style_metadata.font_id||
       f.required&&!String(w.values[f.variable_name]||'').trim()))return;
  w.autoSample=false;
  goGuide(2);
  content.querySelector('[data-workflow="test"]')?.click();
}
function checkTightText(fields){
  // Opt into the renderer's ink-level validation only for tiny text intersections.
  for(const [i,a] of fields.entries())for(const b of fields.slice(0,i)){
    if(isPicture(a)||isPicture(b)||a.style_metadata.white_back||b.style_metadata.white_back||!boxesOverlap(a,b))continue;
    const dx=Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x);
    const dy=Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y);
    if(Math.min(dx,dy)<=0.25)a.style_metadata.smart_overlap=b.style_metadata.smart_overlap=true;
  }
}
async function openTemplate(id,mode='builder',scanUpload=false,quick=false) {
  if(state.templates.find(t=>t.id===id)?.download_only)return fixedPDF.review(id);
  workflow.autoSample=quick&&scanUpload&&mode==='builder';
  workflow.zoomViews=new Map();
  Object.assign(workflow,{quick,spot:null,comparison:null,sampled:false});
  workflow.mode=mode; workflow.template={id}; workflow.production=null;workflow.testPreview=null; workflow.report=null; workflow.dirty=false;
  title.textContent=mode==='builder'?'Configure Template':'Personalize Template';
  content.innerHTML='<div class="card"><p>Opening your template…</p><div id="workflowMessage" role="status"></div></div>';
  try {
    const data=await templateRequest(mode==='builder'?'inspect':'personalize',scanUpload?{scan_upload:true,quick_setup:quick}:{});
    Object.assign(workflow,data,{fontGuides:data.fontGuides||[],page:0,production:data.template.production_spec||null,selected:0,mode,dirty:false});
    workflow.values=data.values || Object.fromEntries(data.fields.map(f=>[f.variable_name, f.style_metadata?.auto_id ? f.style_metadata.source_text : f.data_source?.startsWith('user.') ? data.profile?.[f.data_source.slice(5)] || f.style_metadata?.default_value || '' : f.style_metadata?.default_value || '']));
    workflow.advanced=false;
    workflow.inferredBleed=false;
    if(scanUpload&&mode==='builder'&&data.template.status==='draft')initialBleed(workflow);
    workflow.step=mode==='builder'&&(data.template.status==='published'||(data.template.status==='testing'&&data.testPreview))?3:1;
    workflow.proofPage=0;
    workflow.proofs=[data.testPreview];
    if(mode==='builder'){
      resetChoices();
      if(!scanUpload&&data.template.status!=='published'&&data.fields.some(f=>f.style_metadata.auto_id?.startsWith('quick-'))){
        try{
          const scan=await templateRequest('detect',{quick_setup:true});
          for(const field of scan.fields){
            const saved=workflow.fields.find(f=>f.style_metadata.auto_id===field.style_metadata.auto_id&&f.variable_name===field.variable_name);
            if(saved&&field.style_metadata.contact_panel)saved.style_metadata.contact_panel=field.style_metadata.contact_panel;
            if(saved&&field.variable_name==='PHONE'&&field.height<saved.height&&Math.abs(saved.height-(saved.style_metadata.source_bbox[3]-saved.style_metadata.source_bbox[1]))<.01){
              saved.height=field.height;
              saved.style_metadata.native_metrics=true;
            }
            if(saved&&field.variable_name==='ADDRESS'&&field.style_metadata.source_text.includes(saved.style_metadata.source_text)&&field.style_metadata.source_text!==saved.style_metadata.source_text){
              if(workflow.values.ADDRESS===saved.style_metadata.source_text)workflow.values.ADDRESS=field.style_metadata.source_text;
              saved.style_metadata.source_text=field.style_metadata.source_text;
            }
            if(!field.style_metadata.auto_id||workflow.fields.some(f=>f.variable_name===field.variable_name||f.style_metadata.auto_id===field.style_metadata.auto_id))continue;
            workflow.choices.push({field,position:workflow.fields.length+workflow.choices.length});
          }
        }catch{workflow.warnings.push('Could not reload fixed details. Reopen this draft to retry.');}
      }
      if(quick&&scanUpload&&data.template.status==='draft')startQuickSetup(workflow);
      if(data.report?.tested_values)Object.assign(workflow.values,data.report.tested_values);
    }
    state.currentView=mode==='builder'?'builder':'personalize';
    paintWorkflow();
    if(scanUpload){window.artworkScan?.start();tryAutomaticSample();}
  } catch(error) {workflowMessage(error.message,true);}
}
function placementGroups(autoOnly=false){
  const groups=new Map();
  workflow.fields.forEach((field,index)=>{
    if(autoOnly && !field.style_metadata?.auto_id)return;
    if(!groups.has(field.variable_name))groups.set(field.variable_name,[]);
    groups.get(field.variable_name).push({field,index});
  });
  return [...groups.values()];
}
function fieldTabs(){
  return placementGroups().map(group=>{
    const active=group.find(item=>item.index===workflow.selected);
    const {field,index}=active||group.find(item=>item.field.page_number===workflow.page+1)||group[0];
    const missing=group.some(item=>!item.field.style_metadata.font_id);
    return `<button class="btn ${active?'':'outline'}" data-select-field="${index}" aria-pressed="${!!active}">${html(field.label)}${missing?' · Needs font':''}</button>`;
  }).join('');
}
function autoReview(){
  const groups=placementGroups(true);
  if(!groups.length)return '';
  return `<section class="card"><h3>Review detected text</h3><p class="muted">Enter each value once. Linked placements share the value and keep their own formatting. Choose “Keep fixed” to leave a placement unchanged.</p>
    ${groups.map(group=>{
      const f=group[0].field;
      const controls=group.map(({field,index},i)=>`<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:8px">
        ${group.length>1?`<button type="button" class="btn outline" data-select-field="${index}">Page ${field.page_number} · Placement ${i+1}</button>`:''}
        <button type="button" class="btn outline" data-keep-fixed="${index}" aria-label="Keep ${html(field.style_metadata.source_text)} fixed on page ${field.page_number}, placement ${i+1}">Keep fixed</button></div>`).join('');
      return `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-top:12px"><div style="flex:1 1 180px;overflow-wrap:anywhere"><strong>${html(f.label)}</strong> · ${group.length>1?group.length+' linked placements':'Page '+f.page_number}<br>${html(f.style_metadata.source_text)}</div><div>${group.length===1?controls:`<details><summary style="cursor:pointer">Manage placements</summary>${controls}</details>`}</div></div>`;
    }).join('')}</section>`;
}
function fontSummary(){
  const faces=new Map();
  for(const f of workflow.fields){
    if(isPicture(f))continue;
    const meta=f.style_metadata||{};
    for(const [id,name] of [[meta.font_id,meta.source_font||f.font_family],[meta.surname_font,meta.surname_font]]){
      if(!name)continue;
      const face=workflow.fonts.find(item=>item.id===id);
      const origin={pdf:'From your PDF',organization:'Company library',agency:'Agency library',google:'Google Fonts',open:'Open library','built-in':'Ditto library'}[face?.source];
      faces.set(id||name,{name:face?.name||name,origin:origin||'Needs a full font'});
    }
  }
  if(!faces.size)return '';
  return `<section class="card"><h3>Fonts in your design</h3><p class="muted">Ditto uses complete fonts from your PDF first. If the file contains only some characters, Ditto looks for the matching full font.</p>
    ${[...faces.values()].map(face=>`<div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:space-between;padding:6px 0"><strong style="overflow-wrap:anywhere">${html(face.name)}</strong><span>${face.origin}</span></div>`).join('')}</section>`;
}
function fontOptions(field) {
  const selected=field.style_metadata.font_id;
  return `<option value="">Choose a full font…</option>${workflow.fonts.map(f=>`<option value="${html(f.id)}" ${selected===f.id?'selected':''}>${html(f.name)}</option>`).join('')}`;
}
function googleFontSearch() {
  return `<div class="font-search"><label for="googleFontQuery">Search the font library</label><div><input id="googleFontQuery" value="${html(workflow.fontQuery)}" maxlength="80" placeholder="Roboto, Lato, Montserrat…"><button type="button" class="btn outline" data-workflow="google-fonts">Search</button></div></div>`;
}
function fieldInput(label,key,type='number',attributes='') {
  const f=workflow.fields[workflow.selected];
  return `<label for="field-${key}">${label}</label><input id="field-${key}" data-rule="${key}" type="${type}" value="${html(f[key])}" ${attributes}>`;
}
function fieldInspector() {
  const f=workflow.fields[workflow.selected];
  if(!f) return '<p>No editable fields selected. Choose Detect Variables to scan again, add a field over a blank area, or export a PDF with selectable text.</p>';
  const locked=workflow.template.status==='published';
  const fill=f.style_metadata.fill_box===true&&f.overflow_rule==='shrink'&&f.max_lines===1;
  if(isPicture(f))return `<fieldset ${locked?'disabled':''}><legend>${html(f.label)}</legend>
    <p>Team members choose a JPG or PNG when they personalize the design.</p>
    <button class="btn outline" data-box="${workflow.selected}">Edit box</button></fieldset>`;
  return `<fieldset ${locked?'disabled':''}><legend>${html(f.label)}</legend>
    ${fieldInput('Label','label','text','maxlength="120"')}
    <label for="field-source">Data source</label><select id="field-source" data-rule="data_source">${[['custom','Custom value'],['user.full_name','Profile · Full name'],['user.title','Profile · Title'],['user.email','Profile · Email'],['user.phone','Profile · Phone'],['user.website','Profile · Website']].map(([v,l])=>`<option value="${v}" ${f.data_source===v?'selected':''}>${l}</option>`).join('')}</select>
    <p class="muted">Original font: ${html(f.style_metadata.source_font || f.font_family)}</p>
    ${f.style_metadata.font_id?`<p class="form-message success">Using ${html(workflow.fonts.find(item=>item.id===f.style_metadata.font_id)?.name||f.font_family)}</p>`:'<p class="notice">No complete match found. Choose an alternative or add a licensed font.</p>'}
    ${f.style_metadata.surname_font?`<p class="muted">Last word · ${html(f.style_metadata.surname_font)}</p>`:''}
    <details ${f.style_metadata.font_id?'':'open'}><summary>${f.style_metadata.font_id?'Change font':'Choose a font'}</summary>
    <label for="field-font">Font</label><select id="field-font" data-meta="font_id">${fontOptions(f)}</select>
    <button type="button" class="guide-link" data-font-review="${workflow.selected}">Compare fonts and remember a match</button>
    ${googleFontSearch()}
    ${workflow.fontsStatus && workflow.fontsStatus!=='connected'?`<p class="form-message error">${html(workflow.fontsStatus)}</p>`:''}</details>
    <label for="field-overflow">Text sizing</label><select id="field-overflow" data-rule="overflow_rule">${[['fill','Fill box'],['shrink','Shrink only if needed'],['reject','Fixed size'],['wrap','Wrap within bounds']].map(([v,l])=>`<option value="${v}" ${(fill?'fill':f.overflow_rule)===v?'selected':''}>${l}</option>`).join('')}</select>
    ${fill?'<small>Uses the largest single line that fits, up to 200 pt. Text will never go below the minimum.</small>':''}
    <div class="rule-grid">${fill?'':fieldInput('Size (pt)','font_size','number','step="0.1" min="3" max="200"')}${fieldInput('Minimum (pt)','min_font_size','number','step="0.1" min="3" max="200"')}</div>
    ${f.style_metadata.box_kind==='text'&&f.style_metadata.replace_text&&!f.style_metadata.white_back?`<label class="check-label"><input type="checkbox" data-meta="auto_fit" ${f.style_metadata.auto_fit!==false?'checked':''}> Fit box to original lettering</label><small>${f.style_metadata.source_size?'Source size '+Number(Number(f.style_metadata.source_size).toFixed(2))+' pt. ':''}This adjusts the box edges independently of text sizing.</small>`:''}
    ${fieldInput('Text color','text_color','color')}
    ${f.style_metadata.source_effect?`<label class="check-label"><input type="checkbox" data-meta="effect_approved" ${f.style_metadata.effect_approved?'checked':''}> Approve replacing the original text effect with this solid color</label>`:''}
    <label for="field-align">Alignment</label><select id="field-align" data-rule="alignment">${['left','center','right'].map(v=>`<option ${f.alignment===v?'selected':''}>${v}</option>`).join('')}</select>

    ${fill?'':fieldInput('Maximum lines','max_lines','number','min="1" max="10" step="1"')}
    <details><summary>Position & bounds (points)</summary><div class="rule-grid">${['x','y','width','height'].map(k=>fieldInput(k.toUpperCase(),k,'number','step="0.1" min="0"')).join('')}</div></details>
    <label class="check-label"><input type="checkbox" data-rule="required" ${f.required?'checked':''}> Required</label>
    <label class="check-label"><input type="checkbox" data-rule="user_editable" ${f.user_editable?'checked':''}> Team members may edit this value</label>
    <label for="field-default">Default value</label><input id="field-default" data-meta="default_value" value="${html(f.style_metadata.default_value || '')}" maxlength="1000">
    ${f.style_metadata.manual?'<button type="button" class="btn outline" data-workflow="remove">Remove field</button>':''}
    </fieldset>`;
}
function testValueInputs(admin=true) {
  const unique=[...new Map(workflow.fields.map(f=>[f.variable_name,f])).values()];
  return unique.map(f=>isPicture(f)?pictureInput(f,admin):`<div><label for="value-${html(f.variable_name)}">${html(f.label)}${f.required?' *':''}</label><input id="value-${html(f.variable_name)}" data-value="${html(f.variable_name)}" value="${html(workflow.values[f.variable_name] || '')}" maxlength="1000" ${!admin&&!f.user_editable?'disabled':''} ${f.required?'required':''}>${!admin&&!f.user_editable?'<small class="muted">Set by your profile or administrator</small>':''}</div>`).join('');
}
function switchMasterPage(page,index){
  const id=workflow.template.id;
  runWorkflow(async()=>{
    const data=await templateRequest('master_page',{page});
    if(workflow.template?.id!==id||state.currentView!=='builder')return;
    workflow.page=page;
    workflow.selected=index??workflow.fields.findIndex(f=>f.page_number===page+1);
    workflow.preview=data.preview;
    paintWorkflow();
    if(workflow.template.status==="draft") window.artworkScan?.start();
  });
}
content.addEventListener('change',e=>{if(e.target.id==='masterPage')switchMasterPage(Number(e.target.value));});
function canvasView() {
  const page=workflow.pages[workflow.page||0];
  const pages=workflow.pages.length>1?`<label>Artwork page<select id="masterPage">${workflow.pages.map((_,i)=>specOption(i,i+1,i===(workflow.page||0))).join('')}</select></label>`:'';
  return `${pages}<artwork-zoom page="${workflow.page||0}" editable><div class="template-canvas" id="templateCanvas"><img src="data:image/png;base64,${workflow.preview}" alt="Uploaded master PDF">
    ${page?workflow.fields.map((f,i)=>f.page_number!==(workflow.page||0)+1?'':`<button class="field-box ${workflow.selected===i?'selected':''}" data-select-field="${i}" aria-label="Select ${html(f.label)}" style="left:${f.x/page.width*100}%;top:${f.y/page.height*100}%;width:${f.width/page.width*100}%;height:${f.height/page.height*100}%"><span>${html(f.label)}</span><i data-resize="${i}" aria-hidden="true"></i></button>`).join(''):''}</div></artwork-zoom>${workflow.template.status==='published'?'':alignmentControls()}`;
}
function guidedFields(){
  const groups=new Map();
  for(const choice of workflow.choices){
    const key=choice.field.variable_name;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(choice);
  }
  const rows=Array.from(groups.values(),group=>{
    const {field,position}=group[0];
    const active=workflow.fields.includes(field), meta=field.style_metadata;
    const value=meta.source_text||workflow.values[field.variable_name]||field.label;
    const missing=active&&group.some(c=>!c.field.style_metadata.font_id);
    return `<div class="quick-row"><label class="choice"><input type="checkbox" data-choice="${position}" ${active?'checked':''}>
      <span><strong>${html(field.label)}</strong><small>${html(value)}${group.length>1?" · "+group.length+" linked spots":""}</small></span>
      <span class="choice-status">${missing?'Needs font':active?(field.user_editable?'Editable':'Set by admin'):'Fixed'}</span></label><button type="button" class="guide-link" data-locate="${position}" aria-label="Show ${html(field.label)} on page ${field.page_number}">Page ${field.page_number}</button></div>`;
  });
  for(const {field,position} of wPanelChoices()){
    const panel=field.style_metadata.contact_panel;
    const enabled=workflow.fields.includes(field);
    const photo=workflow.fields.find(f=>f.style_metadata.panel_owner===field.style_metadata.auto_id);
    rows.push(`<div class="quick-row"><label class="choice"><input type="checkbox" data-portrait="${position}" ${photo?'checked':''} ${enabled?'':'disabled'}><span><strong>Headshot</strong><small>${photo?'Choose a replacement on the sample screen.':'Keep the original photo or check to replace it.'}</small></span></label><button class="guide-link" data-photo-location="${position}">Page ${field.page_number}</button></div>`);
    if(enabled&&panel.caption)rows.push('<p>“Contact … Today!” uses the first name from Full Name. Check the lettering in your preview.</p>');
  }
  return rows.join('');
}

function singleLineText(f){
  const m=f.style_metadata;
  return m.manual&&m.box_kind==='text'&&m.replace_text&&!m.white_back&&f.max_lines===1&&
    Number(m.source_size)>=3&&Number(m.source_size)<=200&&!m.metrics?.estimated;
}
function fitTextControl(){
  if(workflow.template.status==='published'||!workflow.fields.some(singleLineText))return '';
  return '<button type="button" data-fit-lines class="btn outline">Fit text automatically</button><p class="muted">Fill each single-line text box with the largest size that fits. Keeps your chosen fonts and photos.</p>';
}
content.addEventListener('click',event=>{
  if(!event.target.closest('[data-fit-lines]')||workflow.busy||workflow.template.status==='published')return;
  const fitted=workflow.fields.filter(singleLineText);
  for(const f of fitted){
    const m=f.style_metadata;
    f.overflow_rule='shrink';
    Object.assign(m,{fill_box:true,auto_fit:true,smart_overlap:true});
  }
  markDirty();paintWorkflow();
  workflowMessage('Updated '+fitted.length+' text '+(fitted.length===1?'field':'fields')+'. Check your sample before publishing.');
});
function guidedView(){
  const w=workflow,t=w.template,live=t.status==='published',step=live?3:w.step;
  const review=step===3, hasProof=review&&w.testPreview;
  const missing=w.fields.filter(f=>!f.style_metadata.font_id);
  const unique=new Set(w.fields.filter(f=>f.user_editable).map(f=>f.variable_name)).size;
  const spec=w.production;
  const heading=live?'Your team can use this template':[
    'What can your team change?', 'Try a few sample details', 'Does everything look right?'
  ][step-1];
  const help=live?'Choose Personalize to create a copy. The original design stays the same.':[
    'Checked details can be edited. Unchecked details stay in the design. Select a page link to see a detail.',
    'Try a longer name or a different phone number. These examples are only for checking the design.',
    'Check the spelling, spacing and fit on each page. Publishing makes this template available to your team.'
  ][step-1];
  const canPublish=t.status==='testing'&&!w.dirty&&hasProof;
  const next=live?'<button class="btn" data-workflow="personalize">Personalize</button>':
    step===1?(missing.length?'<button class="btn" data-guide="font">Resolve fonts</button>':
      w.fields.length?'<button class="btn" data-guide="2">Try a sample</button>':''):
    step===2?'<button class="btn" data-workflow="test">Save & preview</button>':
    canPublish?'<button class="btn" id="publishTemplate" data-workflow="publish">Publish to team</button>':'';
  const warnings=review?w.report?.preflight:w.warnings;
  const page=review?w.proofPage:w.page;
  const image=hasProof?w.comparison||w.proofs[page]||w.testPreview:w.preview;
  return `<div class="guided">
    <div class="workflow-top"><h2>${html(t.name)}</h2><button class="btn outline" data-guide="exit">Back to templates</button></div>
    ${live?'':`<ol class="guide-steps">${['Check fields','Check sample','Review & publish'].map((s,i)=>`<li ${step===i+1?'aria-current="step"':''}>${i+1}. ${s}</li>`).join('')}</ol>`}
    <div id="workflowMessage" role="status" aria-live="polite"></div>
    <div class="guide-grid">
      <section class="card guide-art">
        <div class="workflow-top"><strong>${hasProof?(w.comparison?(w.compareMode==='long'?'Long name test':'Original design'):'Sample preview'):'Original design'}</strong>
        ${w.pages.length>1?`<select id="guidePage" aria-label="Design page">${w.pages.map((_,i)=>`<option value="${i}" ${page===i?'selected':''}>Page ${i+1} of ${w.pages.length}</option>`).join('')}</select>`:''}</div>
        <div class="guide-paper">${image?`<artwork-zoom page="${page}" ${hasProof?"proof":""}><div><img alt="${hasProof?'Sample':'Original'} design, page ${page+1}" src="data:image/png;base64,${image}">${spotlight()}</div></artwork-zoom>`:''}</div>
        <p>${spec?html(spec.width+' × '+spec.height+(spec.format==='pdf'?' in':' px')+' · '+spec.format.toUpperCase())+' · ':''}${unique} editable ${unique===1?'field':'fields'}</p>
        ${step===1?sizeAdvice(w):''}
        ${step===1&&w.quick?`<p>${w.pages.length} ${w.pages.length===1?'page':'pages'} · ${missing.length?'Check font choices':'Fonts assigned'} · ${w.choices.length} detected areas</p>`:''}
        ${hasProof&&!live?`<div class="compare-tools"><button class="guide-link" data-compare="original">Original</button><button class="guide-link" data-compare="sample">Sample</button>${w.fields.some(f=>f.variable_name==='FULL_NAME'&&f.page_number===page+1)?'<button class="guide-link" data-compare="long">Long name test</button>':''}</div>`:''}
        ${step===1?'<button class="btn" data-box="new">Add editable area</button> ':''}
        <button class="btn outline" data-guide="advanced">${live?'View settings':'Advanced settings'}</button>
      </section>
      <section class="card guide-form">
        <h3 tabindex="-1" id="guideTitle">${heading}</h3><p>${help}</p>
        ${live?'':originalFontNotes()}
        ${step<3?fitTextControl():''}
        ${step===1?chooser():step===2?`<div class="guide-samples">${testValueInputs()}</div>`:''}
        ${review&&!live&&!canPublish?'<div class="notice">Draft saved. Publishing is unavailable in this preview workspace.</div>':''}
        ${step===1&&spec?.format==='pdf'?'<div id="sourceCheck" role="status"></div>':''}
        ${review&&w.report?.quality?printReport(w.report.quality,warnings):warnings?.length?`<details class="notice" ${review&&!live?'open':''}><summary>${warnings.length} design ${warnings.length===1?'note':'notes'}</summary><ul>${[...new Set(warnings.map(simpleNote))].map(x=>'<li>'+html(x)+'</li>').join('')}</ul></details>`:''}
        <div class="workflow-actions">
         ${!live&&step>1?`<button class="btn outline" data-guide="${step-1}">Back</button>`:''}
         ${!live&&step===1&&w.fields.length?'<button class="btn outline" data-workflow="save">Save draft</button>':''}
         ${next}
        </div>
      </section>
    </div>
  </div>`;
  function chooser(){
    const auto=w.choices.filter(x=>x.field.style_metadata.auto_id);
    const configured=placementGroups().filter(g=>!g[0].field.style_metadata.auto_id&&!g[0].field.style_metadata.panel_owner);
    return `${auto.length?guidedFields():''}
      ${configured.map(g=>`<p><strong>${html(g[0].field.label)}</strong> · ${g[0].field.user_editable?'Editable':'Set by admin'} ${g[0].field.style_metadata.box_kind?`<button class="guide-link" data-box="${g[0].index}">Edit box · Page ${g[0].field.page_number}</button>`:''}</p>`).join('')}
      ${!w.fields.length?`<p class="notice">${auto.length?'Choose at least one detail to personalize.':'No editable text found. Download the finished PDF as is, or add an editable area.'}</p>`:''}
      ${t.status==='draft'&&!spec?.review?`<button type="button" class="btn outline" data-fixed-preview="${t.id}">Use original PDF without personalization</button>`:''}
      ${missing.length?`<p class="notice">Choose a font for ${html(missing[0].label)} before continuing.</p>`:''}
      ${fontReviewPanel()}
      <button type="button" class="guide-link" data-guide="advanced">More field settings</button>`;
  }
}
function resetChoices(){
  workflow.choices=workflow.fields.map((field,position)=>({field,position})).filter(x=>x.field.style_metadata?.auto_id);
}
function goGuide(step){
  workflow.comparison=null;
  if(step===2&&workflow.quick&&!workflow.sampled){
    sampleEmployee(workflow);workflow.sampled=true;
  }
  workflow.step=step;workflow.advanced=false;
  paintWorkflow();
  document.getElementById('guideTitle')?.focus({preventScroll:true});
  content.scrollIntoView({block:'start'});
}
content.addEventListener('change',event=>{
  const el=event.target,w=workflow;
  if(w.busy)return;
  if(el.matches('[data-choice]')){
    const choice=w.choices.find(x=>x.position===Number(el.dataset.choice));
    if(!choice)return;
    const f=choice.field;
    const group=w.choices.filter(x=>x.field.variable_name===f.variable_name);
    if(!el.checked&&w.fields.some(x=>group.some(c=>x.style_metadata.panel_owner===c.field.style_metadata.auto_id))){
      el.checked=true;workflowMessage('Uncheck Headshot before keeping this name fixed.',true);return;
    }
    if(el.checked){
      const blocker=w.fields.find(f=>f.style_metadata.box_kind&&group.some(c=>boxesOverlap(f,c.field)&&
        !(f.style_metadata.smart_overlap&&((!isPicture(f)&&!f.style_metadata.white_back)||f.style_metadata.layer_with?.includes(c.field.style_metadata.auto_id)))));
      if(blocker){el.checked=false;workflowMessage('Move or remove '+blocker.label+' before restoring this detail.',true);return;}
      for(const item of group){
        if(!w.fields.includes(item.field))w.fields.splice(Math.min(item.position,w.fields.length),0,item.field);
      }
      w.values[f.variable_name]??=choice.sample??f.style_metadata.source_text??'';
    }else{
      choice.sample=w.values[f.variable_name];
      w.fields=w.fields.filter(x=>!group.some(c=>c.field===x));
      if(!w.fields.some(x=>x.variable_name===f.variable_name))delete w.values[f.variable_name];
    }
    w.selected=Math.max(0,w.fields.indexOf(f));
    markDirty();paintWorkflow();
    document.querySelector('[data-choice="'+choice.position+'"]')?.focus({preventScroll:true});
  }
  if(el.id==='guidePage'){
    const page=Number(el.value);
    if(w.step!==3||!w.testPreview)return switchMasterPage(page);
    runWorkflow(async()=>{
      try{
        if(!w.proofs[page]){
          workflowMessage('Loading page…');
          const args=JSON.parse(previewInputsV2());
          const result=await templateRequest('preview_v2',{...args,page,values:w.report?.tested_values||w.values});
          w.proofs[page]=result.preview;
        }
        w.comparison=null;w.proofPage=page;paintWorkflow();
      }catch(err){el.value=w.proofPage;throw err;}
    });
  }
});
content.addEventListener('click',event=>{
  const action=event.target.closest('[data-guide]')?.dataset.guide;
  if(!action||workflow.busy)return;
  if(action==='exit'){
    if(!workflow.dirty||confirm('Leave without saving your changes?'))show('templates');
  }else if(action==='advanced'||action==='font'){
    workflow.advanced=true;
    if(action==='font'){
      workflow.advanced=false;
      openFontReview(workflow.fields.findIndex(f=>!f.style_metadata.font_id));return;
    }
    paintWorkflow();
    document.getElementById(action==='font'?'field-font':'guideReturn')?.focus();
  }else goGuide(Number(action));
});

function builderView() {
  if(!workflow.template || !workflow.template.name || workflow.mode!=='builder') return `<div class="card"><h3>Start with a design</h3><p>Go to Templates to upload a design or open a draft. Then choose what your team can change.</p><button class="btn" onclick="show('templates')">Open Templates</button></div>`;
  const t=workflow.template, published=t.status==='published';
  if(!workflow.advanced)return guidedView();
  return `<div class="workflow-top"><div><h2>${html(t.name)} <span class="pill">${html(t.status)}</span></h2><p class="muted">Advanced settings</p></div><button class="btn outline" id="guideReturn" data-guide="${published?3:1}">Done editing</button></div>
    <div id="workflowMessage" class="form-message" role="status" aria-live="polite"></div>
    ${published?'':originalFontNotes()+fontSummary()+autoReview()+fitTextControl()}
    ${productEditor(workflow.production,'builder',published)}${agencyCopyView(t)}
    ${published?'<div class="notice">This template is published. Return it to draft to change design rules. Existing downloads remain available.</div>':''}
    ${workflow.warnings?.length?`<details class="notice"><summary>Review ${workflow.warnings.length} setup note${workflow.warnings.length===1?'':'s'}</summary><ul>${workflow.warnings.map(w=>`<li>${html(w)}</li>`).join('')}</ul></details>`:''}
    <div class="editor-grid"><section class="card"><p class="muted">Select a field to move or resize it. Solid guides show trim. Dashed guides show safe margins.</p>${canvasView()}<div class="field-tabs">${fieldTabs()}</div><div class="workflow-actions">${published?'<button class="btn outline" data-workflow="unpublish">Return to Draft</button>':'<button class="btn outline" data-workflow="detect">Detect Variables</button><button class="btn outline" data-workflow="add">Add Text Field</button>'}</div></section><aside class="inspector">${fieldInspector()}</aside></div>
    ${!published && workflow.fontsStatus==='connected'?`<p class="muted">Font library · Ditto checks the family and style. Choose a substitute only after comparing the lettering. Review the proof before publishing.</p>`:''}
    ${published?"":window.artworkScan?.view()||""}
    ${!published?`<details class="card font-upload"><summary>Add a licensed font manually</summary><p class="muted">Upload a TTF or OTF to preserve a font that is not in the approved list.</p><input id="fontFile" type="file" accept=".ttf,.otf"><label class="check-label"><input id="fontLicense" type="checkbox"> I have permission to use and embed this font.</label><button class="btn outline" data-workflow="font">Upload Font</button></details>`:''}
    <section class="card test-panel"><h3>Test personalized content</h3><div class="value-grid">${testValueInputs()}</div><div class="workflow-actions">${published?`<button class="btn" data-workflow="personalize">Personalize & Download</button>`:`<button class="btn outline" data-workflow="save">Save Draft</button><button class="btn" data-workflow="test">Save & Test Template</button><button id="publishTemplate" class="btn" data-workflow="publish" ${t.status!=='testing'||workflow.dirty?'disabled':''}>Publish Template</button>`}</div><div id="testResults">${testResults()}</div></section>
    <section class="card test-panel">
      <h3>V2 compiler preview</h3>
      <p class="muted">Check repeated fields, overlaps and artwork with the sample values above. This won’t save changes or publish the template.</p>
      <button type="button" class="btn outline" id="checkCompilerV2">Check with V2</button>
      <div id="compilerV2Result" role="status"></div>
    </section>`;
}
function testResults() {
  if(!workflow.report) return '<p class="muted">A successful test enables publishing. Any saved field change requires a new test.</p>';
  return `<div class="notice">${workflow.report.preflight?.length?'<strong>Review before publishing</strong><ul>'+workflow.report.preflight.map(w=>'<li>'+html(w)+'</li>').join('')+'</ul>':''}<b>Server test passed.</b> ${workflow.report.elapsed_ms} ms including source and font loading.<p>Stress tests safely reject content outside the approved rules:</p><ul>${workflow.report.stress.map(s=>`<li>${html(s.name)} — ${s.result==='fits'?'fits':html(s.message)}</li>`).join('')}</ul></div>${workflow.testPreview?`<img class="test-preview" alt="Server-rendered personalized test" src="data:image/png;base64,${workflow.testPreview}">`:''}`;
}
function personalizationView() {
  return `<div class="workflow-top"><h2>${html(workflow.template.name)}</h2><button class="btn outline" onclick="show('templates')">Back to Templates</button></div><div id="workflowMessage" role="status" aria-live="polite"></div><div class="editor-grid"><section class="card"><img id="personalizedPreview" class="test-preview" src="data:image/png;base64,${workflow.preview}" alt="Template example"><p class="muted" id="previewCaption">Example only. Choose Preview to see your details before downloading.</p></section><section class="inspector">${testValueInputs(false)}<label for="outputFormat">Download format</label><select id="outputFormat">${workflow.production?specOption(workflow.production.format,workflow.production.format.toUpperCase(),true):'<option value="pdf">PDF</option><option value="png">PNG · 300 DPI</option><option value="jpg">JPG · 300 DPI</option>'}</select>${workflow.production?'<small>'+html(productSummary(workflow.production))+'</small>':''}${workflow.production?.pages>1?'<label>Preview page<select id="proofPage">'+Array.from({length:workflow.production.pages},(_,i)=>specOption(i,i+1,i===0)).join('')+'</select></label>':''}<div class="workflow-actions"><button class="btn outline" data-workflow="preview">Preview</button>${workflow.production?.review?'<button class="btn outline" data-workflow="submit-review">Submit for approval</button>':''}<button class="btn" data-workflow="generate">Prepare download</button></div><div id="downloadResult" role="status"></div></section></div>`;
}
function paintWorkflow() { title.textContent=workflow.mode==='builder'?'Template builder':'Personalize';content.innerHTML=workflow.mode==='builder'?builderView():personalizationView();paintGuides(workflow.production);updateWorkflowButtons();window.artworkScan?.paint();if(document.getElementById('sourceCheck'))sourceCheck(); }
views.builder=builderView;
views.personalize=personalizationView;
templateLibrary=function() {
 if(!state.isAdmin&&state.templates.length)return designGallery(state.templates.filter(t=>t.status==='published'),true);
 if(!state.templates.length) return state.isAdmin?'<div class="empty"><h3>No templates yet</h3><p>Upload a master PDF to begin.</p></div>':'<div class="empty"><h3>No approved templates yet</h3><p>Your administrators are still preparing the library.</p></div>';
 return `<div class="templates">${state.templates.map(t=>`<article class="template"><div class="preview" ${t.status==='published'?'data-art-thumb="'+html(t.id)+'"':''}><span>${html(t.library_category || 'General')}</span><strong>${html(t.name)}</strong></div><div class="body"><div class="template-meta"><strong>${html(t.name)}</strong><span class="pill">${html(t.status)}</span></div><p class="muted">${html(t.description || '')}</p><small class="muted">${t.download_only?'Download only · ':''}${html(t.library_category || 'General')} · ${html((t.production_spec?.format||'pdf').toUpperCase())}</small>${state.isAdmin?`<div class="category-editor"><input data-template-category-input="${t.id}" list="templateCardCategoryOptions" maxlength="80" value="${html(t.library_category || 'General')}" aria-label="Category for ${html(t.name)}"><button type="button" class="btn outline" data-save-template-category="${t.id}">Save category</button></div>`:''}<div class="workflow-actions">${state.isAdmin?`<button class="btn outline" data-open-template="${t.id}">${t.download_only?'Review PDF':t.status==='published'?'View template':'Set up template'}</button>${!t.download_only&&t.status==='draft'&&!t.production_spec?.review?`<button class="btn outline" data-fixed-preview="${t.id}">Use as download only</button>`:''}`:''}${t.status==='published'?`<button class="btn" ${t.download_only?'data-fixed-get':'data-personalize-template'}="${t.id}">${t.download_only?'Download PDF':'Personalize'}</button>${libraryToggleButton('template',t.id)}`:''}</div></div></article>`).join('')}</div>${state.isAdmin?categoryDatalist('templateCardCategoryOptions'):''}`;
};
function markDirty() { const result=document.getElementById('testResults'); if(result)result.textContent='Changes need a new test.'; workflow.dirty=true;workflow.report=null;workflow.testPreview='';updateWorkflowButtons(); }
content.addEventListener('input',event=>{
 const el=event.target;
 if(workflow.mode==='personalize'&&el.matches('[data-value],[data-picture],#proofPage')){
   const caption=document.getElementById('previewCaption');
   if(caption?.dataset.proof)caption.textContent='Choose Preview to see your latest changes.';
 }
 if(el.dataset.value) {
   workflow.values[el.dataset.value]=el.value;
   document.getElementById('downloadResult')?.replaceChildren();
   if(workflow.mode==='builder'&&workflow.report)markDirty();
   return;
 }
 const f=workflow.fields[workflow.selected]; if(!f || workflow.template.status==='published') return;
 const key=el.dataset.rule || el.dataset.meta;if(!key) return;
 const value=el.type==='checkbox'?el.checked:el.type==='number'?Number(el.value):el.value;
 if(key==='overflow_rule'){
   f.style_metadata.fill_box=value==='fill';
   f.overflow_rule=value==='fill'?'shrink':value;
   if(value==='fill')f.max_lines=1;
   markDirty();paintWorkflow();document.getElementById('field-overflow')?.focus();return;
 }
 if(key==='min_font_size'&&f.style_metadata.fill_box&&value<=200&&value>f.font_size)f.font_size=value;
 if(el.dataset.meta) f.style_metadata[key]=value;else f[key]=value;
 if(key==='font_size'&&f.style_metadata.box_kind==='text')f.style_metadata.size_override=true;
 if(['label','data_source','user_editable','required','default_value'].includes(key)){
   for(const peer of workflow.fields){
     if(peer.variable_name!==f.variable_name)continue;
     if(el.dataset.meta)peer.style_metadata[key]=value;else peer[key]=value;
   }
 }
 if(key==='font_id'){f.style_metadata.font_match=value?'selected':'review';f.font_family=workflow.fonts.find(font=>font.id===value)?.name || f.font_family;markDirty();paintWorkflow();document.getElementById('field-font')?.closest('details')?.querySelector('summary')?.focus();return;}
 markDirty();
 if(['x','y','width','height'].includes(key)) {f.style_metadata.smart_overlap=true;const box=content.querySelector(`.field-box[data-select-field="${workflow.selected}"]`),p=workflow.pages[f.page_number-1]; if(box&&p) Object.assign(box.style,{left:f.x/p.width*100+'%',top:f.y/p.height*100+'%',width:f.width/p.width*100+'%',height:f.height/p.height*100+'%'});}
});
content.addEventListener('click',event=>{
 const fixed=event.target.closest('[data-keep-fixed]');
 if(fixed && !workflow.busy){
   const index=Number(fixed.dataset.keepFixed), field=workflow.fields[index];
   if(!field?.style_metadata?.auto_id || workflow.template.status==='published')return;
   workflow.fields.splice(index,1);workflow.choices=workflow.choices.filter(c=>c.field!==field);
   if(!workflow.fields.some(f=>f.variable_name===field.variable_name))delete workflow.values[field.variable_name];
   workflow.selected=0;markDirty();paintWorkflow();return;
 }
 const open=event.target.closest('[data-open-template]');if(open){openTemplate(open.dataset.openTemplate);return;}
 const personalize=event.target.closest('[data-personalize-template]');if(personalize){openTemplate(personalize.dataset.personalizeTemplate,'personalize');return;}
 const selected=event.target.closest('[data-select-field]');if(selected){
   const index=Number(selected.dataset.selectField);
   const page=workflow.fields[index].page_number-1;
   if(page!==(workflow.page||0))switchMasterPage(page,index);
   else{workflow.selected=index;paintWorkflow();focusCanvasField(index);}
   return;
 }
 const action=event.target.closest('[data-workflow]')?.dataset.workflow;if(!action)return;
 runWorkflow(async()=>{
  if(action==='save'||action==='test') {
   if(action==='test'){
     const missing=workflow.fields.find(f=>f.required&&!String(workflow.values[f.variable_name]||'').trim());
     if(missing){
       document.getElementById('value-'+missing.variable_name)?.focus();
       throw Error((isPicture(missing)?'Choose an image for ':'Enter a sample for ')+missing.label+' to preview the design.');
     }
   }
   workflowMessage(action==='test'?'Saving and creating your preview…':'Saving your draft…');
   checkTightText(workflow.fields);
   const saved=await templateRequest('save',{revision:workflow.template.revision,fields:workflow.fields,production:workflow.production});
   for(const change of saved.adjusted||[])Object.assign(workflow.fields[change.index],change.field);
   delete saved.adjusted;
   Object.assign(workflow.template,saved); workflow.inferredBleed=false; workflow.dirty=false;workflow.report=null;
   if(action==='test') {
    if(!northlineDemo() && (workflow.production||workflow.fields.some(f=>f.style_metadata?.auto_id||(f.style_metadata?.smart_overlap&&workflow.fields.some(g=>g!==f&&boxesOverlap(f,g))))) && location.hostname.endsWith('.vercel.app') && location.hostname!=='varahqapp.vercel.app'){
      const test=await templateRequest('compile',{revision:saved.revision,values:workflow.values,preview_only:true});
      workflow.comparison=null;workflow.report=test.report;workflow.testPreview=test.preview;workflow.proofs=[test.preview];workflow.proofPage=0;workflow.step=3;
      await loadTemplates();if(action==="test"&&!workflow.advanced)goGuide(3);else paintWorkflow();
      workflowMessage('Draft saved. Your sample is ready to review.');
      return;
    }
    const tested=await templateRequest('test',{revision:saved.revision,values:workflow.values},true);
    workflow.template.status='testing';workflow.comparison=null;workflow.report=tested.report;workflow.testPreview=tested.preview;workflow.proofs=[tested.preview];workflow.proofPage=0;workflow.step=3;
   }
   await loadTemplates();if(action==='test'&&!workflow.advanced)goGuide(3);else paintWorkflow();workflowMessage(action==='test'?'Draft saved. Your sample is ready to review.':'Draft saved.');
  } else if(action==='publish'||action==='unpublish') {
   if(action==='publish'&&workflow.report?.preflight?.length&&!confirm('Have you reviewed the design notes and checked the sample? Choose OK to publish.'))return;
   if(action==='publish'&&workflow.dirty)throw new Error('Save and test your changes before publishing.');
   await templateRequest(action,{revision:workflow.template.revision},true);await loadTemplates();
   if(action==='publish'){await openTemplate(workflow.template.id,'personalize');workflowMessage('Template published. Your team can now personalize and download it.');}
   else await openTemplate(workflow.template.id);
  } else if(action==='detect') {
   if(workflow.fields.length && workflow.dirty)throw new Error('Save your field changes before detecting again.');
   const result=await templateRequest('detect');
   for(const box of workflow.fields.filter(f=>f.style_metadata.box_kind)){
     // A second scan must preserve the existing editable box and its chosen font.
     result.fields=result.fields.filter(f=>!(f.style_metadata.contact_placeholder &&
       f.variable_name===box.variable_name && f.page_number===box.page_number));
     result.fields=result.fields.filter(f=>!f.style_metadata.auto_id||!boxesOverlap(box,f)||
       (box.style_metadata.smart_overlap&&workflow.fields.some(old=>old.style_metadata.auto_id===f.style_metadata.auto_id)));
     result.fields.push(box);
   }
   Object.assign(workflow,{fields:result.fields,fontGuides:[...(result.fontGuides||[]),...(workflow.fontGuides||[])],fonts:result.fonts,fontsStatus:result.fontsStatus,warnings:result.warnings,selected:0,values:Object.fromEntries(result.fields.map(f=>[f.variable_name,f.style_metadata.auto_id?f.style_metadata.source_text:workflow.values[f.variable_name]||'']))});resetChoices();markDirty();paintWorkflow();
  } else if(action==='add') {
   const p=workflow.pages[workflow.page||0];let n=1;while(workflow.fields.some(f=>f.variable_name===`CUSTOM_${n}`))n++;
   workflow.fields.push({variable_name:`CUSTOM_${n}`,label:`Custom ${n}`,field_type:'text',data_source:'custom',page_number:(workflow.page||0)+1,x:10,y:10,width:Math.min(100,p.width-20),height:20,font_family:'OpenSans-Regular',font_weight:'Regular',font_size:10,min_font_size:8,text_color:'#1f1f1f',alignment:'left',overflow_rule:'shrink',max_lines:1,required:false,user_editable:true,style_metadata:{manual:true,fill_box:true,font_id:'OpenSans-Regular',default_value:''}});
   workflow.selected=workflow.fields.length-1;markDirty();paintWorkflow();
  } else if(action==='remove') {const [removed]=workflow.fields.splice(workflow.selected,1);if(!workflow.fields.some(f=>f.variable_name===removed.variable_name))delete workflow.values[removed.variable_name];workflow.selected=0;markDirty();paintWorkflow();}
  else if(action==='font') {
   const file=document.getElementById('fontFile').files[0];if(!file)throw new Error('Choose a TTF or OTF file.');
   if(!document.getElementById('fontLicense').checked)throw new Error('Confirm you have permission to use and embed this font.');
   if(file.size>5*1024*1024)throw new Error('Font files must be at most 5 MB.');
   const buffer=new Uint8Array(await file.arrayBuffer());let binary='';for(const byte of buffer)binary+=String.fromCharCode(byte);
   const result=await templateRequest('font_upload',{organization_id:state.organization.id,font:btoa(binary),licensed:true},true);
   workflow.fonts.push(result);
   const count=applyOriginalFace(result);
   paintWorkflow();workflowMessage(count?`${result.name} applied to ${count} matching fields.`:`${result.name} added to the library.`);
  } else if(action==='google-fonts') {
   const query=document.getElementById('googleFontQuery')?.value.trim() || '';
   const result=await templateRequest('font_catalog',{organization_id:state.organization.id,query,limit:80});
   workflow.fontQuery=query;
   const known=new Set(workflow.fonts.map(f=>f.id));for(const font of result.fonts)if(!known.has(font.id))workflow.fonts.push(font);
   paintWorkflow();workflowMessage(`${result.fonts.length} font style${result.fonts.length===1?'':'s'} added to the font list.`);
  } else if(action==='personalize') {await openTemplate(workflow.template.id,'personalize');}
  else if(action==='preview'||action==='generate'||action==='submit-review') {
   const values=Object.fromEntries(workflow.fields.filter(f=>f.user_editable).map(f=>[f.variable_name,workflow.values[f.variable_name]||'']));
   workflowMessage(action==='preview'?'Rendering preview…':'Generating your file…');
   if(action==='preview') {
    const result=await templateRequest('proof',{values,page:Number(document.getElementById('proofPage')?.value||0)});
    const image=document.getElementById('personalizedPreview');
    image.src=`data:image/png;base64,${result.file}`;
    image.alt='Personalized preview';
    const caption=document.getElementById('previewCaption');
    caption.dataset.proof='true';
    caption.textContent='Your preview. Check each side before downloading.';
    workflowMessage(`Preview updated.`);
   } else {
    if(action==='submit-review'){
      await templateRequest('request_review',{values});
      workflowMessage('Sent for approval. Check Requests for the decision.');return;
    }
    const result=await templateRequest('generate',{values,format:document.getElementById('outputFormat').value},true);
    const link=document.createElement('a');link.className='btn';link.href=result.url;link.target='_blank';link.rel='noopener';link.textContent=`Download ${result.format.toUpperCase()}`;
    const target=document.getElementById('downloadResult');
    target.innerHTML=printReport(result.quality);
    target.append(link);
    if(workflow.production?.format==='pdf')offerPrintRequest(result.id);workflowMessage(result.quality?.notes?.length?'Review the print notes before sending this PDF to your printer.':'File ready. Download it below or find it later in Downloads.');state.counts.assets++;
   }
  }
 });
});
function focusCanvasField(index){
 queueMicrotask(()=>content.querySelector('.field-box[data-select-field="'+index+'"]')?.focus({preventScroll:true}));
}
content.addEventListener('keydown',e=>{
 const box=e.target.closest('.field-box');
 if(!box||drag)return;
 const index=Number(box.dataset.selectField),f=workflow.fields[index];
 if(!f||!nudgeBox(e,f,f.page_number-1,box.parentElement))return;
 const p=workflow.pages[f.page_number-1];
 f.style_metadata.smart_overlap=true;
 markDirty();
 if(workflow.selected!==index){
   workflow.selected=index;paintWorkflow();focusCanvasField(index);return;
 }
 Object.assign(box.style,{left:f.x/p.width*100+'%',top:f.y/p.height*100+'%'});
 for(const axis of ['x','y']){
   const input=document.getElementById('field-'+axis);if(input)input.value=+f[axis].toFixed(6);
 }
 clearCompilerPreview();
});
let drag=null;
content.addEventListener('pointerdown',event=>{
 const box=event.target.closest('.field-box');if(!box||workflow.template.status==='published')return;
 const index=Number(box.dataset.selectField),f=workflow.fields[index];
 drag={index,startX:event.clientX,startY:event.clientY,original:{...f},resize:!!event.target.dataset.resize||event.target.hasAttribute('data-resize'),bounds:document.getElementById('templateCanvas').getBoundingClientRect(),moved:false};
 box.setPointerCapture(event.pointerId);
});
content.addEventListener('pointermove',event=>{
 if(!drag)return;const f=workflow.fields[drag.index],p=workflow.pages[f.page_number-1],dx=(event.clientX-drag.startX)*p.width/drag.bounds.width,dy=(event.clientY-drag.startY)*p.height/drag.bounds.height;
 if(!drag.moved&&Math.hypot(event.clientX-drag.startX,event.clientY-drag.startY)<2)return;drag.moved=true;
 if(drag.resize){f.width=Math.max(5,Math.min(p.width-f.x,drag.original.width+dx));f.height=Math.max(5,Math.min(p.height-f.y,drag.original.height+dy));}
 else {f.x=Math.max(0,Math.min(p.width-f.width,drag.original.x+dx));f.y=Math.max(0,Math.min(p.height-f.height,drag.original.y+dy));}
 alignBox(document.getElementById('templateCanvas'),f,f.page_number-1,f,drag.resize?'resize':'move',null,event.altKey);
 const box=event.target.closest('.field-box');if(box)Object.assign(box.style,{left:f.x/p.width*100+'%',top:f.y/p.height*100+'%',width:f.width/p.width*100+'%',height:f.height/p.height*100+'%'});
});
content.addEventListener('pointercancel',()=>{
 if(!drag)return;
 clearAlignment(document.getElementById('templateCanvas'));
 const {index,original}=drag;drag=null;
 Object.assign(workflow.fields[index],original);
 const box=content.querySelector('.field-box[data-select-field="'+index+'"]'),p=workflow.pages[original.page_number-1];
 if(box&&p)Object.assign(box.style,{left:original.x/p.width*100+'%',top:original.y/p.height*100+'%',width:original.width/p.width*100+'%',height:original.height/p.height*100+'%'});
});
content.addEventListener('pointerup',()=>{if(drag?.moved){workflow.selected=drag.index;workflow.fields[drag.index].style_metadata.smart_overlap=true;markDirty();paintWorkflow();focusCanvasField(drag.index);}drag=null;});
views.downloads=()=>'<div class="card"><h3>Your downloads</h3><div id="downloadList">Loading saved files…</div></div>';
const originalShow=show;
show=function(view){originalShow(view);if(view==='downloads')loadDownloads();if(view==='builder'){updateWorkflowButtons();paintGuides(workflow.production);}};
async function loadDownloads(){
 const target=document.getElementById('downloadList');
 let query=sb.from('generated_assets').select('id,file_path,output_format,created_at,templates(name)').eq('organization_id',state.organization.id).order('created_at',{ascending:false}).limit(50);
 if(!state.isAdmin)query=query.eq('user_id',state.userId);
 const {data,error}=await query;
 if(!target?.isConnected)return;if(error){target.textContent=error.message;return;}
 target.innerHTML=data.length?data.map(a=>`<div class="download-row"><span>${html(a.templates?.name||'Template')} · ${html(a.output_format.toUpperCase())} · ${new Date(a.created_at).toLocaleString()}</span><span class="row-actions"><button class="btn outline" data-download-id="${a.id}">Download</button>${libraryToggleButton('generated_asset',a.id)}</span></div>`).join(''):'No generated files yet. Open a published template to create one.';
 target.onclick=async event=>{const id=event.target.dataset.downloadId;if(!id)return;const asset=data.find(a=>a.id===id);const {data:link,error}=await sb.storage.from('generated-assets').createSignedUrl(asset.file_path,300,{download:true});if(error){event.target.textContent=error.message;return;}const a=document.createElement('a');a.href=link.signedUrl;a.target='_blank';a.rel='noopener';a.click();};
}


// A separate read-only check; the normal test and publishing controls stay independent.
function previewInputsV2(){
  return JSON.stringify({template_id:workflow.template.id,revision:workflow.template.revision,
    production:workflow.production,fields:workflow.fields,values:workflow.values,page:workflow.page||0});
}
function clearCompilerPreview(){
  document.getElementById('compilerV2Result')?.replaceChildren();
}
content.addEventListener('input',clearCompilerPreview);
content.addEventListener('change',clearCompilerPreview);
content.addEventListener('click',async event=>{
  if(event.target.closest('[data-workflow],[data-spec-action]'))clearCompilerPreview();
  const button=event.target.closest('#checkCompilerV2');
  if(!button||workflow.busy||button.disabled)return;
  const panel=document.getElementById('compilerV2Result');
  const snapshot=previewInputsV2();
  button.disabled=true;
  panel.textContent='Checking artwork and field positions…';
  try{
    const result=await templateRequest('preview_v2',JSON.parse(snapshot));
    if(!panel.isConnected)return;
    if(snapshot!==previewInputsV2()){panel.replaceChildren();return;}
    const summary=document.createElement('p');
    summary.textContent='V2 check passed · '+result.fields+' unique field(s) · '+result.occurrences+
      ' placements · Preview page '+result.page+' of '+result.pages;
    panel.replaceChildren(summary);
    for(const warning of result.warnings){
      const note=document.createElement('p');
      note.className='notice';
      note.textContent='Review · '+warning;
      panel.append(note);
    }
    const image=new Image();
    image.className='test-preview';
    image.alt='V2 sample proof, page '+result.page;
    image.src='data:image/png;base64,'+result.preview;
    panel.append(image);
  }catch(error){
    if(panel.isConnected&&snapshot===previewInputsV2())panel.textContent='V2 check stopped · '+error.message;
  }finally{button.disabled=false;}
});

// File-first setup is opt-in for new uploads. Saved templates keep their choices.
content.addEventListener('change',e=>{
  if(e.target.id!=='templateFile')return;
  const file=e.target.files[0],name=e.target.form.templateName;
  document.getElementById('pickedPDF').textContent=file?.name||'';
  if(!name.value.trim()||name.value===name.dataset.suggested){
    name.value=name.dataset.suggested=(file?.name||'').replace(/\.pdf$/i,'').replace(/[_-]+/g,' ').trim().slice(0,120);
  }
});
for(const type of ['dragover','drop'])content.addEventListener(type,e=>{
  if(!e.target.closest('.file-drop'))return;
  e.preventDefault();
  if(type!=='drop')return;
  if(e.dataTransfer.files.length!==1){
    document.getElementById('pickedPDF').textContent='Choose one PDF at a time.';return;
  }
  const input=document.getElementById('templateFile');
  input.files=e.dataTransfer.files;
  input.dispatchEvent(new Event('change',{bubbles:true}));
});
function startQuickSetup(w){
  const fixed=new Set(w.choices.filter(({field:f})=>
    /^(ADDRESS|LOCALITY|SUITE|WEBSITE|COMPANY)(_|$)/.test(f.variable_name)||f.label==='Office phone'
  ).map(c=>c.field.variable_name));
  if(!w.fields.some(f=>!fixed.has(f.variable_name)))return;
  w.fields=w.fields.filter(f=>!fixed.has(f.variable_name));
  for(const key of fixed)delete w.values[key];
  w.dirty=true;
}
function sampleEmployee(w){
  const sample={FULL_NAME:'Dana Li',TITLE:'Manager',EMAIL:'dana@example.com',PHONE:'612.555.0143'};
  for(const {field:f} of w.choices){
    const k=f.variable_name;
    if(!w.fields.includes(f)||w.values[k]!==f.style_metadata.source_text)continue;
    if(f.label==='Mobile phone')w.values[k]='612.555.0142';
    else if(Object.hasOwn(sample,k)&&f.label!=='Office phone')w.values[k]=sample[k];
  }
}
function simpleNote(note){
  const page=String(note).match(/^Page \d+/)?.[0]||'Artwork';
  if(/image at 0 PPI/i.test(note))return page+' · Image quality could not be measured. Zoom in to check for blur before printing.';
  if(/image at \d+ PPI/i.test(note))return page+' · An image may print blurry. Check it at full size or upload a sharper original.';
  if(/mirrored bleed/.test(note))return page+' · Print edges extended. Check that nothing looks repeated near the edge.';
  if(/over an image or background/.test(note))return note.replace('over an image or background.', 'for patches behind the text.');
  return note;
}
function spotlight(){
  const w=workflow,f=w.spot,p=w.pages[w.page];
  if(!f||w.step!==1||f.page_number!==w.page+1||!p)return '';
  return `<span class="quick-spot" aria-hidden="true" style="left:${100*f.x/p.width}%;top:${100*f.y/p.height}%;width:${100*f.width/p.width}%;height:${100*f.height/p.height}%"></span>`;
}
content.addEventListener('click',e=>{
  const locate=e.target.closest('[data-locate]'),compare=e.target.closest('[data-compare]');
  const w=workflow;
  if(w.busy)return;
  if(locate){
    const f=w.choices.find(c=>c.position===Number(locate.dataset.locate))?.field;
    if(!f)return;
    w.spot=f;
    w.zoomViews.delete('master'+(f.page_number-1));
    if(f.page_number!==w.page+1)switchMasterPage(f.page_number-1);
    else paintWorkflow();
    document.querySelector('.guide-art')?.scrollIntoView({block:'nearest'});
  }
  if(compare)runWorkflow(async()=>{
    const mode=compare.dataset.compare,page=w.proofPage;
    let image;
    if(mode==='original')image=(await templateRequest('master_page',{page})).preview;
    if(mode==='long'){
      w.comparison=null;w.compareMode='sample';
      const values={...(w.report?.tested_values||w.values),FULL_NAME:'Alexandra Montgomery'};
      image=(await templateRequest('preview_v2',{...JSON.parse(previewInputsV2()),values,page})).preview;
    }
    w.comparison=image;w.compareMode=mode;paintWorkflow();
  });
});

function printReport(q,extra=[]){
  if(!q?.stage)return '';
  const notes=[...new Set([...q.notes,...extra].filter(x=>!x.includes('appears to reach all four')).map(simpleNote))];
  const source=q.stage==='source';
  const status=q.error?'Action required':notes.length?'Review recommended':source?'Source checked':'Print checks passed';
  const detail=source?'Final artwork is checked after personalization.':
    `<li>${q.embedded} of ${q.fonts} font resources embedded</li>
     <li>${q.lowest==null?'No raster images to check':q.lowest+' PPI minimum · '+q.dpi+' PPI target'}</li>
     <li>Text margins and artwork compared with the preview</li>`;
  return `<details class="print-report" data-status="${q.error?'error':notes.length?'review':'pass'}" ${notes.length||q.error?'open':''}>
    <summary>${source?'Source PDF':'Print quality'} · ${status}</summary>
    ${q.error?`<p>${html(q.error)}</p>`:`<ul><li>${q.width} × ${q.height} in · ${q.pages} ${q.pages===1?'page':'pages'} · ${q.bleed} in bleed per side</li>${source?'':detail}</ul>${source?detail:''}`}
    ${notes.length?'<ul>'+notes.map(x=>'<li>'+html(x)+'</li>').join('')+'</ul>':''}
  </details>`;
}
async function sourceCheck(){
  const w=workflow,holder=document.getElementById('sourceCheck');
  if(!holder||w.production?.format!=='pdf')return;
  const spec={...w.production},id=w.template.id;
  holder.textContent='Checking print settings…';
  try{
    const request={production:spec,fields:w.fields};
    const key=JSON.stringify([id,w.template.revision,request]);
    if(w.lastSource?.key!==key)w.lastSource={key,result:templateRequest('preflight',request)};
    const data=await w.lastSource.result;
    if(holder.isConnected&&w.template.id===id)holder.innerHTML=printReport({...spec,stage:'source',notes:data.warnings});
  }catch(e){
    w.lastSource=null;
    if(holder.isConnected)holder.innerHTML=printReport({stage:'source',error:e.message,notes:[]});
  }
}

function wPanelChoices(){
  return workflow.choices.filter(c=>c.field.style_metadata.contact_panel?.frame);
}
content.addEventListener('click',e=>{
  if(!e.target.matches('[data-photo-location]')||workflow.busy)return;
  const f=wPanelChoices().find(c=>c.position===Number(e.target.dataset.photoLocation))?.field;
  if(!f)return;
  const [x,y,r,b]=f.style_metadata.contact_panel.frame;
  workflow.spot={x,y,width:r-x,height:b-y,page_number:f.page_number};
  workflow.zoomViews.delete('master'+(f.page_number-1));
  if(f.page_number!==workflow.page+1)switchMasterPage(f.page_number-1);else paintWorkflow();
});
content.addEventListener('change',e=>{
  if(!e.target.matches('[data-portrait]')||workflow.busy)return;
  const f=wPanelChoices().find(c=>c.position===Number(e.target.dataset.portrait))?.field;
  if(!f||!workflow.fields.includes(f))return;
  const owner=f.style_metadata.auto_id;
  if(e.target.checked){
    const [x,y,r,b]=f.style_metadata.contact_panel.frame;
    const box={x,y,width:r-x,height:b-y,page_number:f.page_number};
    if(workflow.fields.some(g=>g!==f&&boxesOverlap(g,box))||workflow.fields.length>=40){
      e.target.checked=false;workflowMessage('Check overlapping fields or the 40-area limit before adding this headshot.',true);return;
    }
    let key='HEADSHOT',n=1;
    while(workflow.fields.some(g=>g.variable_name===key))key='HEADSHOT_'+(++n);
    workflow.fields.push({...f,...box,label:'Headshot',variable_name:key,data_source:'custom',required:true,user_editable:true,
      style_metadata:{manual:true,box_kind:'image',panel_owner:owner,font_id:'OpenSans-Regular',default_value:''}});
    workflow.values[key]='';
  }else{
    workflow.fields=workflow.fields.filter(g=>{
      if(g.style_metadata.panel_owner!==owner)return true;
      delete workflow.values[g.variable_name];return false;
    });
  }
  markDirty();paintWorkflow();
});
