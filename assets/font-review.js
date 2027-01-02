function fontLabel(id){
  return workflow.fonts.find(f=>f.id===id)?.name||(/^(google|open):/.test(id)?id.slice(id.indexOf(':')+1).replace(':',' · '):'');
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
    field&&(m.fill_box?'Fill box':(metrics.estimated?'≈ ':'')+Number(field.font_size).toFixed(2)+' pt'),field?.text_color,field?.alignment,
    metrics.tracking!=null&&'Letter spacing ≈ '+metrics.tracking+' pt',
    metrics.leading&&'Line spacing ≈ '+metrics.leading+' pt'].filter(Boolean).join(' · ');
  dlg.innerHTML=`<div class="workflow-top"><h3 id="faceTitle">${html(field?.label||'Company fonts')}</h3><button class="btn outline" id="faceClose">Close</button></div>
   ${field?`<p>${fontStatus(m.font_match)} · ${html(details)}</p>
   <div id="faceSamples" aria-live="polite"></div>
   <div id="faceRanks"></div>
   <label>Font<select id="faceList"></select></label>
   <div class="face-search"><input aria-label="Search the font library" id="faceQuery" type="search" placeholder="Search by font family"><button class="btn outline" id="faceSearch">Search</button></div>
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
  for(const rank of ranks)if(rank.id.startsWith('open:'))addFontOption(rank.id);
  function options(id){
    list.innerHTML='<option value="">Select a font</option>'+w.fonts.map(f=>`<option value="${html(f.id)}">${html(f.name)} · ${html(({organization:'Company',agency:'Agency',pdf:'PDF',google:'Google Fonts',open:'Open library'})[f.source]||'Ditto')}</option>`).join('');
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
      if(data.original&&data.art){
        samples.innerHTML='<div class="face-compare"><div>Original PDF</div><div>Preview</div></div>';
        const before=new Image();
        before.alt='Original lettering';before.src='data:image/png;base64,'+data.original;
        samples.firstChild.firstChild.append(before);
        samples.firstChild.lastChild.append(image);
      }else samples.append(image);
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
    if(company!==state.organization.id||!dlg.open)return;
    w.fonts.push(result);
    const count=applyOriginalFace(result);
    if(count){
      dlg.close();paintWorkflow();workflowMessage(result.name+' applied to '+count+' matching fields.');return;
    }
    message.textContent=result.name+' added.';
    if(field&&dlg.open)options(result.id);
  });
}
// Compare full face names, including weight and optical style. Never infer a family from a shape.
function pdfFaceName(name){
  return String(name||'').replace(/^[A-Z]{6}\+/,'').trim();
}
function strictFaceKey(name){
  return pdfFaceName(name).toLowerCase().replace(/[^a-z0-9]/g,'').replace(/regular$/,'');
}
// Mirror renderer.pdf_fonts.face_key. Keep the family, weight, slope and optical size.
function faceKey(name){
  return strictFaceKey(name)
    .replace(/display(?=(?:(?:semi|extra)?bold|bd)?(?:italic|ital|it)?$)/,'disp')
    .replace(/(bold|bd|disp)(ital|it)$/,'$1italic')
    .replace(/bd(?=(?:disp)?(?:italic)?$)/,'bold')
    .replace(/disp((?:semi|extra)?bold)(italic)?$/,'$1disp$2')
    .replace(/bolditalicdisp$/,'bolddispitalic')
    .replace(/(?:std|standard)(?=(?:(?:semi|extra)?bold)?disp(?:italic)?$)/,'');
}
async function installedOriginal(original){
  const direct=await window.queryLocalFonts({postscriptNames:[original]});
  const exact=direct.filter(f=>f.postscriptName===original);
  if(exact.length===1)return exact[0];
  // Compare names locally. Never send an inventory or read unrelated font data.
  const local=exact.length?exact:await window.queryLocalFonts();
  const strict=local.filter(f=>strictFaceKey(f.postscriptName)===strictFaceKey(original));
  const matches=strict.length?strict:local.filter(f=>faceKey(f.postscriptName)===faceKey(original));
  if(!matches.length)throw Error('No installed match for '+original+'. Choose the complete TTF or OTF file below.');
  if(matches.length!==1)throw Error('Multiple installed fonts match '+original+'. Choose the correct file below.');
  return matches[0];
}
function guideForFace(m){
  return workflow.fontGuides?.find(g=>g.source===m.source_font);
}
function faceGroupFor(field){
  const m=field.style_metadata;
  return workflow.fields.filter(f=>{
    const other=f.style_metadata;
    return !isPicture(f)&&other.source_font===m.source_font&&
      (other.font_id||'')===(m.font_id||'')&&!other.surname_font&&
      !['exact','approved'].includes(other.font_match);
  });
}
function faceGuideMarkup(field,index){
  const m=field.style_metadata,g=guideForFace(m);
  if(!g||m.surname_font)return '';
  const count=faceGroupFor(field).length;
  const scope=count>1?' for '+count+' fields':'';
  if(g.exact)return '<button type="button" class="btn" data-use-guide="'+index+'">Use exact match'+scope+'</button>';
  if(!g.options?.length)return '';
  const first=g.options[0];
  return '<div class="face-compare"><div><strong>Original PDF</strong><img alt="Original lettering" src="data:image/png;base64,'+g.original+'"></div>'+
    '<div><strong>Suggested font</strong><img alt="Alternative lettering" src="data:image/png;base64,'+first.image+'"></div></div>'+
    '<select aria-label="Compare alternatives for '+html(field.label)+'" data-compare-face="'+index+'">'+
    g.options.map((f,n)=>'<option value="'+n+'">'+html(fontLabel(f.id)||f.id)+(n===0?' · closest available':'')+'</option>').join('')+'</select>'+
    '<button type="button" class="btn" data-use-guide="'+index+'" '+(m.font_id===first.id?'disabled':'')+'>'+
    (m.font_id===first.id?'Currently in use':'Use this font'+scope)+'</button>';
}
content.addEventListener('change',event=>{
  const select=event.target.closest('[data-compare-face]');
  if(!select)return;
  const field=workflow.fields[Number(select.dataset.compareFace)];
  const option=guideForFace(field.style_metadata).options[Number(select.value)];
  const card=select.closest('.font-guide');
  card.querySelector('.face-compare div:last-child img').src='data:image/png;base64,'+option.image;
  const button=card.querySelector('[data-use-guide]'),count=faceGroupFor(field).length;
  button.disabled=field.style_metadata.font_id===option.id;
  button.textContent=button.disabled?'Currently in use':'Use this font'+(count>1?' for '+count+' fields':'');
});
content.addEventListener('click',event=>{
  const button=event.target.closest('[data-use-guide]');
  if(!button||workflow.busy||workflow.template.status==='published')return;
  const field=workflow.fields[Number(button.dataset.useGuide)];
  const g=guideForFace(field.style_metadata);
  const select=button.closest('.font-guide').querySelector('select');
  const id=g.exact||g.options[Number(select.value)].id;
  const group=faceGroupFor(field);
  if(!group.length)return;
  addFontOption(id,id);
  for(const f of group){
    f.style_metadata.font_id=id;
    f.style_metadata.font_match=g.exact?'exact':'selected';
    f.font_family=fontLabel(id);
  }
  markDirty();workflow.comparison=null;workflow.proofs=[];
  if(workflow.step===3)workflow.step=2;
  paintWorkflow();
  workflowMessage(fontLabel(id)+' applied. Review the sample before publishing.');
});

