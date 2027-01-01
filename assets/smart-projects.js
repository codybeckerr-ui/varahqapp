// Local feature extraction and nearest-neighbour suggestions. No document text leaves the browser.
const norm=s=>String(s||'').normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const clean=s=>s.replace(/\.[^.]+$/,'').replace(/[_]+/g,' ').replace(/\b(front|back|proof|final|rev\s*\d+|v\d+|work order|artwork)\b/gi,' ').replace(/\s+/g,' ').trim();
const escapeRE=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const unique=a=>[...new Set(a.filter(Boolean))];
const tokens=s=>unique(norm(s).split(' ').filter(x=>x.length>1&&!/\d/.test(x))).slice(0,35);
const similarity=(a,b)=>a.filter(x=>b.includes(x)).length/Math.sqrt(a.length*b.length||1);
const options=(values,v)=>values.map(([id,name])=>`<option value="${h(id)}" ${id===v?'selected':''}>${h(name)}</option>`).join('');
const h=x=>escapeHtml(String(x??''));
const fields=['Product','Quantity','Deadline','Dimensions','Material','Method','Placement','Campaign','Publication','Issue','Contact','Notes'];
const custom=cfg=>unique((cfg.custom||'').split(/[,\n]/).map(x=>x.trim())).filter(x=>!fields.includes(x)&&!['__proto__','constructor','Status','Approval'].includes(x)).slice(0,15);
const match=(text,re)=>text.match(re)?.[1]?.trim()||'';
const labeled=(text,label)=>match(text,new RegExp('(?:^|[\\n,;]|\\b)(?:'+label+')\\s*[:=]\\s*([^\\n;]{1,120})','i'));
// Coarse colour layout for recurring artwork. Ignore near-blank sheets.
function visualFeatures(source){
 const canvas=document.createElement('canvas');canvas.width=canvas.height=6;
 const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,6,6);ctx.imageSmoothingQuality='high';
 ctx.drawImage(source,0,0,6,6);
 const colors=Array.from(ctx.getImageData(0,0,6,6).data).filter((x,i)=>i%4!==3).map(x=>Math.round(x/16));
 return colors.filter(x=>x<14).length>=20&&Math.max(...colors)-Math.min(...colors)>4?colors:null;
}
function visualScore(a,b){
 if(!a||!Array.isArray(b)||a.length!==b.length)return 0;
 return Math.max(0,1-Math.sqrt(a.reduce((sum,x,i)=>sum+(x-b[i])**2,0)/a.length)/7);
}
async function inspect(file){
 let text='',dimensions='',warning='',visual=null;
 try{
   if(/\.(pdf|ai)$/i.test(file.name)){
     const pdf=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@5.6.205/build/pdf.min.mjs');
     pdf.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@5.6.205/build/pdf.worker.min.mjs';
     const task=pdf.getDocument({data:await file.arrayBuffer(),isEvalSupported:false});
     try{
       const doc=await task.promise;
       for(let n=1;n<=Math.min(5,doc.numPages);n++){
         const page=await doc.getPage(n);
         if(n===1){const v=page.getViewport({scale:1});dimensions=[v.width,v.height].map(x=>+(x/72).toFixed(3)).join(' × ')+' in';
           const canvas=document.createElement('canvas'),view=page.getViewport({scale:180/Math.max(v.width,v.height)});
           canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height);
           try{await page.render({canvasContext:canvas.getContext('2d'),viewport:view}).promise;visual=visualFeatures(canvas)}catch{}
         }
         for(const t of (await page.getTextContent()).items)if(t.str!=null)text+=t.str+(t.hasEOL?'\n':' ');
         text+='\n';if(text.length>50000)break;
       }
       if(!text.trim())warning='No selectable text';
     }finally{await task.destroy()}
   }else if(/\.(txt|csv)$/i.test(file.name))text=await file.slice(0,100000).text();
   else if(/\.(docx|xlsx|pptx)$/i.test(file.name)){
     for(const part of (await importFiles.unzip(file)).filter(x=>/^(word\/document|xl\/(sharedStrings|worksheets\/sheet1)|ppt\/slides\/slide\d+)\.xml$/.test(x.path)&&x.size<2500000&&!x.issue).slice(0,6)){
       const doc=new DOMParser().parseFromString(await (await part.read()).text(),'application/xml');
       text+=Array.from(doc.getElementsByTagNameNS('*','t'),x=>x.textContent).join('\n')+'\n';
     }
   }else if(/\.(png|jpe?g|webp)$/i.test(file.name)){
     const image=await createImageBitmap(file);dimensions=image.width+' × '+image.height+' px';visual=visualFeatures(image);image.close();
   }else warning='Filename only';
 }catch{warning='Preview unavailable · check details'}
 return {file,visual,text:text.slice(0,50000),dimensions,warning};
}
function detect(items,data){
 const {clients,projects,config:cfg}=data;
 const stem=clean(items[0].file.name)||items[0].file.name.split('.').slice(0,-1).join('.'),text=items.map(x=>x.text).join('\n');
 const names=items.map(x=>x.file.projectPath||x.file.webkitRelativePath||x.file.name).join('\n').replaceAll('_',' ');
 const corpus=names+'\n'+text;
 const prefix=(cfg.prefix||data.label||'').replace(/[#:\s]+$/,'').trim();
 const pattern=new RegExp('(?:^|[^a-z0-9])(?:'+(prefix?escapeRE(prefix)+'|':'')+'job|order|project|po|wo|ticket|ref|n)\\s*(?:number|no\\.?)?\\s*[-#:]?\\s*([a-z]{0,4}\\d[\\da-z-]{1,40})\\b','gi');
 const nums=cfg.numbering==='None'?[]:unique([...corpus.matchAll(pattern)].map(m=>m[1].replace(/-+$/,'').toUpperCase()));
 const number=nums.length===1?(cfg.numbering==='Automatic'&&cfg.prefix&&names.toUpperCase().includes((cfg.prefix+nums[0]).toUpperCase())?cfg.prefix+nums[0]:nums[0]):'';
 const searchable=' '+norm(corpus)+' ';
 const hits=Object.entries(clients).filter(([,name])=>norm(name).length>=2&&searchable.includes(' '+norm(name)+' '));
 const words=tokens(stem);
 const visual=items.find(i=>i.visual)?.visual;
 const scores=projects.filter(p=>p.sample&&Array.isArray(p.sample.words)).map(p=>({p,score:Math.max(similarity(words,p.sample.words),visualScore(visual,p.sample.visual))})).filter(x=>x.score>=.65).sort((a,b)=>b.score-a.score).slice(0,5);
 const neighbors=scores.filter(x=>x.score>=scores[0].score-.12).map(x=>x.p);
 const learned=unique(neighbors.filter(p=>visualScore(visual,p.sample.visual)>.89||words.filter(w=>p.sample.words.includes(w)).length>=2).map(p=>p.client));
 const client=hits.length===1?hits[0][0]:!hits.length&&learned.length===1?learned[0]:'';
 const numberKeys=unique([number,number&&prefix+number,number&&prefix+'-'+number]).map(norm);
 const exact=projects.filter(p=>number&&numberKeys.includes(norm(p.number)));
 const context=neighbors.filter(p=>p.client===client);
 const suggest=k=>{const a=unique(context.map(p=>p.details?.[k]));return a.length===1?a[0]:''};
 const product=labeled(text,'product|deliverable|item|job type')||match(corpus,/\b(business cards?|post\s?cards?|flyers?|brochures?|envelopes?|banners?|yard signs?|signs?|decals?|stickers?|shirts?|t-shirts?|hoodies|polos?|hats?|social posts?|instagram stories|newsletters?|email campaigns?|magazine ads?|full page|half page|quarter page|booklets?|posters?|labels?|rack cards?|menus?|table tents?)\b/i)||suggest('Product');
 const due=match(text,/\b(?:due(?: date)?|deadline|in hands|ship date)\s*[:=]?\s*(\d{4}-\d\d-\d\d|\d{1,2}\/\d{1,2}\/\d{4})/i);
 const parts=due.split('/');
 const meta={Product:product,Quantity:match(corpus,/\b(?:qty|quantity|copies|units)\s*[:=.-]?\s*([\d,]+)/i).replaceAll(',',''),
 Deadline:parts.length===3?[parts[2],...parts.slice(0,2).map(n=>n.padStart(2,'0'))].join('-'):due,
 Dimensions:match(corpus,/(\d+(?:\.\d+)?\s*(?:in|")?\s*[x×]\s*\d+(?:\.\d+)?\s*(?:in|mm|cm|px|ft|")?)/i)||items.find(i=>i.dimensions&&!/order|ticket/i.test(i.file.name))?.dimensions||'',
 Material:labeled(text,'stock|material|paper|garment|style')||suggest('Material'),
 Method:labeled(text,'decoration|method|printing')||match(corpus,/\b(embroidery|DTF|DTG|screen print(?:ing)?|offset|digital print|vinyl)\b/i)||suggest('Method'),
 Placement:labeled(text,'placement|location')||match(corpus,/\b(left chest|right chest|full back|full front|sleeve)\b/i),
 Campaign:labeled(text,'campaign'),Publication:labeled(text,'publication'),Issue:labeled(text,'issue'),
 Contact:match(text,/([\w.+-]+@[\w.-]+\.[a-z]{2,})/i),Notes:labeled(text,'notes|instructions'),Status:cfg.status||'Draft',Approval:cfg.approval||'Optional'};
 for(const k of custom(cfg))meta[k]=labeled(text,escapeRE(k));
 const explicit=labeled(text,'project(?: name)?|job name|title');
 const base=explicit||meta.Campaign||product||stem;
 const includeClient=clients[client]&&!norm(base).includes(norm(clients[client]));
 const patternNames=unique(context.map(p=>p.sample?.pattern).filter(v=>typeof v==='string'&&v.includes('{number}')));
 const name=patternNames.length===1&&number&&!explicit?patternNames[0].replace('{number}',number):cfg.naming==='Filename'?stem:cfg.naming==='Product or campaign'||!includeClient?base:clients[client]+' · '+base;
 const reason=hits.length>1?'Multiple clients found':hits.length?'Client matched in file':client?'Client suggested from similar projects':'Check client';
 return {nums,hits,client,words,visual,name:projectRules.compact(name,number).slice(0,100),meta,number,existing:exact.length===1?exact[0]:null,reason,conflict:nums.length>1||hits.length>1||exact.length>1,learned:context.length,
 confident:hits.length===1&&nums.length<=1&&!exact.length&&(items.length===1||items.every(i=>i.match?.number&&i.match.number===number))&&!!(product||explicit||meta.Campaign)&&!items.some(x=>x.warning)&&(!!number||cfg.numbering==='Automatic'||cfg.numbering==='None')};
}
const select=(key,label,choices,value)=>`<label>${h(label)}<select name="${h(key)}">${options(choices.map(v=>[v,v]),value)}</select></label>`;
const input=(key,label,value='',max=120,required=false,type='text')=>`<label>${h(label)}${required?' *':''}<input type="${type}" name="${h(key)}" value="${h(value)}" maxlength="${max}" ${required?'required':''}></label>`;
const automation=['Assisted','Quick Create','Automatic'];
const approval=['Optional','Client approval','Internal review','No proof'];
const statuses=['Draft','In progress','Ready for review','On hold','Complete'];
const check=(key,label,value)=>`<label class="st-row"><input type="checkbox" name="${key}" ${value?'checked':''}>${h(label)}</label>`;
function preferences(cfg,label){
 return `<p>Applies to Import multiple projects across this agency. Existing projects stay unchanged.</p>
 ${select('mode','Automation',automation,cfg.mode)}
 <small>Assisted reviews every group. Quick Create saves confident matches as drafts. Automatic uses your defaults for confident matches and pauses on exceptions. Neither sends email.</small>
 <div class="sp-grid">${select('numbering','Numbering',['Detect','Automatic','None'],cfg.numbering)}
 ${input('prefix','Number prefix (optional)',cfg.prefix,30)}
 ${select('naming','Project name',['Client + product','Product or campaign','Filename'],cfg.naming)}
 ${select('group','Group projects by',['Project','Product','Campaign','Deadline'],cfg.group)}
 ${select('status','Starting status',statuses,cfg.status)}
 ${select('approval','Proof workflow',approval,cfg.approval)}</div>
 <small>Your agency label is ${h(label)}. Automatic numbering assigns a sequential number when none is detected.</small>
 <details><summary>Required fields and custom details</summary>
 ${['Client','Number','Due','Qty'].map((k,i)=>check(k.toLowerCase()+'Required',['Client','Project number','Deadline','Quantity'][i],cfg[k.toLowerCase()+'Required']==='on')).join('')}
 ${input('custom','Custom fields, separated by commas',cfg.custom,400)}</details>
 ${check('learn','Learn from confirmed projects',cfg.learn!=='off')}
 <small>Similar filenames and artwork layouts suggest clients, products, materials and methods. Only accessible projects in this agency are used.</small>
 <div class="st-buttons"><button class="st-primary">Save preferences</button><button type="button" data-forget>Forget examples</button></div>`;
}
function detailFields(meta,cfg,compact=false,publishing=false){
 const extra=custom(cfg),keys=unique([...fields,...extra,...Object.keys(meta)]).filter(k=>!['Status','Approval'].includes(k)&&(publishing||meta[k]||!['Publication','Issue'].includes(k)));
 const required=k=>(k==='Deadline'&&cfg.dueRequired==='on')||(k==='Quantity'&&cfg.qtyRequired==='on');
 const visible=k=>!compact||meta[k]||extra.includes(k)||required(k);
 const render=k=>input('field:'+k,k,Object.hasOwn(meta,k)?meta[k]:'',k==='Notes'?1500:240,required(k),k==='Deadline'?'date':'text');
 const settings=select('Status','Status',statuses,meta.Status)+select('Approval','Proof workflow',approval,meta.Approval);
 const more=keys.filter(k=>!visible(k));
 return `<div class="sp-grid">${compact?'':settings}${keys.filter(visible).map(render).join('')}</div>
 ${compact?`<details><summary>More details · ${h(meta.Status)} · ${h(meta.Approval)}</summary><div class="sp-grid">${settings}${more.map(render).join('')}</div></details>`:''}`;
}
function details(form){
 return Object.fromEntries([...new FormData(form)].filter(([k])=>k.startsWith('field:')||['Status','Approval'].includes(k)).map(([k,v])=>[k.replace(/^field:/,''),v.trim()]));
}
async function dropped({entries,list}){
 if(!entries.some(e=>e.isDirectory))return list;
 const items=[];
 for(const e of entries)await importFiles.walk(e,items);
 return Promise.all(items.map(async i=>{const f=await i.read();f.projectPath=i.path;return f}));
}
const safeName=file=>file.name.replace(/[^a-zA-Z0-9_. -]/g,'_').trim().slice(-200);
export async function open({api,workspace,formats,start,files,finish,proofs,manual,batch,publishing,defaultClient}){
 const single=start==='quick',fixed=single?(typeof files==='string'?files:files?.folder):'';
 const changes=new Map();
 const d=document.createElement('dialog');
 d.className='studio st-dialog sp-dialog';d.setAttribute('aria-label',single?'New project':'Import multiple projects');
 d.innerHTML='<div class="st-bar"><h2>Import multiple projects</h2><button type="button" data-close>Close</button></div><p role="alert"></p><form class="st-stack">Loading projects…</form>';
 if(single)d.querySelector('h2').textContent='New project';
 document.body.append(d);d.onclose=()=>d.remove();d.showModal();
 const q=s=>d.querySelector(s),form=q('form'),error=q('[role=alert]'),close=q('[data-close]');
 const active=()=>d.open&&state.organization?.id===workspace;
 let busy=false,data,cfg,queue=[],saved=[],lastProof='',lastFolder='';
 close.onclick=()=>d.close();d.oncancel=e=>{if(busy)e.preventDefault()};
 const run=fn=>async e=>{
   e?.preventDefault();if(busy||!active())return;
   error.textContent='';busy=true;close.disabled=true;form.inert=true;
   try{await fn(e)}catch(err){error.textContent=err.message||'Upload interrupted. Try again.';d.scrollTop=0}
   finally{busy=false;close.disabled=false;form.inert=false}
 };
 const page=(title,body)=>{form.oninput=null;q('h2').textContent=title;form.innerHTML=body;form.onsubmit=e=>e.preventDefault();d.scrollTop=0};
 const reload=async()=>{data=await api('list',{});if(!data?.clients||!Array.isArray(data.projects))throw Error('Project list unavailable. Reopen and try again.');cfg=data.config||{}};
 function settings(){
   page('Smart upload preferences',preferences(cfg,data.label));
   q('[data-forget]').onclick=run(async()=>{if(confirm('Clear learned examples for this agency? Files and project details will stay.')){await api('forget',{});await reload();q('[data-forget]').textContent='Examples cleared'}});
   form.onsubmit=run(async()=>{
     const a=Object.fromEntries(new FormData(form));a.learn=a.learn||'off';
     if(a.numbering==='None'&&a.numberRequired)throw Error('Turn off required numbers or choose numbering.');
     if(custom(a).length>15||a.custom.split(',').filter(x=>x.trim()).length>15)throw Error('Use up to 15 custom fields.');
     await api('settings',a);await reload();pick('Preferences saved');
   });
 }
 function projectOptions(){
   const key=p=>cfg.group==='Deadline'?p.details?.Deadline?.slice(0,7):p.details?.[cfg.group];
   const groups=new Map();
   for(const p of data.projects){
     const group=key(p)||'Projects';
     if(!groups.has(group))groups.set(group,[]);
     groups.get(group).push([p.id,[p.number,p.name,data.clients[p.client]].filter(Boolean).join(' · ')]);
   }
   return [...groups].map(([k,a])=>`<optgroup label="${h(k)}">${options(a)}</optgroup>`).join('');
 }
 function quickPicker(){
   const project=fixed&&data.projects.find(p=>p.id===fixed);
   if(fixed&&!project)throw Error('Project unavailable. Refresh your projects.');
   page(project?'Add files':'New project',`<p>${project?'Add files to <strong>'+h(project.name)+'</strong>.':'Drop a work order, artwork and supporting files together. Ditto will suggest details for one project.'}</p>
   <div class="sp-drop st-stack" data-drop><strong>Drop files or a folder here</strong>
   <label>Choose files<input type="file" multiple accept="${formats}"></label>
   <label>Choose a folder<input type="file" webkitdirectory multiple></label></div>
   <small>Up to 150 files, 50 MB each. Reads file names and the first five PDF pages. Check scans manually. Review before saving to Documents. No email is sent.</small>
   ${project?'':'<div class="st-buttons"><button type="button" data-blank>Start blank</button><button type="button" data-batch>Import multiple projects</button></div>'}`);
   if(!project){
     q('[data-blank]').onclick=()=>{d.close();manual()};
     q('[data-batch]').onclick=()=>{d.close();d.remove();batch()};
   }
   bindQuick([]);
 }
 function bindQuick(previous){
   for(const f of form.querySelectorAll('input[type=file]'))f.onchange=run(()=>scan([...f.files],previous));
   const drop=q('[data-drop]');
   drop.ondragover=e=>e.preventDefault();
   drop.ondrop=run(async e=>scan(await dropped({list:[...e.dataTransfer.files],entries:[...e.dataTransfer.items].map(i=>i.webkitGetAsEntry?.()).filter(Boolean)}),previous));
 }
 function pick(msg=''){
   page('Import multiple projects',`<div class="st-bar"><strong>${h(msg||cfg.mode||'Assisted')}</strong><button type="button" data-prefs>Preferences</button></div>
   <div class="sp-drop st-stack" data-drop><strong>Drop artwork and job files here</strong>
   <small>Up to 50 MB each. Related files stay together. Separate job numbers create separate groups.</small>
   <label>Choose files<input type="file" multiple accept="${formats}"></label><label>Choose a folder<input type="file" webkitdirectory multiple></label></div>
   <small>Reads filenames, text, Office documents and up to five PDF pages locally. Check scanned artwork manually. Files stay in project Documents. No email is sent.</small>
   ${data.projects.length?`<label>Open an existing project<select data-existing><option value="">Choose project</option>${projectOptions()}</select></label>`:''}`);
   q('[data-prefs]').onclick=settings;
   if(q('[data-existing]'))q('[data-existing]').onchange=e=>{if(e.target.value){d.close();finish(e.target.value)}};
   for(const f of form.querySelectorAll('input'))f.onchange=run(()=>scan([...f.files]));
   const drop=q('[data-drop]');drop.ondragover=e=>e.preventDefault();drop.ondrop=run(async e=>scan(await dropped({list:[...e.dataTransfer.files],entries:[...e.dataTransfer.items].map(i=>i.webkitGetAsEntry?.()).filter(Boolean)})));
 }
 async function scan(list,previous=[]){
   list=list.filter(x=>!x.name.startsWith('.')&&x.name!=='Thumbs.db');
   if(!list.length||list.length+previous.length>150)throw Error('Choose 1–150 files. For folders use Choose a folder.');
   for(const file of list)if(!file.size||file.size>52428800||!formats.split(',').includes('.'+file.name.split('.').pop().toLowerCase())||!/^.+\.[^.]+$/.test(safeName(file)))throw Error(file.name+' is empty, unsupported or over 50 MB. Select supported files or use a ZIP.');
   const rows=[];
   for(const file of list){
     if(!active())return;
     page('Reading project files',`<p>${rows.length+1} of ${list.length} · ${h(file.name)}</p>`);
     const item=await inspect(file);rows.push({...item,match:detect([item],data)});
   }
   if(single){
     queue=[[...previous,...rows]];
     return review(true);
   }
   const nums=unique(rows.map(a=>a.match.number)),clients=unique(rows.map(a=>a.match.client)),groups=new Map();
   for(const item of rows){
     const key=[nums.length>1?item.match.number:'',clients.length>1?item.match.client:''].join('|');
     if(!groups.has(key))groups.set(key,[]);
     groups.get(key).push(item);
   }
   queue=[...groups.values()];await review();
 }
 async function review(force=false){
   if(!active())return;
   if(!queue.length){
     if(!saved.length){pick();return}
     if(saved.length===1){d.close();finish(lastFolder,lastProof);return}
     page('Projects saved',saved.map(p=>`<button type="button" data-open="${h(p.id)}">${h(p.name)}</button>`).join(''));
     for(const b of form.querySelectorAll('[data-open]'))b.onclick=()=>{d.close();finish(b.dataset.open)};
     return;
   }
   const items=queue[0],required=cfg.clientRequired==='on';
   const ticket=i=>/work[ _-]?order|job[ _-]?ticket|presswise/i.test(i.file.name+' '+i.text.slice(0,200));
   const preferred=single?[...items].sort((a,b)=>Number(ticket(b))-Number(ticket(a))):items;
   const header=(cfg.prefix||data.label||'').replace(/[#:\s]+$/,'').trim();
   const a=detect(single&&header?preferred.map(i=>({...i,text:i.text.replace(new RegExp('\\b(?:work order|job|order)\\s*[#:]?\\s*(?='+escapeRE(header)+'\\d)','gi'),' ')})):preferred,data);
   if(single&&!fixed&&!a.client&&!a.conflict&&data.clients[defaultClient])a.client=defaultClient;
   const destination=data.projects.find(p=>p.id===fixed);
   const mismatch=destination&&(items.some(i=>projectRules.mismatch(destination.number,i.file.name))||(a.existing&&a.existing.id!==fixed)||(a.client&&destination.client&&a.client!==destination.client)||(a.number&&destination.number&&!a.existing&&norm(a.number)!==norm(destination.number)));
   if(single){
     for(const key of ['Quantity','Deadline','Material']){
       const values=unique(items.map(i=>i.match.meta[key]));
       if(values.length>1){a.meta[key]='';a.conflict=true}
     }
     if(a.hits.length>1)a.client='';
   }
   if(cfg.mode==='Quick Create')a.meta.Status='Draft';
   const dup=data.projects.find(p=>norm(p.name)===norm(a.name));
   const selected=fixed||(!(single&&changes.size)&&a.existing&&!a.conflict&&(!a.client||a.client===a.existing.client)?a.existing.id:'');
   const evidence=items.map(i=>{
     const fields=[i.match.number&&('Job '+i.match.number),data.clients[i.match.client],i.match.meta.Deadline].filter(Boolean);
     return fields.length?h(i.file.name)+' · '+h(fields.join(' / ')):'';
   }).filter(Boolean);
   const artwork=items.filter(i=>/\.(pdf|ai|png|jpg|jpeg|webp|svg)$/i.test(i.file.name));
   const paperwork=artwork.filter(i=>projectRules.internal(i.file.name));
   const eligible=artwork.filter(i=>!paperwork.includes(i));
   const reason=mismatch?'The uploaded files appear to belong to a different project. Check the destination before adding them.':a.conflict?'Conflicting matches. Check the files before saving.':a.existing&&a.client&&a.client!==a.existing.client?'Client and project number disagree. Verify both before filing.':a.existing?'Matching number found. Verify the destination.':dup?'Similar project name. Check for a duplicate.':a.reason;
   page(single?'Review one project':'Review project',`<p>${single?'<strong>'+items.length+' file'+(items.length===1?'':'s')+' · One project</strong><br>':''}${h(reason)}${a.learned?' · Similar projects found':''}${single?'':' · '+queue.length+' group'+(queue.length===1?'':'s')+' left'}</p>
   ${single&&a.conflict?`<p class="sp-warning">Files will stay together. Verify the destination and details.${a.nums.length>1?' Numbers found: '+h(a.nums.join(', ')):''}${a.hits.length>1?' Clients found: '+h(a.hits.map(x=>x[1]).join(', ')):''}</p>`:''}
   ${evidence.length?'<details><summary>Where the suggestions came from</summary>'+evidence.map(s=>'<p>'+s+'</p>').join('')+'</details>':''}
   <div class="sp-files">${items.map((i,n)=>`<div class="st-row"><span class="st-grow">${h(i.file.name)}<br><small>${h(i.warning||i.dimensions||'Document')}</small></span>${single?`<button type="button" data-remove="${n}" aria-label="Remove ${h(i.file.name)}">Remove</button>`:items.length>1?`<button type="button" data-split="${n}">Separate</button>`:''}</div>`).join('')}</div>
   ${queue.length>1?'<button type="button" data-combine>Combine with next group</button>':''}
   ${single?`<div class="sp-drop" data-drop><label>Add more files<input type="file" multiple accept="${formats}"></label></div>`:''}
   <label>Destination<select name="target" ${fixed?'disabled':''}><option value="">New project</option>${projectOptions()}</select></label>
   <fieldset class="st-stack"><div class="sp-grid">
   <label>Client${required?' *':''}<select name="client" ${required?'required':''}><option value="">No client</option>${options(Object.entries(data.clients).sort((a,b)=>a[1].localeCompare(b[1])),a.client)}</select></label>
   ${cfg.numbering==='None'?'':input('number',data.label,a.number,64,cfg.numberRequired==='on'&&cfg.numbering!=='Automatic')}</div>
   ${input('name','Project name',a.name,100,true)}
   ${detailFields(a.meta,cfg,true,publishing)}</fieldset>
   ${proofs&&eligible.length>1&&queue.length===1?`<label data-artwork>File for proof review<select name="artwork">${options(eligible.map(i=>[String(items.indexOf(i)),i.file.name]))}</select></label>`:''}
   ${eligible.length===1&&proofs&&queue.length===1?'<small>Proof file · '+h(eligible[0].file.name)+'</small>':''}
   ${paperwork.length?'<small>Internal documents excluded from proof suggestions · '+paperwork.map(i=>h(i.file.name)).join(', ')+'. Use your saved project to review a document intentionally.</small>':''}
   <small>Files stay in project Documents. Preparing a proof does not send email.</small>
   ${mismatch?'<label class="st-row"><input type="checkbox" required> I checked that these files belong to this project.</label>':''}
   <div class="st-buttons sp-save"><button class="st-primary">Save project</button>
   ${proofs&&eligible.length?'<button data-proof>Save & review proof</button>':''}
   ${queue.length>1?'<button type="button" data-skip>Skip group</button>':''}</div>`);
   const target=form.elements.target;target.value=selected;
   let autoName=a.name;
   if(cfg.numbering==='Automatic'&&form.elements.number)form.elements.number.placeholder='Assigned on save';
   form.elements.client.onchange=()=>{
     const field=form.elements.namedItem('name');
     if(field.value!==autoName||['Filename','Product or campaign'].includes(cfg.naming))return;
     const name=data.clients[form.elements.client.value];
     const base=a.name.startsWith(data.clients[a.client]+' · ')?a.name.slice(data.clients[a.client].length+3):a.name;
     field.value=autoName=(name&&!norm(base).includes(norm(name))?name+' · '+base:base).slice(0,100);
   };
   const toggle=()=>{
     q('fieldset').hidden=q('fieldset').disabled=!!target.value;
     q('.st-primary').textContent=target.value?'Add to project':'Create project';
     const flow=target.value?data.projects.find(p=>p.id===target.value)?.details?.Approval:form.elements.Approval.value;
     if(q('[data-proof]')){
       q('[data-proof]').hidden=queue.length>1||['No proof','Internal review'].includes(flow);
       if(q('[data-artwork]'))q('[data-artwork]').hidden=q('[data-proof]').hidden;
       q('[data-proof]').textContent=flow==='Client approval'?'Save & prepare client proof':'Save & review proof';
     }
   };
   target.onchange=form.elements.Approval.onchange=toggle;
   if(single){
     bindQuick(items);
     for(const [key,value] of changes){
       const field=form.elements.namedItem(key);
       if(field)field.value=value;
     }
     if(changes.has('client')&&!changes.has('name'))form.elements.client.onchange();
     form.oninput=e=>{if(e.target.name)changes.set(e.target.name,e.target.value)};
     for(const b of form.querySelectorAll('[data-remove]'))b.onclick=run(()=>{
       items.splice(+b.dataset.remove,1);
       if(!items.length){changes.clear();quickPicker();return}
       return review(true);
     });
   }
   toggle();
   for(const b of form.querySelectorAll('[data-split]'))b.onclick=run(()=>{queue.splice(1,0,items.splice(+b.dataset.split,1));return review(true)});
   if(q('[data-combine]'))q('[data-combine]').onclick=run(()=>{items.push(...queue.splice(1,1)[0]);return review(true)});
   if(q('[data-skip]'))q('[data-skip]').onclick=run(()=>{queue.shift();return review(true)});
   form.onsubmit=run(e=>save(e.submitter?.hasAttribute('data-proof'),false));
   async function save(proof,automatic){
     const values=Object.fromEntries(new FormData(form)),meta=details(form);
     if(proof){
       const file=values.artwork!==undefined?items[Number(values.artwork)]:eligible[0];
       if(!file||!eligible.includes(file))throw Error('Choose artwork for the proof.');
     }
     let id=target.value;
     if(!id){
       if(!values.name?.trim())throw Error('Enter a project name.');
       id=await api('create',{config:cfg,name:values.name.trim(),client:values.client,number:values.number||'',details:meta});
     }
     if(!id||!active())return;
     const chosen=values.artwork!==undefined?items[Number(values.artwork)]:eligible[0];
     const pending=items.map(i=>({...i,path:workspace+'/'+id+'/'+crypto.randomUUID()+'/'+safeName(i.file)}));
     lastProof='';
     async function upload(){
       page('Saving documents','<p data-progress role="status"></p><button type="button" data-retry hidden>Retry remaining uploads</button>');
       while(pending.length&&active()){
         const i=pending[0];
         q('[data-progress]').textContent=i.file.name+' · '+pending.length+' remaining';
         try{
           const result=await sb.storage.from('project-documents').upload(i.path,i.file,{upsert:false});
           if(result.error)throw result.error;
         }catch(err){
           const b=q('[data-retry]');b.hidden=false;b.onclick=run(upload);
           throw Error('Project saved. '+i.file.name+' did not finish. '+err.message);
         }
         if(proof&&i.file===chosen?.file&&!lastProof&&/\.(pdf|ai|png|jpg|jpeg|webp|svg)$/i.test(i.file.name))lastProof=i.path;
         pending.shift();
       }
       if(!active())return;
       if(!target.value&&!automatic&&cfg.learn!=='off'){
         const sample={words:a.words,visual:a.visual};
         if(values.name!==autoName&&a.number&&values.name.includes(a.number))sample.pattern=values.name.replace(a.number,'{number}');
         await api('learn',{folder:id,sample}).catch(()=>null);
       }
       lastFolder=id;saved.push({id,name:values.name||data.projects.find(p=>p.id===id)?.name||'Project'});
       queue.shift();
       if(queue.length)await reload();
       if(proof&&lastProof){d.close();finish(id,lastProof);return}
       await review();
     }
     await upload();
   }
   if(!single&&!force&&['Quick Create','Automatic'].includes(cfg.mode)&&a.confident&&!a.conflict&&!a.existing&&!dup&&form.checkValidity())await save(false,true);
 }
 await run(async()=>{
   await reload();if(!active())return;
   if(start==='prefs')settings();
   else if(start==='edit'){
     const p=data.projects.find(p=>p.id===files);
     if(!p?.details)throw Error('Project unavailable.');
     page('Project details',detailFields(p.details,cfg,false,publishing)+'<button class="st-primary">Save details</button>');
     form.onsubmit=run(async()=>{await api('edit',{folder:p.id,details:details(form)});d.close();finish(p.id)});
   }else{if(single)quickPicker();else pick();if(files?.entries&&files.list)await scan(await dropped(files))}
 })();
}
