function boxesOverlap(a,b){
  return a.page_number===b.page_number&&Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x)>.01&&
    Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y)>.01;
}
function isPicture(f){
  return ['image','graphic'].includes(f.style_metadata?.box_kind||f.box_kind);
}
function pictureInput(f,admin){
  const key=html(f.variable_name),value=workflow.values[f.variable_name];
  return `<div><label for="value-${key}">${html(f.label)} *</label>
    <input type="file" accept="image/png,image/jpeg" data-picture="${key}" id="value-${key}" ${!admin&&!f.user_editable?'disabled':''}>
    <small role="status">${value?'Image selected. Choose another to replace it.':'Choose a PNG or JPG.'}</small></div>`;
}
content.addEventListener('change',async e=>{
  const input=e.target,key=input.dataset.picture,file=input.files?.[0];
  if(!key||!file)return;
  const message=input.nextElementSibling;
  let bitmap;
  try{
    input.setAttribute('aria-busy','true');
    message.textContent='Preparing image…';
    if(!['image/png','image/jpeg'].includes(file.type)||file.size>16000000)throw Error();
    bitmap=await createImageBitmap(file);
    const canvas=document.createElement('canvas');
    let scale=Math.min(1,1800/Math.max(bitmap.width,bitmap.height)),value;
    do{
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));
      canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
      value=canvas.toDataURL('image/png');
      scale*=.8;
    }while(value.length>950000);
    if(!input.isConnected||input.files[0]!==file)return;
    workflow.values[key]=value;
    message.textContent='Image ready · '+canvas.width+' × '+canvas.height+' px';
    if(workflow.mode==='builder')markDirty();
  }catch{
    if(input.isConnected&&input.files[0]===file){
      delete workflow.values[key];input.value='';
      message.textContent='Choose a readable JPG or PNG under 16 MB.';
      if(workflow.mode==='builder')markDirty();
    }
  }finally{bitmap?.close();if(input.files[0]===file)input.removeAttribute('aria-busy');}
});
content.addEventListener('click',e=>{
  const key=e.target.closest('[data-box]')?.dataset.box;
  if(!key||workflow.busy||workflow.template.status==='published')return;
  const field=key==='new'?null:workflow.fields[Number(key)];
  const page=field?field.page_number-1:workflow.page;
  if(page===workflow.page)editVariableBox(field,workflow.preview);
  else runWorkflow(async()=>{
    const id=workflow.template.id;
    const result=await templateRequest('master_page',{page});
    if(workflow.template.id===id&&state.currentView==='builder')editVariableBox(field,result.preview);
  });
});
function editVariableBox(field,preview){
  const w=workflow,page=field?field.page_number-1:w.page,p=w.pages[page];
  const dialog=document.createElement('dialog');
  dialog.className='box-editor';
  dialog.setAttribute('aria-labelledby','boxHeading');
  const keys=['x','y','width','height'];
  let rect=field?Object.fromEntries(keys.map(k=>[k,field[k]])):null;
  let drag,seq=0,match={},chosen=!!field;
  dialog.innerHTML=`<div class="workflow-top"><h3 id="boxHeading">${field?'Edit':'Add'} variable box · Page ${page+1}</h3><button class="btn outline" id="cancelBox">Cancel</button></div>
    <p>Drag to draw a box. Drag its corner to resize. When zoomed in, turn Pan on to move the page and off to edit.</p>
    <div class="box-layout"><div><artwork-zoom editable page="${page}"><div class="box-stage"><img draggable="false" src="data:image/png;base64,${preview}" alt="Original artwork on page ${page+1}"><div class="box-selection" tabindex="0" role="group" aria-label="Selected box. Use arrow keys to move." hidden><i></i></div></div></artwork-zoom>${alignmentControls()}
    <details><summary>Enter exact position and size in points</summary><div class="box-measures">${keys.map((k,i)=>`<label>${['Left','Top','Width','Height'][i]}<input type="number" min="0" step="any" data-size="${k}"></label>`).join('')}</div></details></div>
    <div class="box-options"><div role="status" id="boxStatus">${field?'Adjust the box or change its label.':'Draw a box or enter its size to get started.'}</div>
    <button class="guide-link" hidden id="snapBox">Fit to detected area</button>
    <label>What goes here?<select id="boxKind"><option value="text">Text</option><option value="image">Photo</option><option value="graphic">Logo or graphic</option></select></label>
    <div id="foundFace" hidden></div>
    <label>Field name<input id="boxLabel" maxlength="120" placeholder="e.g. Job title"></label>
    <label class="box-check"><input type="checkbox" id="boxWhite"> Cover the area with white</label>
    <div id="overlapInfo" hidden><small id="overlapMessage" role="status"></small>
      <div id="layerOption" hidden><label class="box-check"><input type="checkbox" id="layerConsent"> Use this layer order</label></div>
    </div>
    <small id="boxHelp"></small><div class="workflow-actions"><button class="btn" id="saveBox">${field?'Save changes':'Add box'}</button>${field?'<button class="btn outline" id="removeBox">Remove box</button>':''}</div></div></div>`;
  document.body.append(dialog);
  const el=s=>dialog.querySelector(s),stage=el('.box-stage'),selection=el('.box-selection'),
    status=el('#boxStatus'),kind=el('#boxKind'),label=el('#boxLabel'),white=el('#boxWhite'),snap=el('#snapBox');
  const clamp=(x,max)=>Math.max(0,Math.min(max,x));
  let lastLayers=null;
  function overlaps(){
    const others=rect?w.fields.filter(f=>f!==field&&boxesOverlap(f,{...rect,page_number:page+1})):[];
    const info=el('#overlapInfo'),option=el('#layerOption'),consent=el('#layerConsent');
    info.hidden=!others.length;
    const layers=[],messages=[];
    let blocked=false;
    for(const other of others){
      const roles=new Set([kind.value,other.style_metadata.box_kind||'text']);
      if(roles.size===1&&!roles.has('text')){
        blocked=true;messages.push('Separate this picture from '+other.label+' or choose a logo over a photo.');
      }else if((kind.value!=='image'&&white.checked)||(other.style_metadata.white_back&&other.style_metadata.box_kind!=='image')){
        blocked=true;messages.push('Turn off the white cover or move the box away from '+other.label+'.');
      }else if(roles.size===1){
        messages.push('Shares space with '+other.label+'. Preview checks whether the letters touch.');
      }else{
        const key=other.style_metadata.auto_id||other.variable_name;
        if(!(field&&other.style_metadata.layer_with?.includes(field.style_metadata.auto_id||field.variable_name)))layers.push(key);
        messages.push('Overlaps '+other.label+'. '+(roles.has('text')?'Text prints on top.':'The logo prints over the photo.'));
      }
    }
    const signature=JSON.stringify([kind.value,layers]);
    if(signature!==lastLayers){
      consent.checked=lastLayers===null&&kind.value===field?.style_metadata.box_kind&&layers.every(k=>field.style_metadata.layer_with?.includes(k));
      lastLayers=signature;
    }
    option.hidden=!layers.length||blocked;
    const note=messages.join(' ');
    if(el('#overlapMessage').textContent!==note)el('#overlapMessage').textContent=note;
    return {blocked,layers,confirmed:!layers.length||consent.checked};
  }
  white.onchange=overlaps;
  function help(){
    overlaps();
    white.closest('label').hidden=kind.value==='image';
    el('#boxHelp').textContent=kind.value==='text'?'Selectable text inside the box will be removed. For scanned text on white, check the cover option.':
      'Images keep their proportions. '+(kind.value==='image'?'The box has a white background.':'Use a transparent PNG to keep the background.');
  }
  kind.value=field?.style_metadata.box_kind||'text';
  label.value=field?.label||'';
  white.checked=!!field?.style_metadata.white_back;
  kind.onchange=()=>{chosen=true;help();};
  help();
  const checkMargins=boxGuides(stage,p,w.production);
  function paint(){
    overlaps();checkMargins(rect);
    selection.hidden=!rect;
    if(!rect)return;
    const {x,y,width,height}=rect;
    Object.assign(selection.style,{left:x/p.width*100+'%',top:y/p.height*100+'%',width:width/p.width*100+'%',height:height/p.height*100+'%'});
    for(const k of keys)el('[data-size="'+k+'"]').value=+rect[k].toFixed(3);
  }
  function suggestedLabel(text){
    const cleaned=text.trim().replace(/\s+/g,' ');
    if(/^(?:your |agent |full )?name(?: here)?$/i.test(cleaned))return 'Full name';
    if(/^(?:\+?1[. -]?)?\(?[x0-9]{3}\)?[. -]?[x0-9]{3}[. -]?[x0-9]{4}$/i.test(cleaned))return 'Phone';
    if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned))return 'Email';
    return '';
  }
  function valid(){
    return rect&&rect.width>=2&&rect.height>=2&&rect.x>=0&&rect.y>=0&&rect.x+rect.width<=p.width+.001&&rect.y+rect.height<=p.height+.001;
  }
  let awaitingFace=false;
  async function detect(){
    const ticket=++seq;
    match={};snap.hidden=true;el('#foundFace').hidden=true;
    if(!valid()){status.textContent='Keep the entire box on the page and use at least 2 points per side.';return;}
    const {x,y,width,height}=rect;
    awaitingFace=true;status.textContent='Checking this area…';
    try{
      const result=await templateRequest('visual_scan',{page,box:[x,y,Math.min(p.width,x+width),Math.min(p.height,y+height)]});
      if(ticket!==seq||!dialog.open)return;
      match=result;
      if(!field&&(!label.value||label.value===label.dataset.suggestion)){
        label.value=label.dataset.suggestion=result.kind==='text'?suggestedLabel(result.text||''):'';
      }
      if(result.fit_box&&result.kind==='text'&&!field&&!white.checked&&(!chosen||kind.value==='text')){
        const [x,y,right,bottom]=result.fit_box;
        if(!w.fields.some(f=>f.page_number===page+1&&f.x<right&&f.x+f.width>x&&f.y<bottom&&f.y+f.height>y)){
          rect={x,y,width:right-x,height:bottom-y};paint();
        }
      }
      if(result.kind==='text'){
        const face=fontLabel(result.font_id)||result.font||'Unknown font';
        el('#foundFace').hidden=false;
        el('#foundFace').textContent=fontStatus(result.font_match)+' · '+face+(result.size?' · '+Number(result.size.toFixed(2))+' pt':'')+(result.font_id?'':' · Choose a font after adding this box.');
      }
      if(!chosen){
        kind.value=result.kind==='empty'?'text':result.kind;
        white.checked=!!result.scanned||result.kind==='graphic';
      }
      status.textContent=({text:'Found text · '+(result.text||''),image:'Possible photo or image',graphic:'Possible logo or graphic',empty:'No clear match. Choose what to add.'})[result.kind];
      if(result.fit_box&&result.kind==='text'&&kind.value==='text')status.textContent+=' · Shrinks to fit longer text';
      snap.hidden=!result.box;help();
    }catch{if(ticket===seq)status.textContent='Couldn’t check this area. You can still choose the type and size.';}
    finally{if(ticket===seq)awaitingFace=false;}
  }
  snap.onclick=()=>{
    const [x,y,right,bottom]=match.box;
    rect={x,y,width:right-x,height:bottom-y};paint();snap.hidden=true;
  };
  for(const k of keys)el('[data-size="'+k+'"]').onchange=()=>{
    const next=Object.fromEntries(keys.map(key=>[key,Number(el('[data-size="'+key+'"]').value)]));
    rect=next;selection.hidden=true;if(valid())paint();detect();
  };
  function point(e){
    const b=stage.getBoundingClientRect();
    return {x:clamp((e.clientX-b.left)*p.width/b.width,p.width),y:clamp((e.clientY-b.top)*p.height/b.height,p.height)};
  }
  stage.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return;
    stage.setPointerCapture(e.pointerId);
    drag={start:point(e),clientX:e.clientX,clientY:e.clientY,old:rect,mode:e.target===selection?'move':e.target.tagName==='I'?'resize':'draw'};
  };
  stage.onpointermove=e=>{
    if(!drag||!e.isPrimary)return;
    const {start,old,mode}=drag,{x,y}=point(e);
    if(!drag.moved){
      if(Math.hypot(e.clientX-drag.clientX,e.clientY-drag.clientY)<2)return;
      drag.moved=true;awaitingFace=false;seq++;snap.hidden=true;match={};
    }
    if(mode==='move'){
      rect={...old,x:clamp(old.x+x-start.x,p.width-old.width),y:clamp(old.y+y-start.y,p.height-old.height)};
      alignBox(stage,rect,page,field,mode,start,e.altKey);
    }else{
      const corner=mode==='resize'?old:{...start,width:0,height:0};
      if(mode==='draw')alignBox(stage,corner,page,field,'move',start,e.altKey);
      rect={x:Math.min(corner.x,x),y:Math.min(corner.y,y),width:Math.abs(x-corner.x),height:Math.abs(y-corner.y)};
      alignBox(stage,rect,page,field,mode,corner,e.altKey);
    }
    paint();
  };
  selection.onkeydown=e=>{
    if(drag||!valid()||!nudgeBox(e,rect,page,stage))return;
    snap.hidden=true;paint();
  };
  stage.onpointerup=e=>{
    if(!drag||!e.isPrimary)return;
    stage.onpointermove(e);
    const moved=drag.moved;
    drag=null;clearAlignment(stage);
    if(rect)selection.focus({preventScroll:true});
    if(moved)detect();
  };
  stage.onpointercancel=()=>{clearAlignment(stage);if(drag){rect=drag.old;drag=null;paint();}};
  function finish(){
    dialog.close();w.selected=Math.max(0,w.fields.indexOf(field));markDirty();goGuide(1);
  }
  el('#cancelBox').onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  if(field)el('#removeBox').onclick=()=>{
    w.fields.splice(w.fields.indexOf(field),1);delete w.values[field.variable_name];finish();
  };
  el('#saveBox').onclick=()=>{
    if(awaitingFace&&kind.value==='text'){status.textContent='Checking the font. Wait for the result before adding text.';return;}
    if(!valid()){status.textContent='Draw a box inside the page first.';return;}
    const overlap=overlaps();
    if(overlap.blocked){status.textContent=el('#overlapMessage').textContent;return;}
    if(!overlap.confirmed){status.textContent='Confirm the layer order before saving.';el('#layerConsent').focus();return;}
    if(!field&&w.fields.length>=40){status.textContent='This template already has 40 boxes.';return;}
    let n=1;while([...w.fields,...w.choices.map(c=>c.field)].some(f=>f.variable_name==='BOX_'+n))n++;
    const key=field?.variable_name||'BOX_'+n,type=kind.value;
    const source=w.fonts.find(f=>match.font&&f.name===match.font);
    const font=type==='text'?(match.font_id||source?.id||field?.style_metadata.font_id||(match.kind==='text'?'':'OpenSans-Regular')):'OpenSans-Regular';
    addFontOption(font,match.font);
    const metrics=match.metrics||{};
    const automatic=type==='text'&&match.kind==='text'&&!match.scanned&&match.size>0&&match.size<=200;
    const size=Math.max(3,Math.min(200,automatic?match.size:Math.min(rect.height,match.size||field?.font_size||Math.min(12,rect.height*.72))));
    const f={...rect,page_number:page+1,label:label.value.trim()||kind.selectedOptions[0].text+' '+n,variable_name:key,
      data_source:'custom',field_type:'text',user_editable:true,required:true,alignment:metrics.alignment||'left',overflow_rule:'shrink',max_lines:1,
      font_family:fontLabel(font)||match.font||font,font_size:size,min_font_size:Math.min(6,size),text_color:match.color||field?.text_color||'#1f1f1f',font_weight:String(metrics.weight||400),
      style_metadata:{manual:true,box_kind:type,...(type==='text'?{fill_box:true,source_font:match.font||'',source_key:match.source_key||'',font_match:match.font_match||'review',metrics,suggestions:match.suggestions||[],source_size:match.size,auto_size:!!automatic}:{}),white_back:white.checked,replace_text:type==='text',font_id:font,default_value:''}};
    if(!field||field.style_metadata.box_kind!==type)w.values[key]=type==='text'?(match.text||'').replace(/\s+/g,' '):'';
    if(field&&field.style_metadata.box_kind===type){
      Object.assign(field,rect,{label:f.label});
      field.style_metadata.white_back=white.checked;
    }else if(field)Object.assign(field,f);
    else w.fields.push(f);
    if(type==='text'&&match.fontGuide&&match.fontGuide.source===(field||f).style_metadata.source_font){
      w.fontGuides=[match.fontGuide,...(w.fontGuides||[]).filter(g=>g.source!==match.fontGuide.source)];
    }
    Object.assign((field||f).style_metadata,{smart_overlap:true,layer_with:overlap.layers});
    finish();
  };
  for(const f of w.fields){
    if(f===field||f.page_number!==page+1)continue;
    const guide=document.createElement('span');
    guide.className='box-existing';
    guide.title=f.label;
    Object.assign(guide.style,{left:f.x/p.width*100+'%',top:f.y/p.height*100+'%',width:f.width/p.width*100+'%',height:f.height/p.height*100+'%'});
    stage.prepend(guide);
  }
  dialog.showModal();paint();
  if(field)queueMicrotask(()=>selection.focus({preventScroll:true}));
}