function originalFontNotes(){
  const seen=new Set(),notes=[];
  workflow.fields.forEach((field,i)=>{
    const m=field.style_metadata,source=pdfFaceName(m.source_font),key=faceKey(source);
    if(isPicture(field)||!key||['exact','approved'].includes(m.font_match)||m.font_id?.startsWith('pdf:'))return;
    const current=m.font_id&&fontLabel(m.font_id);
    if(current&&faceKey(current)===key)return;
    const pair=m.source_font+'|'+m.font_id+'|'+(m.surname_font||'');
    if(seen.has(pair))return;
    seen.add(pair);
    const guide=faceGuideMarkup(field,i);
    const exact=guide&&guideForFace(m)?.exact;
    const intro=exact?'Original font available · ':current?'Using '+html(current)+' in place of ':'Choose a match for ';
    notes.push('<section class="font-guide"><p>'+intro+'<strong>'+html(source)+'</strong></p>'+guide+
      '<button type="button" class="guide-link" data-font-review="'+i+'">More fonts</button>'+
      (exact?'':' <button type="button" class="guide-link" data-original-face="'+i+'">Use original font</button>')+'</section>');
  });
  return notes.join('');
}
function applyOriginalFace(face,restore=false){
  const key=faceKey(face.name);
  if(!key||workflow.template.status==='published')return 0;
  let count=0;
  for(const f of workflow.fields){
    const m=f.style_metadata;
    if(isPicture(f)||faceKey(m.source_font)!==key||m.font_id===face.id||m.font_match==='exact'&&m.font_id)continue;
    if(m.font_id&&!restore&&['selected','approved'].includes(m.font_match))continue;
    if(m.font_id&&!restore&&m.font_match!=='close'&&m.font_match!=='review')continue;
    m.font_id=face.id;m.font_match='exact';f.font_family=face.name;count++;
  }
  if(count){
    markDirty();
    workflow.comparison=null;workflow.proofs=[];
    if(workflow.step===3)workflow.step=2;
  }
  return count;
}
function originalFaceDialog(field){
  const original=pdfFaceName(field.style_metadata.source_font),key=faceKey(original);
  const company=state.organization.id,template=workflow.template;
  const active=()=>company===state.organization.id&&workflow.template===template&&workflow.fields.includes(field)&&template.status!=='published';
  if(!active()||!key)return;
  function apply(face){
    if(!workflow.fonts.some(f=>f.id===face.id))workflow.fonts.push(face);
    const count=applyOriginalFace(face,true);
    paintWorkflow();
    workflowMessage(face.name+' applied to '+count+' matching field'+(count===1?'':'s')+'. Check the new sample before publishing.');
  }
  const candidates=workflow.fonts.filter(f=>['pdf','organization','agency','built-in'].includes(f.source));
  const strict=candidates.filter(f=>strictFaceKey(f.name)===strictFaceKey(original));
  const matches=strict.length?strict:candidates.filter(f=>faceKey(f.name)===key);
  const pdf=matches.filter(f=>f.source==='pdf');
  const available=pdf.length===1?pdf:matches.filter(f=>['organization','agency','built-in'].includes(f.source));
  if(available.length===1){apply(available[0]);return;}
  const dlg=document.createElement('dialog');
  dlg.className='face-dialog';dlg.setAttribute('aria-label','Use original font');
  dlg.innerHTML='<h3>'+html(original)+'</h3><p>Ditto needs a complete font for new names and numbers. Add it once to this company’s library to use it across matching fields, including substitutions.</p>'+
    '<label class="face-check"><input type="checkbox"> I have permission to upload and embed this font for this company.</label>'+
    (typeof window.queryLocalFonts==='function'?'<button type="button" class="btn" data-installed>Use installed font</button>':'')+
    '<label>Or choose the original TTF or OTF<input type="file" accept=".ttf,.otf"></label>'+
    '<button type="button" class="btn outline" data-file>Use font file</button> <button type="button" class="guide-link" data-cancel>Cancel</button><p role="status"></p>';
  document.body.append(dlg);
  dlg.onclose=()=>dlg.remove();
  dlg.querySelector('[data-cancel]').onclick=()=>dlg.close();
  const message=dlg.querySelector('[role=status]');
  async function load(installed){
    if(!dlg.querySelector('[type=checkbox]').checked){message.textContent='Confirm permission to use the font first.';return;}
    const controls=dlg.querySelectorAll('button,input');
    controls.forEach(el=>el.disabled=true);
    const prevent=e=>e.preventDefault();
    dlg.addEventListener('cancel',prevent);
    try{
      let file=dlg.querySelector('[type=file]').files[0];
      if(installed){
        message.textContent='Looking for '+original+' on this device…';
        const match=await installedOriginal(original);
        if(!active()||!dlg.open)return;
        file=await match.blob();
      }
      if(!file||file.size>5*1024*1024)throw Error('Choose a complete TTF or OTF up to 5 MB.');
      const font=await new Promise((resolve,reject)=>{
        const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(Error('Could not read font.'));
        reader.readAsDataURL(file);
      });
      if(!active()||!dlg.open)return;
      message.textContent='Checking the original font…';
      const face=await templateRequest('font_add',{organization_id:company,font,licensed:true,original});
      if(!active()||!dlg.open)return;
      if(faceKey(face.name)!==key)throw Error('The font style does not match the original.');
      dlg.close();apply(face);
    }catch(e){
      message.textContent=e.name==='NotAllowedError'?'Font access was declined. Choose a font file instead.':e.message;
    }finally{
      dlg.removeEventListener('cancel',prevent);
      controls.forEach(el=>el.disabled=false);
    }
  }
  const local=dlg.querySelector('[data-installed]');
  if(local)local.onclick=()=>load(true);
  dlg.querySelector('[data-file]').onclick=()=>load(false);
  dlg.showModal();
}
content.addEventListener('click',event=>{
  const button=event.target.closest('[data-original-face]');
  if(button&&!workflow.busy)originalFaceDialog(workflow.fields[Number(button.dataset.originalFace)]);
});
