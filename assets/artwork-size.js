/* Page geometry comes from the inspected master. Suggestions never update saved presets. */
function sizeMatch(p,s){
  if(s.format!=='pdf')return Math.abs(p.width/p.height*s.height-s.width)<=.5;
  const b=72*s.bleed;
  return Math.abs(p.width-72*s.width-2*b)<=.25&&Math.abs(p.height-72*s.height-2*b)<=.25&&
    (!p.trim||p.trim.every((x,i)=>Math.abs(x-[b,b,p.width-b,p.height-b][i])<=.3));
}
function sizeSuggestion(w){
  const pages=w.pages,kind=w.production?.kind;
  if(!pages.length||pages.length>10)return null;
  const digital=['social','digital'].includes(kind);
  if(digital&&pages.length!==1)return null;
  let trimOnly;
  for(const k of digital?[kind]:kind==='large'?['large','print']:['print','large']){
    for(const {spec} of productChoices(k)){
      for(const s of [spec,...(digital?[]:[{...spec,width:spec.height,height:spec.width,safe:spec.safeY,safeY:spec.safe}])]){
        if(pages.every(p=>sizeMatch(p,s)))return {spec:{...s,pages:pages.length}};
        if(!trimOnly&&s.bleed&&pages.every(p=>sizeMatch(p,{...s,bleed:0})))trimOnly={spec:s,trimOnly:true};
      }
    }
  }
  return trimOnly;
}
function sizeAdvice(w){
  const p=w.pages[w.page],current=w.production;
  if(!p)return '';
  const dims=(x,y)=>+x.toFixed(4)+' × '+ +y.toFixed(4)+' in';
  const actual=dims(p.width/72,p.height/72);
  const match=current&&current.pages===w.pages.length&&w.pages.every(page=>sizeMatch(page,current));
  const suggestion=match?null:sizeSuggestion(w);
  const s=suggestion?.spec;
  let message=match?'Size matches '+html(current.name)+'.':'';
  if(current&&!match)message='Size or page count mismatch. '+html(productSummary(current))+' ';
  if(suggestion?.trimOnly){
    message+=html(s.name)+' at finished size. No extra bleed area. For '+s.bleed+' in bleed per side, export '+dims(s.width+2*s.bleed,s.height+2*s.bleed)+' without crop marks.';
  }else if(s){
    message+='Suggested '+html(s.name)+' · '+html(productSummary(s))+
      (s.format==='pdf'?'':' (same proportions)')+'<br><button class="guide-link" data-use-size>Use suggested size</button>';
  }else if(!match){
    message+='Choose a custom size in Advanced settings.';
  }
  return `<div class="size-advice"><strong>PDF · ${actual} · ${w.pages.length} ${w.pages.length===1?'page':'pages'}</strong><br>${message}</div>`;
}
content.addEventListener('click',event=>{
  if(!event.target.closest('[data-use-size]')||workflow.busy||workflow.template.status==='published')return;
  const result=sizeSuggestion(workflow);
  if(!result||result.trimOnly)return;
  const old=workflow.production,s=result.spec;
  if(old){
    s.review=old.review;
    if(old.format==='pdf'){s.color=old.color;s.marks=old.marks;}
    else {s.format=old.format;s.quality=old.quality;}
  }
  workflow.production=s;
  markDirty();paintWorkflow();
  workflowMessage('Size selected. Save your draft to keep it.');
});
function boxGuides(stage,p,s){
  const note=document.createElement('div');
  note.className='box-key';
  const warning=document.createElement('div');
  warning.className='box-warning';warning.setAttribute('role','status');
  stage.after(note,warning);
  if(!s||!sizeMatch(p,s)){
    note.textContent=s?'Page size mismatch. Check Size & output in Advanced settings before placing boxes.':'Original PDF size. Choose a size in Advanced settings to see margin guides.';
    return ()=>{};
  }
  const x=s.width+2*s.bleed,y=s.height+2*s.bleed;
  const sx=(s.bleed+s.safe)/x,sy=(s.bleed+s.safeY)/y;
  function line(name,dx,dy){
    const guide=document.createElement('span');
    guide.className='box-guide '+name;
    guide.style.inset=dy*100+'% '+dx*100+'%';
    stage.append(guide);
  }
  if(s.bleed)line('outer',0,0);
  if(s.format==='pdf')line('cut',s.bleed/x,s.bleed/y);
  line('inner',sx,sy);
  note.textContent=(s.bleed?'Outer edge = bleed ('+s.bleed+' in). ':'')+
    (s.format==='pdf'?'Solid line = trim. ':'')+'Keep details inside the dashed safe area.';
  return r=>{
    const outside=r&&(r.x<sx*p.width-.05||r.y<sy*p.height-.05||
      r.x+r.width>(1-sx)*p.width+.05||r.y+r.height>(1-sy)*p.height+.05);
    const message=outside?'Outside the safe area. Move or resize the box before testing.':'';
    if(warning.textContent!==message)warning.textContent=message;
    stage.classList.toggle('outside',!!outside);
  };
}