// Distances for dragging are in screen pixels. Nudges always use PDF points.
function alignmentControls(){
  return `<div class="alignment-tools"><label><input type="checkbox" data-align-boxes ${workflow.snapBoxes===false?'':'checked'}> Snap to boxes</label>
    <small>Arrows move a selected box 0.1 pt. Shift + arrow moves 1 pt. Hold Alt to drag freely.</small>
    <span role="status" data-position></span></div>`;
}
document.addEventListener('change',e=>{
  if(e.target.matches('[data-align-boxes]')){
    workflow.snapBoxes=e.target.checked;
    for(const el of document.querySelectorAll('[data-align-boxes]'))el.checked=e.target.checked;
  }
});
function clearAlignment(stage){
  stage?.querySelectorAll('.snap-rule').forEach(el=>el.remove());
}
function alignBox(stage,r,page,field,mode,anchor,free){
  clearAlignment(stage);
  if(free||workflow.snapBoxes===false)return;
  const p=workflow.pages[page],bounds=stage.getBoundingClientRect();
  const peers=workflow.fields.filter(f=>f!==field&&f.page_number===page+1);
  const moving=mode==='move';
  for(const [axis,size] of [['x','width'],['y','height']]){
    const limit=p[size],tolerance=5*limit/bounds[size];
    let best;
    const start=mode==='draw'&&anchor[axis]>r[axis];
    const handles=moving?[0,1,.5]:[start?0:1];
    for(const peer of peers){
      for(const handle of handles){
        for(const factor of handle===.5?[.5]:[handle,1-handle]){
          const target=peer[axis]+peer[size]*factor;
          const delta=target-(r[axis]+r[size]*handle);
          if(Math.abs(delta)>tolerance||best&&Math.abs(delta)>=Math.abs(best.delta))continue;
          const origin=r[axis]+(moving||start?delta:0);
          const length=r[size]+(moving?0:start?-delta:delta);
          if(origin<0||origin+length>limit+.00001||length<(moving?0:stage.id==='templateCanvas'?5:2))continue;
          best={target,delta,origin,length};
        }
      }
    }
    if(!best)continue;
    r[axis]=best.origin;r[size]=best.length;
    const line=document.createElement('span');
    line.className='snap-rule '+axis;
    line.style[axis==='x'?'left':'top']=best.target/limit*100+'%';
    stage.append(line);
  }
}
function nudgeBox(e,r,page,stage){
  const direction={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
  if(!direction||e.ctrlKey||e.metaKey||e.altKey||!r||workflow.busy||workflow.template.status==='published')return false;
  e.preventDefault();e.stopPropagation();
  const step=e.shiftKey?1:.1;
  const p=workflow.pages[page];
  for(const [i,axis,size] of [[0,'x','width'],[1,'y','height']]){
    if(direction[i])r[axis]=Math.max(0,Math.min(p[size]-r[size],r[axis]+direction[i]*step));
  }
  const status=stage.closest('.box-editor,.card')?.querySelector('[data-position]');
  if(status)status.textContent='Left '+r.x.toFixed(2)+' pt · Top '+r.y.toFixed(2)+' pt';
  return true;
}
