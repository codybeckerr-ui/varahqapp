function fontLabel(id){
  return workflow.fonts.find(f=>f.id===id)?.name||(id?.startsWith('google:')?id.slice(7).replace(':',' · '):'');
}
function addFontOption(id,name){
  if(id&&!workflow.fonts.some(f=>f.id===id))workflow.fonts.push({id,name:fontLabel(id)||name||id,source:id.split(':')[0]});
}
function fontStatus(status){
  return ({exact:'Exact match',approved:'Company approved',close:'Close match',selected:'Selected'})[status]||'Needs review';
}
function matchingFaces(field){
  const m=field.style_metadata;
  if(!m.source_key)return [field];
  return workflow.fields.filter(f=>{
    if(f===field)return true;
    const meta=f.style_metadata;
    return !isPicture(f)&&!meta.font_id&&meta.source_key===m.source_key&&
      f.font_weight===field.font_weight&&meta.source_font===m.source_font&&
      meta.italic===m.italic&&meta.font_style===m.font_style;
  });
}
function fontReviewPanel(){
  const rows=workflow.fields.map((field,index)=>({field,index})).filter(x=>!isPicture(x.field));
  const unresolved=rows.filter(({field})=>!field.style_metadata.font_id).length;
  return `<details class="face-panel" ${unresolved?'open':''}><summary>Fonts · ${unresolved?unresolved+' to review':new Set(rows.map(x=>x.field.style_metadata.font_id)).size+' in use'}</summary>
    ${rows.map(({field,index})=>{
      const m=field.style_metadata;
      return `<button type="button" data-font-review="${index}"><strong>${html(field.label)}</strong>
        <span>${html(fontLabel(m.font_id)||m.source_font||'Choose font')}</span><small>${fontStatus(m.font_match)}</small></button>`;
    }).join('')}
    <button type="button" class="guide-link" data-font-review="-1">Add a company font</button>
  </details>`;
}
content.addEventListener('click',e=>{
  const btn=e.target.closest('[data-font-review]');
  if(btn&&!workflow.busy)openFontReview(Number(btn.dataset.fontReview));
});
function openFontReview(index){
  const w=workflow,field=w.fields[index],m=field?.style_metadata||{};
  if(w.template.status==='published'||w.busy)return;
  const company=state.organization.id;
  const matches=field?matchingFaces(field):[];
  const text=String(w.values[field?.variable_name]||m.source_text||'Sample name').slice(0,60);
  const dlg=document.createElement('dialog');
  dlg.className='face-dialog';dlg.setAttribute('aria-labelledby','faceTitle');
  const metrics=m.metrics||{};
  const details=[m.source_font,metrics.weight&&'Weight '+metrics.weight,metrics.italic&&'Italic',
    field&&(metrics.estimated?'≈ ':'')+Number(field.font_size).toFixed(2)+' pt',field?.text_color,field?.alignment,
    metrics.tracking!=null&&'Letter spacing ≈ '+metrics.tracking+' pt',
    metrics.leading&&'Line spacing ≈ '+metrics.leading+' pt'].filter(Boolean).join(' · ');
  dlg.innerHTML=`<div class="workflow-top"><h3 id="faceTitle">${html(field?.label||'Company fonts')}</h3><button class="btn outline" id="faceClose">Close</button></div>
   ${field?`<p>${fontStatus(m.font_match)} · ${html(details)}</p>
   <div id="faceSamples" aria-live="polite"></div>
   <div id="faceRanks"></div>
   <label>Font<select id="faceList"></select></label>
   <div class="face-search"><input aria-label="Search Google Fonts" id="faceQuery" type="search" placeholder="Google Fonts family"><button class="btn outline" id="faceSearch">Search</button></div>
   <button class="guide-link" id="faceMore" hidden>More results</button>
   <label id="rememberRow" class="face-check"><input type="checkbox" id="faceRemember">Remember for this company on future uploads</label>
   ${m.font_match==='approved'?'<button class="guide-link" id="forgetFace">Forget company match</button>':''}
   ${matches.length>1?`<label class="face-check"><input type="checkbox" id="faceGroup" checked>Use for all ${matches.length} matching fields</label>`:''}
   <button class="btn" id="applyFace">Use this font</button>`:''}
   <details ${field?'':'open'}><summary>Add a licensed font</summary>
    <label>TTF or OTF · up to 5 MB<input type="file" id="faceFile" accept=".ttf,.otf"></label>
    ${state.organization.organization_type==='partner'?'<label class="face-check"><input type="checkbox" id="faceShare">Share with all active client companies</label>':''}
    <label class="face-check"><input type="checkbox" id="faceLicense">I have permission to use, embed and share this font with the selected companies.</label>
    <button class="btn outline" id="uploadFace">Add to library</button>
   </details><p id="faceMessage" role="status"></p>`;
  document.body.append(dlg);
  const el=id=>dlg.querySelector('#'+id),list=el('faceList'),message=el('faceMessage');
  let ticket=0,offset=0,query='',candidate='';
  const ranks=m.suggestions||[];
  function options(id){
    list.innerHTML='<option value="">Select a font</option>'+w.fonts.map(f=>`<option value="${html(f.id)}">${html(f.name)} · ${html(({organization:'Company',agency:'Agency',pdf:'PDF',google:'Google Fonts'})[f.source]||'Ditto')}</option>`).join('');
    list.value=id;show();
  }
  async function show(){
    const id=list.value,version=++ticket;
    candidate='';
    el('applyFace').disabled=true;
    el('rememberRow').hidden=!id||!m.source_key||id.startsWith('pdf:');
    el('faceRemember').checked=false;
    const samples=el('faceSamples');
    samples.textContent=id?'Preparing preview…':'Choose a style to preview.';
    if(!id)return;
    try{
      const data=await templateRequest('font_sample',{font_id:id,text,field});
      if(!dlg.open||version!==ticket)return;
      const image=new Image();
      image.alt=fontLabel(id)+' · '+text;
      image.src='data:image/png;base64,'+(data.art||data.image);
      samples.textContent=data.art?'Preview on artwork':data.warning||'Font sample';
      samples.append(image);
      candidate=id;el('applyFace').disabled=false;
    }catch(error){if(version===ticket)samples.textContent=error.message;}
  }
  async function action(button,fn){
    button.disabled=true;message.textContent='';
    try{await fn();}catch(error){message.textContent=error.message;}
    finally{button.disabled=false;}
  }
  el('faceClose').onclick=()=>dlg.close();
  dlg.onclose=()=>dlg.remove();
  dlg.showModal();
  if(field){
    el('faceRanks').innerHTML=ranks.length?'<small>Closest shapes · similarity scores are estimates</small>'+ranks.map((r,i)=>`<button class="guide-link" data-rank="${i}">${html(fontLabel(r.id)||r.id)} · ${r.similarity}%</button>`).join(''):'';
    el('faceRanks').onclick=e=>{if(e.target.dataset.rank){list.value=ranks[+e.target.dataset.rank].id;show();}};
    list.onchange=show;
    options(m.font_id||ranks[0]?.id||'');
    function search(more){
      return action(el('faceSearch'),async()=>{
        if(!more){query=el('faceQuery').value.trim();offset=0;}
        const data=await templateRequest('font_catalog',{organization_id:company,query,offset,limit:60});
        if(!dlg.open)return;
        offset+=data.fonts.length;
        el('faceMore').hidden=data.fonts.length!==60;
        for(const f of data.fonts)if(!w.fonts.some(x=>x.id===f.id))w.fonts.push(f);
        if(data.fonts.length)options(data.fonts[0].id);
        message.textContent=data.fonts.length?data.fonts.length+' styles available in the font list.':'No more styles found.';
      });
    }
    el('faceSearch').onclick=()=>search(false);
    el('faceMore').onclick=()=>search(true);
    el('faceQuery').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();search(false);}};
    if(el('forgetFace'))el('forgetFace').onclick=()=>action(el('forgetFace'),async()=>{
      await templateRequest('font_choice',{forget:true,source_key:m.source_key});
      el('forgetFace').hidden=true;message.textContent='Future uploads will use automatic detection.';
    });
    el('applyFace').onclick=()=>action(el('applyFace'),async()=>{
      const id=candidate;
      if(!id||id!==list.value)return;
      const remember=el('faceRemember').checked&&!el('rememberRow').hidden;
      if(remember)await templateRequest('font_choice',{source_key:m.source_key,font_id:id});
      if(!dlg.open||!w.fields.includes(field))return;
      if(m.font_id!==id)delete m.surname_font;
      m.font_match=remember?'approved':m.font_id===id&&m.font_match==='exact'?'exact':'selected';
      m.font_id=id;field.font_family=fontLabel(id);
      if(el('faceGroup')?.checked)for(const other of matches){
        if(other===field||!w.fields.includes(other)||other.style_metadata.font_id)continue;
        other.style_metadata.font_id=id;
        other.style_metadata.font_match=remember?'approved':'selected';
        other.font_family=field.font_family;
        delete other.style_metadata.surname_font;
      }
      dlg.close();markDirty();paintWorkflow();
      tryAutomaticSample();
    });
  }
  el('uploadFace').onclick=()=>action(el('uploadFace'),async()=>{
    const file=el('faceFile').files[0],licensed=el('faceLicense').checked;
    if(!file||!licensed||file.size>5*1024*1024)throw Error('Choose a font up to 5 MB and confirm permission.');
    const font=await new Promise((resolve,reject)=>{
      const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(Error('Could not read font.'));
      reader.readAsDataURL(file);
    });
    const result=await templateRequest('font_add',{organization_id:company,font,licensed,shared:!!el('faceShare')?.checked});
    if(company!==state.organization.id)return;
    w.fonts.push(result);message.textContent=result.name+' added.';
    if(field&&dlg.open)options(result.id);
  });
}
