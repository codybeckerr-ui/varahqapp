const magazine=(()=>{
  const issueTabs=new Map(), publications=new Map();
  const h=escapeHtml, org=()=>state.organization.id;
  const enabled=()=>studio.publishing();
  const btn=(act,label,id='',primary=false)=>`<button type="button" data-mag="${act}" data-key="${h(id)}" class="${primary?'st-primary':''}">${h(label)}</button>`;
  const select=(name,label,items,selected)=>`<label>${label}<select name="${name}" required>${items.map(x=>`<option value="${h(x.id)}" ${selected===x.id?'selected':''}>${h(x.name)}</option>`).join('')}</select></label>`;
  const dims=s=>`${s.width} × ${s.height} in · ${+s.bleed?s.bleed+' in bleed per side':'No bleed'}`;
  const deadline=d=>d?`Artwork due ${h(d)}`:'No deadline';
  const thumb=a=>`<img class="mag-thumb" alt="" src="${h(a.thumb)}">`;
  const nameField=(v='')=>`<label>Name<input name="name" maxlength="100" value="${h(v)}" required></label>`;
  const by=(list,id)=>list.find(x=>x.id===id);
  const total=(s,key)=>+s[key]+2*s.bleed;
  function check(info,s){
    const w=total(s,'width'),t=total(s,'height'),x=+info.w,y=+info.h;
    if(!(x>0&&y>0))return 'Requires new artwork · unreadable size';
    if(Math.abs(x/y*t/w-1)>.05)return 'Requires new artwork · proportions differ';
    if(info.pdf){
      if(Math.max(Math.abs(x-w),Math.abs(y-t))>.005)return 'Needs adjustment · check page size and bleed';
      if(info.edges?.some(n=>Math.abs(n-s.bleed)>.005))return 'Needs adjustment · trim or bleed box differs';
      if(info.ppi!=null&&info.ppi<300)return 'Needs adjustment · '+info.ppi+' ppi minimum';
      if(s.bleed&&!info.edges)return 'Size matches · verify bleed manually (no confirmed trim box)';
      if(info.manual)return 'Size matches · review PDF images and bleed';
      return 'Ready to place · '+(info.ppi==null?'PDF size matches':info.ppi+' ppi minimum');
    }
    const dpi=Math.floor(Math.min(x/w,y/t));
    if(Math.abs(x*t-y*w)>Math.max(w,t))return 'Needs adjustment · aspect ratio differs';
    return (dpi<300?'Needs adjustment':'Ready to place')+' · '+dpi+' ppi'+(s.bleed?' · verify bleed':'');
  }
  function verdict(a,s){
    const msg=a.expired?'Expired · replace artwork':check(a.info,s);
    return `<p class="${msg.startsWith('Ready')?'mag-good':'mag-warn'}">${h(msg)}</p>`;
  }
  async function rpc(workspace,action,args={}){
    if(workspace!==org())throw Error('Workspace changed');
    const {data,error}=await sb.rpc('ditto_magazine',{workspace,action,args});
    if(error)throw Error(error.code==='23505'?'That name is already in use.':error.message);
    if(workspace!==org())throw Error('Workspace changed');
    return data;
  }
  async function inbox(root){
    const workspace=org(),anchor=document.createElement('div');
    root.prepend(anchor);
    try{
      const pubs=await rpc(workspace,'inbox');
      if(!anchor.isConnected||!Array.isArray(pubs)||!pubs.length){anchor.remove();return}
      for(const p of pubs){
        const host=document.createElement('div');host.className='studio st-panel';anchor.append(host);
        mount(host,null,null,null,p);
      }
    }catch{anchor.remove();}
  }
  async function mount(host,folder,refresh,nested,partner,target=''){
    const workspace=org(),publisher=partner?.id||workspace,clientMode=!!partner;
    let summaries=[],prefs={};
    const desk=async(args={})=>{
      const {data,error}=await sb.rpc('publication_desk',{workspace,...args});
      if(error||workspace!==org())throw Error(error?.message||'Workspace changed.');
      return data;
    };
    const add=folder&&host.parentElement.querySelector('[data-st="add-file"]');
    if(add)add.disabled=true;
    const call=(act,args={})=>rpc(workspace,act,{...args,publisher});
    const reload=(id=folder)=>{if(host.isConnected)clientMode?mount(host,null,null,null,partner):refresh(id)};
    let organizer,d,board,issue,pub,ads=[],slot,booking,customer,run=0;
    const fail=e=>{const alert=(d?.open?d:host).querySelector('[role=alert]');if(alert)alert.textContent=e.message};
    const sizes=(p,f=null)=>board.sizes.filter(s=>s.publication===p&&s.folder===f);
    const clients=id=>by(board.clients,id)?.name||'Unavailable';
    function modal(title,body,save,submit){
      if(!host.isConnected)return;
      d?.close();d?.remove();const el=d=document.createElement('dialog');el.className='studio st-dialog';el.setAttribute('aria-label',title);
      el.innerHTML=`<div class="st-bar"><h2>${h(title)}</h2>${btn('close','Close')}</div><form class="st-stack">${body}<p role="alert"></p>${save?`<button class="st-primary">${h(save)}</button>`:''}</form>`;
      document.body.append(el);el.onclose=()=>el.remove();el.onclick=click;el.showModal();
      const form=el.querySelector('form');
      form.onsubmit=async e=>{
        e.preventDefault();if(!submit||form.busy)return;
        form.busy=true;const button=form.querySelector('button:not([type])');button.disabled=true;
        try{await submit(Object.fromEntries(new FormData(form)),form)}
        catch(e){fail(e)}finally{form.busy=false;button.disabled=false}
      };
      return form;
    }
    async function save(act,args){
      const result=await call(act,args);d?.close();
      if(act==='publication')publications.set(workspace,result);
      if(act==='issue')publications.set(workspace,args.publication);
      reload(act==='issue'?result:folder);
    }
    function row(s,editing=false){
      const bookings=board.bookings.filter(b=>b.spec===s.id);
      const drafts=bookings.filter(b=>b.draft).length;
      return `<div class="mag-box"><div class="st-bar"><div class="st-grow"><h3>${h(s.name)}</h3><p>${dims(s)}</p></div><div class="st-buttons">${editing?btn('size','Edit',s.id)+(!s.reserved?btn('remove','Remove',s.id):''):''}</div></div>
      ${s.folder&&!editing?`<p>${s.capacity} total · ${s.filled} filled · ${drafts?drafts+' draft · ':''}${s.reserved-s.filled-drafts} awaiting artwork · ${s.capacity-s.reserved} open</p>
      <progress value="${s.reserved}" max="${s.capacity}"></progress>
      ${bookings.map(book).join('')}${s.capacity>s.reserved?`<div class="st-buttons">${btn('assign','Assign client',s.id)}${btn('pick','Add ad',s.id)}</div>`:''}`:`<p>${s.capacity} placements</p>`}</div>`;
    }
    function book(b){
      const a=b.art;
      if(b.draft&&!a){
        const v=b.draft;
        return `<div class="st-row">${thumb(v)}<div class="st-grow"><strong>${h(clients(b.client))}</strong>
          <p>${h(v.name)} · Proof p. ${h(v.source)} · Draft</p><small>${h(v.contact)}</small></div>
          <div class="st-buttons">${btn('draft','Download proof',b.id)}${btn('replace','Add artwork',b.id)}${btn('release','Release',b.id)}</div></div>`;
      }
      return `<div class="st-row">${a?thumb(a):''}<div class="st-grow"><strong>${h(clientMode?b.publication+' / '+b.issue:clients(b.client))}</strong>
      ${clientMode?`<p>${h(b.size.name)} · ${dims(b.size)} · ${deadline(b.deadline)}</p>`:''}
      ${a?`<p>${h(a.name)}${a.expires?' · expires '+h(a.expires):''}</p>${verdict(a,b.size)}`:`<p>${b.ad?'Withdrawn':'Awaiting artwork'}</p>`}</div>
      <div class="st-buttons">${a&&!a.expired?btn('download','Download',b.id):''}${btn('replace',a?'Replace':'Add artwork',b.id)}${clientMode?'':btn('release','Release',b.id)}</div></div>`;
    }
    function draw(){
      if(clientMode)return `<div class="st-bar"><h3>Approved ads · ${h(partner.name)}</h3>${btn('shared','Manage ads')}</div>${board.bookings.map(book).join('')||'<p>No assigned placements yet. Share approved ads for future issues.</p>'}`;
      if(!folder)return '<div data-shelf></div>';
      if(nested)return '<button type="button" hidden data-mag-add data-mag="add"></button>';
      issue=board.issues.find(i=>i.folder===folder);pub=issue?.publication;
      if(!issue)return `<button type="button" hidden data-mag-add data-mag="add"></button><div class="mag-box"><p>Keep existing files and add ad placements.</p>${board.publications.length?btn('issue','Set up issue'):btn('new','New publication')}</div>`;
      const list=sizes(pub,folder),sum=k=>list.reduce((n,s)=>n+s[k],0);
      return `<div class="st-bar"><div class="st-grow"><p>${h(by(board.publications,pub).name)} · ${deadline(issue.deadline)} · <span data-layout-count>Layout unavailable</span></p></div>
        ${btn('preferences','Issue settings',pub)}<button type="button" hidden data-mag-add data-mag="add"></button></div>
        <div data-placements><h3>Ad reservations</h3><p data-reservations>${sum('filled')} of ${sum('capacity')} filled</p><small>These counts track bookings by ad size. Check Layout for actual page placement.</small>${list.map(s=>row(s)).join('')||'<p>Choose Issue settings to add an ad size.</p>'}</div>`;
    }
    const summary=id=>summaries.find(x=>x.id===id);
    const stage=id=>prefs[id]?.stage||(summary(id)?.pages?'In production':'Draft');
    function progress(info){
      if(!info)return '';
      const counts=info.counts||{},total=Object.values(counts).reduce((a,b)=>a+b,0),approved=counts.Approved||0;
      return total?`<span>${approved} of ${total} proofs approved</span><progress max="${total}" value="${approved}"></progress>`:'<span>No proofs linked</span>';
    }
    function preferences(id){
      if(host.dataset.noPreferences){
        modal('Ad sizes','<p>Preferences unavailable. Refresh to try again.</p>'+sizes(id,folder||null).map(s=>row(s,true)).join('')+btn('custom','Add size',id)+(folder?btn('deadline','Deadline'):''));
        return;
      }
      const cfg={...prefs[id],...prefs[folder]},specs=sizes(id,folder||null);
      const input=(key,label,type='text')=>`<label>${label}<input type="${type}" name="${key}" maxlength="120" ${type==='number'?'step="0.001" min="0" max="200"':''} value="${h(cfg[key]||'')}"></label>`;
      const form=modal(folder?'Issue settings':'Publication settings',`
        <h3>${h(by(board.publications,id).name)}</h3>
        ${folder?`<div class="st-bar">${deadline(issue.deadline)} ${btn('deadline','Deadline')}</div>`:''}
        ${folder?`<label>Issue status<select name="stage">${['Draft','In production','Published'].map(x=>`<option ${x===stage(folder)?'selected':''}>${x}</option>`).join('')}</select></label>`:''}
        <details open><summary>Ad sizes & bleed</summary><p>${folder?'Changes apply only to this issue.':'New issues copy these sizes.'}</p>
        ${specs.map(s=>row(s,true)).join('')}${btn('custom','Add size',id)}</details>
        <details><summary>Print specifications</summary><p>Reference dimensions in inches. Artwork keeps its original size.</p>
        <div class="mag-grid">${input('width','Page width','number')}${input('height','Page height','number')}${input('margin','Safe margin','number')}${input('bleed','Page bleed','number')}</div>
        ${folder?input('print','Print date','date'):''}</details>
        <details><summary>Branding & proof emails</summary>
        ${input('brand','Display name')}${input('subject','Subject')}
        <label>Email accent<input type="color" name="accent" value="${h(cfg.accent||workspaceColors.effective(state.organization).secondary)}"></label>
        <label>Review message<textarea name="message" maxlength="1200">${h(cfg.message||'Please review your artwork and approve it or request changes.')}</textarea></label>
        <label>Reminder message<textarea name="reminder" maxlength="1200">${h(cfg.reminder||'A quick reminder to review your artwork before the deadline.')}</textarea></label>
        <label>First approval reminder<select name="lead">${[0,1,2,3,5,7,14].map(n=>`<option value="${n}" ${String(n)===String(cfg.lead??3)?'selected':''}>${n} days before deadline</option>`).join('')}</select></label>
        <p>Scheduled reminders go only to the recipient you confirm. They stop when the proof closes.</p></details>
        ${folder?'<label><input type="checkbox" name="inherit"> Use publication defaults for print specifications and emails</label>':''}`,
        'Save settings',async values=>{
          if(values.inherit)values={stage:values.stage,print:values.print};
          await desk({publication:id,issue:folder||null,config:values});
          d.close();reload();
        });
      form.closest('dialog').classList.add('pub-drawer');
      const kind=folder?'issue':'publication';
      form.insertAdjacentHTML('afterend',`<div class="st-row" style="margin-top:24px"><button type="button" style="color:#a12b20" data-mag="delete-${kind}" data-key="${h(id)}">Delete ${kind}</button></div>`);
    }
    function deleteIssue(id){
      const publication=by(board.publications,id),item=summary(folder);
      if(!folder||!enabled()||!publication||!item||item.publication!==id)return;
      confirmDeletion('issue',item.name,`
        <p>Permanently delete <strong>${h(item.name)}</strong> from <strong>${h(publication.name)}</strong>? This removes its layout, placements, issue drafts, settings and scheduled issue reminders.</p>
        <p>The publication, its defaults and other issues will stay in place.</p>`,
        'ditto_delete_issue',{publication:id,issue:folder},folder,()=>{
          issueTabs.delete(workspace+':'+folder);
          publications.set(workspace,id);
          reload(null);
        });
    }
    function deletePublication(id){
      const publication=by(board.publications,id);
      if(folder||!publication||!enabled())return;
      const issues=board.issues.filter(i=>i.publication===id).map(i=>i.folder).sort();
      confirmDeletion('publication',publication.name,`
        <p>This permanently deletes <strong>${h(publication.name)}</strong> and its settings.${issues.length?' It also removes these '+issues.length+' issue'+(issues.length===1?'':'s')+', including layouts, placements, drafts and scheduled issue reminders.':''}</p>
        ${issues.length?`<ul style="max-height:24vh;overflow:auto;overflow-wrap:anywhere">${issues.map(i=>`<li>${h(summary(i)?.name||i)}</li>`).join('')}</ul>`:''}
        `,'ditto_delete_publication',{publication:id,issues},id,()=>{
          publications.delete(workspace);
          for(const i of issues)issueTabs.delete(workspace+':'+i);
          reload();
        });
    }
    function confirmDeletion(kind,name,body,method,args,targetId,done){
      const form=modal('Delete '+kind+'?',body+`
        <p>Clients, Ad Library and Publication Library files, and proofs stay available. Open proof links remain active. Folders containing other files or subfolders will be kept.</p>
        <label>Type ${h(name)} to confirm<input name="confirmation" required autocomplete="off"></label>`,
        'Permanently delete',async values=>{
          if(!host.isConnected||workspace!==org()||values.confirmation!==name)throw Error('Check the '+kind+' name and workspace.');
          const dialog=form.closest('dialog');
          dialog.oncancel=e=>e.preventDefault();
          try{
            const {data,error}=await sb.rpc(method,{workspace,action:'delete',args:{...args,name:values.confirmation}});
            if(error||data?.deleted!==targetId)throw Error(error?.message||'Refresh Publications to check the result.');
            dialog.close();
            if(workspace===org())done();
          }finally{dialog.oncancel=null}
        });
      const submit=form.querySelector('button.st-primary');
      submit.style.background='#a12b20';submit.style.color='white';submit.disabled=true;
      form.elements.confirmation.oninput=()=>{submit.disabled=form.elements.confirmation.value!==name};
    }
    function shelf(){
      const root=host.querySelector('[data-shelf]'),section=host.querySelector('.il-section');
      host.parentElement.querySelector(':scope > .st-bar').hidden=true;
      const rows=[...host.parentElement.querySelectorAll('[data-st=folder][data-id]:not([data-id=""])')].filter(el=>el.closest('.st-row'));
      const current=by(board.publications,publications.get(workspace));
      const all=publications.get(workspace)==='all';
      const groups=board.publications.map(p=>{
        const issues=rows.filter(el=>board.issues.some(i=>i.folder===el.dataset.id&&i.publication===p.id));
        const first=issues.find(el=>stage(el.dataset.id)!=='Published')||issues[0],info=summary(first?.dataset.id);
        const cover=info?.cover||'';
        return `<article class="pub-card"><div class="pub-cover">${cover?`<img alt="" src="${h(cover)}">`:`<b>${h(p.name)}</b>`}</div>
          <div><small>${issues.length} issue${issues.length===1?'':'s'}</small><h3>${h(p.name)}</h3>
          ${first?`<p>${h(first.textContent.trim())}</p><p>${deadline(info?.deadline)}</p>${progress(info)}`:'<p>Ready for your first issue.</p>'}
          <div class="st-buttons">${first&&stage(first.dataset.id)!=='Published'?'<button type="button" class="st-primary" data-continue="'+h(first.dataset.id)+'">Continue issue</button>':''}${btn('browse','View issues',p.id,!first)}${btn('preferences','Settings',p.id)}</div></div></article>`;
      });
      root.innerHTML=current||all?`<div class="st-bar">${btn('browse','← Publications')}<h3 class="st-grow">${current?h(current.name):'All issues & folders'}</h3>
        ${current?btn('preferences','Settings',current.id):'<button type="button" data-st="new-folder" data-id="">New folder</button>'}
        ${board.publications.length?btn('issue','New issue',current?.id||'',true):''}</div>`:
        `<div class="pub-shelf">${groups.join('')||'<p>Create your first publication to get started.</p>'}</div>
        <div class="st-buttons">${btn('new','New publication','',!groups.length)}${btn('browse','All issues & folders','all')}${groups.length?btn('issue','New issue','',true):''}</div>`;
      for(const b of root.querySelectorAll('[data-continue]'))b.onclick=()=>rows.find(el=>el.dataset.id===b.dataset.continue)?.click();
      const actions=root.querySelector(':scope > .st-buttons');
      if(actions)root.prepend(actions);
      let shown=0;
      for(const el of rows){
        const item=board.issues.find(i=>i.folder===el.dataset.id),row=el.closest('.st-row');
        row.hidden=!(all||(current&&item?.publication===current.id)||(!current&&!item));
        if(!row.hidden)shown++;
        row.draggable=all;row.querySelectorAll('.il-controls').forEach(c=>c.hidden=!all);
        if(!row.querySelector('.pub-status')&&item){
          const info=summary(item.folder),box=document.createElement('div');box.className='pub-status';
          row.querySelector('small:not([data-issue-label])')?.remove();
          box.innerHTML=`<b>${h(stage(item.folder))}</b> ${progress(info)}`;row.append(box);
        }
      }
      if(current&&!shown)root.insertAdjacentHTML('beforeend','<p>No issues yet. Select New issue to get started.</p>');
      if(section){
        section.hidden=!shown;
        section.querySelectorAll(':scope > small').forEach(el=>el.hidden=!all);
      }
    }
    function newIssue(id,due){
      let request=0,source,selected=new Set(),mode='',loading=false;
      const form=modal('New issue',nameField()+select('publication','Publication',board.publications,id||publications.get(workspace))+due+
        '<small>New issues use the publication’s default sizes and settings.</small><div data-carry></div>','Save',async values=>{
        const args={publication:values.publication,name:values.name,deadline:values.deadline||null};
        if(loading||!mode)throw Error('Choose whether to bring in ads and fill pages or start blank.');
        if(mode==='blank')return save('issue',args);
        if(!selected.size)throw Error('Select at least one ad or start blank.');
        const dialog=form.closest('dialog');
        dialog.oncancel=e=>e.preventDefault();
        form.inert=true;submit.textContent='Creating issue…';
        let result;
        try{result=await start(args.publication,{...args,source:source.id,selected:[...selected]})}
        finally{form.inert=false;dialog.oncancel=null;submit.textContent='Save'}
        publications.set(workspace,args.publication);
        form.closest('dialog').close();reload(result);
      });
      const box=form.querySelector('[data-carry]'),publication=form.elements.publication,submit=form.querySelector('button:not([type])');
      const error=form.querySelector('[role=alert]');
      async function start(publication_id,options=null){
        if(workspace!==org())throw Error('Workspace changed.');
        const {data,error}=await sb.rpc('ditto_issue_start',{workspace,publication_id,options});
        if(error||workspace!==org())throw Error(error?.code==='23505'?'That issue name is already in use.':error?.message||'Workspace changed.');
        return data;
      }
      function choose(issues){
        source=issues.find(x=>x.ads.length)||issues[0];mode='';selected.clear();
        if(!source){mode='blank';box.innerHTML='<p>This is the first issue of this publication.</p>';return}
        box.innerHTML=`<div class="st-stack"><strong>Bring ads and fill pages over from a previous issue?</strong>
          ${select('previous','Source issue',issues,source.id)}
          <div class="st-buttons"><button type="button" data-copy-ads></button><button type="button" data-blank>Start blank</button></div>
          <div data-checklist></div></div>`;
        const from=box.querySelector('select'),copy=box.querySelector('[data-copy-ads]'),blank=box.querySelector('[data-blank]'),list=box.querySelector('[data-checklist]');
        function paint(){
          error.textContent='';
          const fills=source.ads.filter(a=>a.fill).length;
          copy.textContent=fills?'Choose pages ('+(source.ads.length-fills)+' ads · '+fills+' fill pages)':'Choose ads ('+source.ads.length+')';
          copy.disabled=!source.ads.length;
          blank.classList.toggle('st-primary',mode==='blank');copy.classList.toggle('st-primary',mode==='copy');
          if(mode!=='copy'){
            list.innerHTML=mode==='blank'?'<small>No pages will be copied.</small>':!source.ads.length?'<p>No eligible ads or fill pages here. Choose another issue or start blank.</p>':'';
            return;
          }
          selected=new Set(source.ads.map(a=>a.key));
          list.innerHTML=`<p>Uncheck anything to leave out. Proofs start a new review. Matching placements carry over as drafts. Unplaced proofs stay in Proofing. No emails are sent.</p>
            ${source.ads.some(a=>!a.review&&!a.fill)?'<p>Library ads without a proof reuse their approved file.</p>':''}
            ${fills?'<div class="st-buttons"><button type="button" data-fill-toggle></button><small>Review dates and seasonal content on fill pages.</small></div>':''}
            <div class="st-bar"><strong data-total aria-live="polite"></strong><button type="button" data-visible hidden></button><button type="button" data-toggle></button></div>
            <input style="width:100%" type="search" aria-label="Find ad" placeholder="Find an advertiser, ad or fill page">
            <div style="max-height:32vh;overflow:auto;margin-top:8px">${source.ads.map((a,n)=>`<label class="st-row" style="flex-wrap:nowrap;overflow-wrap:anywhere">
              <input style="width:auto;flex:none" type="checkbox" checked data-row="${n}"><span><strong class="${a.fill?'il-fill-badge':''}">${h(a.client)}</strong><br><small>${h(a.name)} · ${h(a.format)}${a.review&&!a.placed?' · Proof only':''}</small></span></label>`).join('')}</div>`;
          const toggle=list.querySelector('[data-toggle]'),checks=[...list.querySelectorAll('[data-row]')];
          const fillToggle=list.querySelector('[data-fill-toggle]'),fillChecks=checks.filter(c=>source.ads[c.dataset.row].fill);
          const visible=list.querySelector('[data-visible]');
          const matches=()=>checks.filter(c=>c.parentElement.style.display!=='none');
          visible.onclick=()=>{
            const rows=matches(),include=rows.some(c=>!c.checked);
            for(const c of rows){c.checked=include;c.onchange()}
          };
          if(fillToggle)fillToggle.onclick=()=>{
            const include=fillChecks.some(c=>!c.checked);
            for(const c of fillChecks){c.checked=include;c.onchange()}
          };
          function count(){
            if(fillToggle)fillToggle.textContent=fillChecks.every(c=>c.checked)?'Deselect fill pages':'Select all fill pages';
            list.querySelector('[data-total]').textContent=selected.size+' of '+checks.length+' selected';
            const rows=matches(),filtered=rows.length!==checks.length;
            visible.hidden=!filtered;visible.disabled=!rows.length;
            visible.textContent=(rows.every(c=>c.checked)?'Clear ':'Select ')+rows.length+' visible';
            if(fillToggle)fillToggle.hidden=filtered;
            if(filtered)list.querySelector('[data-total]').textContent+=' · '+(selected.size-rows.filter(c=>c.checked).length)+' outside search';
            toggle.textContent=(selected.size===checks.length?'Clear all':'Select all')+(filtered?' '+checks.length:'');
            error.textContent='';
          }
          toggle.onclick=()=>{
            const all=selected.size!==checks.length;
            checks.forEach(c=>c.checked=all);selected=all?new Set(source.ads.map(a=>a.key)):new Set();count();
          };
          for(const c of checks)c.onchange=()=>{const key=source.ads[c.dataset.row].key;c.checked?selected.add(key):selected.delete(key);count()};
          list.querySelector('input[type=search]').oninput=e=>{checks.forEach(c=>{
            c.parentElement.style.display=c.parentElement.textContent.toLowerCase().includes(e.target.value.trim().toLowerCase())?'':'none';
          });count()};
          count();
        }
        from.onchange=()=>{source=by(issues,from.value);mode='';paint()};
        copy.onclick=()=>{if(mode!=='copy'){mode='copy';paint()}};
        blank.onclick=()=>{mode='blank';paint()};paint();
      }
      async function load(){
        const seq=++request;
        error.textContent='';mode='';loading=false;submit.disabled=false;
        if(!board.issues.some(i=>i.publication===publication.value)){choose([]);return}
        loading=true;submit.disabled=true;box.textContent='Checking previous issues…';
        try{
          const issues=await start(publication.value);
          if(seq===request&&form.isConnected)choose(issues);
        }catch{
          if(seq!==request)return;
          box.innerHTML='<p>Could not load previous ads.</p><div class="st-buttons"><button type="button">Retry</button><button type="button">Start blank</button></div>';
          box.querySelector('button').onclick=load;
          box.querySelector('button:last-child').onclick=()=>{mode='blank';box.textContent='No pages will be copied.';error.textContent=''};
        }finally{if(seq===request){loading=false;submit.disabled=false}}
      }
      publication.onchange=load;load();
    }
    async function click(e){
      const button=e.target.closest('[data-mag]');if(!button||button.disabled||d?.querySelector('form')?.busy)return;
      const {mag:act,key:id}=button.dataset;
      button.disabled=true;
      try{
        const s=by(board.sizes,id),b=by(board.bookings,id);
        const due=`<label>Artwork deadline<input type="date" name="deadline" value="${issue?.deadline||''}"></label>`;
        if(act==='browse'){publications.set(workspace,id);shelf()}
        if(act==='preferences')preferences(id);
        if(act==='delete-issue')deleteIssue(id);
        if(act==='delete-publication')deletePublication(id);
        if(act==='close')d.close();
        if(act==='refresh')reload();
        if(act==='draft'&&b?.draft){
          const {data,error}=await sb.rpc('issue_drafts',{workspace,issue:folder,placement:id});
          if(error||!data?.[id]||workspace!==org())throw Error('Proof unavailable. Refresh this issue.');
          const link=document.createElement('a');
          const blob=new Blob([Uint8Array.from(atob(data[id]),c=>c.charCodeAt(0))],{type:'image/jpeg'});
          link.href=URL.createObjectURL(blob);link.download=b.draft.filename;link.click();
          setTimeout(()=>URL.revokeObjectURL(link.href),60000);
        }

        if(act==='new')modal('New publication',nameField(),'Create publication',a=>save('publication',a));
        if(act==='issue'&&!folder)return newIssue(id,due);
        if(act==='issue'||act==='deadline')modal(act==='deadline'?'Artwork deadline':folder?'Set up issue':'New issue',
          (act==='issue'?(folder?'':nameField())+select('publication','Publication',board.publications,id||publications.get(workspace))+'<p>Default placements will be copied into this issue.</p>':'')+due,'Save',a=>save(act,{publication:pub,...a,folder:folder||null,deadline:a.deadline||null}));
        if(act==='size'||act==='custom'){
          const fields=[['width','Trim width (in)',.0001,200],['height','Trim height (in)',.0001,200],['bleed','Bleed per side (in)',0,5],['capacity','Placements',1,100000]];
          modal(folder?'Issue placement':'Publication default',nameField(s?.name)+'<div class="mag-grid">'+fields.map(([k,label,min,max])=>`<label>${label}<input required type="number" name="${k}" step="${k==='capacity'?1:'any'}" min="${min}" max="${max}" value="${s?.[k]??(min>=.001||!min?min:'')}"></label>`).join('')+'</div>','Save size',a=>save('size',{...a,spec:s?.id,folder:folder||null,publication:s?.publication||id}));
        }
        if(act==='remove'&&confirm('Remove this size?'))await save('remove',{spec:id,publication:s.publication,folder:s.folder});
        if(act==='release'&&confirm(b?.draft?'Release this placement and remove its draft preview?':'Release this placement? The original ad will stay in its library.'))await save('release',{booking:id,previous:b.ad});
        if(act==='assign'){
          const choices=board.clients.filter(c=>c.id!==workspace);
          modal('Assign '+s.name,choices.length?select('client','Advertiser',choices)+'<p>The client can submit artwork from their Ditto dashboard.</p>':'<p>Add an advertiser in Clients first.</p>',choices.length?'Assign':'',a=>save('reserve',{spec:id,...a}));
        }
        if(act==='add'){
          const open=sizes(pub,folder).filter(x=>x.reserved<x.capacity);
          if(organizer){
            await organizer.browse(open.length?'<h3>Fill an open placement</h3>'+select('spec','Ad placement',open)+'<div class="st-buttons">'+btn('choose','Client approved ads')+btn('own','Magazine pages')+'</div>':'');
            return;
          }
          throw Error('Unable to load issue files. Refresh to try again.');
        }
        if(['pick','replace','choose','own','shared'].includes(act)){
          booking=b;slot=b?.size||s||by(board.sizes,d?.querySelector('[name=spec]')?.value);
          customer=b?.client||(clientMode||act==='own'?workspace:board.clients.find(c=>c.id!==workspace)?.id||workspace);
          if(act==='choose'&&board.clients.length===1)modal('Client approved ads','<p>Connect an advertiser in Clients first. Their admin can then share approved ads here.</p>');
          else await picker();
        }
        if(act==='compose'&&clientMode)compose();
        if(act==='compose'&&!clientMode)await mediaLibrary.upload({publication:true,after:async()=>reload()});
        if(act==='place'&&(check(by(ads,id).info,slot).startsWith('Ready')||confirm('This ad needs review. Add it with a warning?')))await save('place',{previous:booking?.ad,booking:booking?.id,spec:slot.id,ad:id,client:customer});
        if(act==='withdraw'&&confirm('Withdraw this ad from all placements for this publisher?'))await save('withdraw',{ad:id});
        if(act==='download'){
          const bytes=await call('download',{ad:b.ad});if(!bytes)throw Error('Artwork unavailable');
          const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([Uint8Array.from(atob(bytes),x=>x.charCodeAt(0))],{type:'application/octet-stream'}));
          link.download=b.art.filename;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),60000);
        }
      }catch(e){fail(e)}finally{button.disabled=false}
    }
    async function picker(){
      const form=modal(slot?'Add artwork':'Approved ads',
        (slot?`<p>${h(slot.name)} · ${dims(slot)}</p>`:'')+
        (!booking&&!clientMode?select('client','Advertiser or own workspace',board.clients,customer):'')+
        '<div data-list></div>');
      const box=form.querySelector('[data-list]');
      async function load(){
        const seq=++run,owner=customer===workspace;
        box.textContent='Loading approved ads…';
        try{
          const result=await call('ads',{client:customer});
          if(seq!==run||!box.isConnected)return;
          ads=result;
          box.innerHTML=(owner?btn('compose',clientMode?'Approve new ad':'Upload magazine page'):'')+
            (ads.map(a=>`<div class="st-row">${thumb(a)}<div class="st-grow"><strong>${h(a.name)}</strong>
              <p>${h(a.filename)} · approved ${h(a.approved.slice(0,10))}${a.expires?' · expires '+h(a.expires):''}</p>
              <p>${h(a.info.w)} × ${h(a.info.h)} ${a.info.pdf?'in':'px'}${a.used?' · used in '+h(a.used):''}</p>
              ${slot?verdict(a,slot):a.expired?'<p>Expired</p>':''}</div>
              ${slot&&!a.expired?btn('place','Use ad',a.id):''}${owner?btn('withdraw','Withdraw',a.id):''}</div>`).join('')||'<p>No approved ads shared yet.</p>');
        }catch(e){box.textContent=e.message}
      }
      if(form.elements.client)form.elements.client.onchange=e=>{customer=e.target.value;load()};
      await load();
    }
    function compose(){
      const choices=[{id:'upload',name:'Upload a file'},...(slot?[{id:'design',name:'Create a text ad'}]:[])];
      let prepared,seq=0;
      const form=modal(clientMode?'Approve for '+partner.name:'Add artwork',
        (slot?`<p>${h(slot.name)} · ${dims(slot)} · supply ${+total(slot,'width').toFixed(4)} × ${+total(slot,'height').toFixed(4)} in including bleed.</p>`:'')+
        select('source','Artwork source',choices)+
        '<label data-upload>Single page PDF, PNG or JPEG · up to 25 MB<input type="file" accept=".pdf,.png,.jpg,.jpeg"></label>'+
        '<div data-design hidden><label>Headline<input name="headline" maxlength="70"></label><label>Second line<input name="line" maxlength="100"></label><div class="mag-grid"><label>Background<input type="color" name="bg" value="#153f34"></label><label>Text<input type="color" name="ink" value="#ffffff"></label></div><button type="button" data-build>Preview design</button></div>'+
        '<div data-preview></div>'+nameField()+'<label>Last valid day (optional)<input type="date" name="expires"></label>'+
        '<label class="st-row"><input type="checkbox" required name="confirm">I approve this exact file for use by '+h(partner?.name||state.organization.name)+', including reuse in other issues.</label>',
        slot?'Approve and add':'Approve and share',async a=>{
          if(!prepared)throw Error('Preview the artwork first.');
          await save('approve',{...prepared,name:a.name,expires:a.expires||null,previous:booking?.ad,booking:booking?.id,spec:slot?.id});
        });
      const box=form.querySelector('[data-preview]'),source=form.elements.source,file=form.querySelector('[type=file]'),submit=form.querySelector('button.st-primary');
      function reset(){
        seq++;prepared=null;submit.disabled=true;box.replaceChildren();form.elements.confirm.checked=false;
        form.querySelector('[role=alert]').textContent='';
      }
      async function prepare(){
        reset();const job=seq;
        try{
          box.textContent='Checking artwork…';
          const blob=source.value==='design'?await design(form,slot):file.files[0];
          if(!blob){box.textContent='';return}
          const filename=blob.name;
          if(!/\.(pdf|jpe?g|png)$/i.test(filename)||blob.size>26214400)throw Error('Choose a PDF, PNG or JPEG up to 25 MB.');
          const data=await inspect(blob,filename);
          if(job!==seq||!form.isConnected)return;
          prepared=data;form.elements.namedItem('name').value=(filename.replace(/\.[^.]+$/,'')).slice(0,100);
          box.innerHTML=`<img class="mag-preview" alt="Artwork preview" src="${data.thumb}"><p>${data.info.w} × ${data.info.h} ${data.info.pdf?'in':'px'}</p>${slot?verdict(data,slot):''}`;
          submit.disabled=false;
        }catch(e){if(job===seq){box.textContent='';fail(e)}}
      }
      source.onchange=()=>{
        reset();form.querySelector('[data-upload]').hidden=source.value!=='upload';
        form.querySelector('[data-design]').hidden=source.value!=='design';
        if(source.value!=='design')prepare();
      };
      form.querySelector('[data-design]').oninput=reset;
      form.querySelector('[data-build]').onclick=prepare;file.onchange=prepare;reset();
    }
    host.onclick=click;
    async function showAdvertisers(root,proofing=false,wanted=''){
      const token=Symbol();root.loadToken=token;
      root.textContent='Loading advertisers…';
      try{
        const {data,error}=await sb.rpc('ditto_media',{workspace,action:'list',args:{}});
        if(error)throw error;
        if(!root.isConnected||workspace!==org())return;
        if(root.loadToken!==token)return;
        const ids=new Set(board.bookings.map(b=>b.ad).filter(Boolean));
        for(const key of organizer?.sequence()||[])if(key.startsWith('ad:'))ids.add(key.slice(3));
        const ads=data.items.filter(a=>a.publisher===workspace&&a.client!==workspace);
        const matches=a=>ids.has(a.id)||a.info?.sourceIssue===folder;
        const families=new Set(ads.filter(matches).map(a=>a.proof).filter(Boolean));
        const entries=ads.filter(a=>matches(a)||families.has(a.proof))
          .filter(a=>!a.proof||a.latest||!ads.some(x=>x.proof===a.proof&&x.latest))
          .map(a=>({version:a.version,eligible:proofing&&a.latest&&a.category==='Advertisement'&&a.status==='Awaiting review'&&a.canReview&&!!a.proof,name:a.clientName,title:a.name,status:a.status==='Review expired'?'Expired':a.status,proof:a.canReview&&studio.on('proofs')?a.proof:null,client:a.client}));
        for(const b of board.bookings){
          if(b.client===workspace&&/^fill page\b/i.test(b.draft?.name||b.art?.name||''))continue;
          if(b.ad&&ads.some(a=>a.id===b.ad))continue;
          if(b.draft&&entries.some(a=>a.client===b.client))continue;
          entries.push({name:clients(b.client),title:b.art?.name||b.draft?.name||b.size?.name||'Placement',status:b.art?'Placed':b.draft?'Draft':b.ad?'Withdrawn':'Awaiting artwork'});
        }
        entries.sort((a,b)=>String(a.name).localeCompare(String(b.name)));
        if(proofing)for(let i=entries.length-1;i>=0;i--)if(!entries[i].proof)entries.splice(i,1);
        const statuses=[...new Set(entries.map(a=>a.status))];
        root.innerHTML='<div class="st-bar"><input class="st-grow" type="search" aria-label="Find advertiser" placeholder="Find advertiser or ad"><select aria-label="Approval status"><option value="">All statuses</option>'+
          statuses.map(s=>`<option value="${h(s)}">${h(s)} (${entries.filter(a=>a.status===s).length})</option>`).join('')+'</select></div><div data-ad-list></div>';
        const search=root.querySelector('input'),filter=root.querySelector('select');
        const bulk=document.createElement('div');
        root.querySelector('[data-ad-list]').before(bulk);
        let pending=[];
        function confirmAds(chosen){
          const count=chosen.length;
          if(!count)return;
          const title=count===1?'1 ad':count+' ads';
          const form=modal('Manually approve '+title,`
            <p>One approval record will be added to each proof. Use separate batches for different approvers.</p>
            <div style="max-height:25vh;overflow:auto;overflow-wrap:anywhere" tabindex="0">${chosen.map(a=>`<div class="st-row"><div><strong>${h(a.name)}</strong><p>${h(a.title)} · Version ${h(a.version)}</p></div></div>`).join('')}</div>
            ${studio.manualFields()}
            <p>Review links will close and future reminders will stop. No emails will be sent.</p>
            <label class="st-row"><input type="checkbox" required name="confirm" value="yes"><span class="st-grow">I confirm every version listed above is approved for production.</span></label>`,
            'Approve '+title,async fields=>{
              if(workspace!==org()||!root.isConnected||root.loadToken!==token)throw Error('Issue changed. Reopen Proofing.');
              const items=chosen.map(({proof,version})=>({proof,version}));
              const {data,error}=await sb.rpc('ditto_issue_approve',{workspace,action:'approve_selected',args:{...fields,issue:folder,items}});
              if(error)throw Error(error.message+' Refresh Proofing before retrying.');
              if(data?.approved!==count)throw Error('Check Proofing to verify the result.');
              form.closest('dialog').close();
              if(workspace===org()&&root.isConnected&&root.loadToken===token)reload();
            });
          form.closest('dialog').oncancel=e=>{if(form.busy)e.preventDefault()};
        }
        function paint(){
          const list=entries.filter(a=>(!filter.value||a.status===filter.value)&&(a.name+' '+a.title).toLowerCase().includes(search.value.trim().toLowerCase()));
          pending=list.filter(a=>a.eligible);
          bulk.innerHTML=pending.length?`<div class="st-bar"><label class="st-row"><input type="checkbox" data-all-pending>Select all visible pending ads (${pending.length})</label>
            <button class="st-primary" type="button" disabled data-bulk>Manually approve (0)</button></div>`:'';
          root.querySelector('[data-ad-list]').innerHTML=list.map(a=>`<div class="st-row">${a.eligible?`<input type="checkbox" data-pending aria-label="Select ${h(a.name)} · ${h(a.title)} · Version ${h(a.version)}">`:''}<div class="st-grow"><strong>${h(a.name)}</strong><p>${h(a.title)}${a.eligible?' · Version '+h(a.version):''}</p></div>
            <span class="st-state" data-status="${h(a.status)}">${h(a.status)}</span>
            ${a.proof?`<button type="button" data-issue-proof="${h(a.proof)}">Open proof</button>${proofing&&a.status==='Awaiting review'?`<button type="button" data-compose-proof="${h(a.proof)}">Email proof</button>`:''}`:''}</div>`).join('')||'<p>No matching ads for this issue.</p>';
          if(!pending.length)return;
          const all=bulk.querySelector('input'),button=bulk.querySelector('button');
          const boxes=[...root.querySelectorAll('[data-pending]')];
          const selected=()=>pending.filter((a,i)=>boxes[i].checked);
          const update=()=>{
            const n=selected().length;
            all.checked=n===pending.length;all.indeterminate=n>0&&!all.checked;
            button.disabled=!n;button.textContent='Manually approve ('+n+')';
          };
          all.onchange=()=>{for(const b of boxes)b.checked=all.checked;update()};
          for(const b of boxes)b.onchange=update;
          button.onclick=()=>confirmAds(selected());
        }
        root.onclick=async e=>{
          const id=e.target.dataset.issueProof;
          if(id)studio.openProof(id,folder);
          const proof=e.target.dataset.composeProof;
          if(!proof)return;
          try{
            const {data,error}=await sb.rpc('ditto_workspace',{workspace,action:'list',args:{}});
            if(error)throw error;
            if(!root.isConnected||workspace!==org())return;
            const v=data.find(x=>x.id===proof);
            if(!v?.token||v.status!=='Awaiting review')throw Error('Refresh to check the latest proof.');
            await approvalMail.open(v,folder);
          }catch(err){fail(err)}
        };
        if(wanted){
          if(!statuses.includes(wanted))filter.add(new Option(wanted+' (0)',wanted));
          filter.value=wanted;
        }
        search.oninput=filter.onchange=paint;paint();
      }catch{root.textContent='Could not load ads. Choose Advertisers to retry.'}
    }
    function issueViews(){
      if(clientMode||nested)return;
      if(!folder){shelf();return}
      if(!issue)return;
      publications.set(workspace,pub);
      const bar=host.parentElement.querySelector(':scope > .st-bar');
      const menu=document.createElement('details');
      menu.className='pub-actions';menu.innerHTML='<summary>More actions</summary>';
      for(const el of bar.querySelectorAll('[data-st=rename],[data-st=new-folder]'))menu.append(el);
      bar.querySelector('.st-buttons').append(menu);
      const nav=document.createElement('div'),ads=document.createElement('div'),overview=document.createElement('div');
      nav.className='st-buttons issue-switch';
      const labels=['Overview','Layout','Advertisers',...(studio.on('proofs')?['Proofing']:[])];
      nav.innerHTML=labels.map(x=>`<button type="button">${x}</button>`).join('');
      const grid=host.querySelector('.il-section'),placements=host.querySelector('[data-placements]');
      const info=summary(folder),cfg={...prefs[pub],...prefs[folder]},due=issue.deadline&&new Date(issue.deadline+'T23:59:59')-Date.now()<=Number(cfg.lead??3)*86400000;
      const counts=info?.counts||{};
      overview.innerHTML=`<div class="pub-overview">
        <article><small>Artwork</small><h3 data-page-count>${organizer?.pageCount?.()??info?.pages??'—'} pages</h3>${progress(info)}</article>
        <article><small>Outstanding</small><h3>${counts['Awaiting review']||0} awaiting review</h3><p>${counts['Changes requested']||0} changes requested · ${info?.missing||0} missing files · ${counts.Expired||0} expired</p></article>
        <article><small>Schedule</small><h3>${deadline(issue.deadline)}</h3><p>${cfg.print?'Print '+h(cfg.print):'No print date'}</p>
        ${due&&counts['Awaiting review']?'Review reminders due':''}</article></div>
        ${cfg.width&&cfg.height?`<p>Page trim ${h(cfg.width)} × ${h(cfg.height)} in · Margin ${h(cfg.margin||'—')} in · Bleed ${h(cfg.bleed||'—')} in</p>`:''}
        ${btn('refresh','Refresh')}`;
      const buttons=[...nav.children];
      const check=document.createElement('aside');
      check.className='st-panel';
      const gaps=organizer?.vacancies?.();
      const unresolved=Object.entries(counts).reduce((total,[key,n])=>key==='Approved'?total:total+Number(n),0);
      check.innerHTML='<strong>Final check</strong><p><span data-gaps>'+(gaps==null?'Layout unavailable':gaps+(gaps===1?' empty slot':' empty slots'))+'</span> · '+(info?.missing??'Unknown')+' missing files'+(studio.on('proofs')?' · '+(info?unresolved:'Unknown')+(unresolved===1?' unresolved proof':' unresolved proofs'):'')+'</p><small>Check page order, trim and bleed before printing. Unlinked artwork needs a separate review.</small>';
      overview.append(check);
      const guide=document.createElement('small');
      guide.textContent='Choose pages → Arrange in Layout → '+(studio.on('proofs')?'Confirm proofs → ':'')+'Final check in Overview';
      overview.prepend(guide);
      const missing=board.bookings.filter(b=>!b.ad&&!b.draft);
      const required=document.createElement('div');
      if(target==='missing')required.innerHTML='<div class="st-bar"><h3>Missing artwork</h3><button type="button">Show all placements</button></div>'+(missing.map(book).join('')||'<p>No artwork missing.</p>');
      if(target==='missing')required.querySelector('button').onclick=()=>select(2);
      placements.before(required);
      function select(i,task=''){
        issueTabs.set(workspace+":"+folder,i);
        buttons.forEach((b,n)=>b.setAttribute('aria-pressed',String(i===n)));
        if(grid)grid.hidden=i!==1;
        required.hidden=task!=='missing';if(required.hidden)required.replaceChildren();
        overview.hidden=i!==0;placements.hidden=i!==2||!required.hidden;ads.hidden=i<2||!required.hidden;
        if(!ads.hidden)showAdvertisers(ads,i===3,dashStatus[task]||'');
      }
      buttons.forEach((b,i)=>b.onclick=()=>select(i));
      buttons[1].disabled=!grid;
      host.prepend(host.querySelector(':scope > .st-bar'),nav,overview,ads);
      const tab=issueTabs.get(workspace+':'+folder)??(grid&&organizer.sequence().length?1:0);
      const destination=({issues:0,layouts:1,published:1,deadlines:0,printDates:0,missing:2})[target]??(dashStatus[target]?3:tab);
      select(buttons[destination]&&!buttons[destination].disabled?destination:0,target);
    }
    function labelIssues(){
      if(clientMode||folder)return;
      for(const link of host.parentElement.querySelectorAll('[data-st="folder"]')){
        const item=board.issues.find(i=>i.folder===link.dataset.id);
        if(!item)continue;
        const caption=document.createElement('small');
        caption.textContent=deadline(item.deadline);
        caption.dataset.issueLabel=caption.textContent;
        link.closest('.st-row').insertBefore(caption,link.nextSibling);
      }
    }
    try{
      const [response,details]=await Promise.all([call('board',{folder:folder||null}),clientMode||nested?null:desk({issue:folder||null}).catch(()=>null)]);
      board=response;summaries=details?.issues||[];prefs=details?.preferences||{};
      if(!details&&!clientMode&&!nested)host.dataset.noPreferences='true';
      if(!clientMode&&folder&&board.issues.some(i=>i.folder===folder&&i.has_drafts)){
        const {data,error}=await sb.rpc('issue_drafts',{workspace,issue:folder});
        if(error||workspace!==org())throw Error('Could not load the issue proof. Refresh to retry.');
        for(const b of board.bookings)if(!b.ad&&data[b.id])b.draft=data[b.id];
      }
      if(host.isConnected){
        host.innerHTML=draw()+'<p role="alert"></p>';
        labelIssues();
        if(!clientMode&&typeof issueLayout!=='undefined'){
          try{organizer=await issueLayout.mount({host,workspace,folder,board,modal,call,fail,btn})}
          catch(e){fail(e)}
        }
        issueViews();
      }
    }catch(e){
      host.innerHTML='<p role="alert">'+h(e.message)+'</p>'+btn('refresh','Retry')+(folder||clientMode?'':'<button type="button" data-st="new-folder" data-id="">New folder</button>');
    }finally{if(add)add.disabled=false}
  }
  async function design(form,s){
    const {headline,line,bg,ink}=Object.fromEntries(new FormData(form));
    if(!headline.trim())throw Error('Add a headline.');
    const w=Math.ceil(total(s,'width')*300),t=Math.ceil(total(s,'height')*300);
    if(w*t>24000000||Math.max(w,t)>15000)throw Error('Upload artwork for this large format.');
    const c=document.createElement('canvas');c.width=w;c.height=t;
    const g=c.getContext('2d');g.fillStyle=bg;g.fillRect(0,0,w,t);g.fillStyle=ink;g.textAlign='center';g.textBaseline='middle';
    g.font='bold '+s.height*52+'px sans-serif';g.fillText(headline,w/2,t/2-(line?s.height*21:0),s.width*260);
    g.font=s.height*25+'px sans-serif';g.fillText(line,w/2,t/2+s.height*29,s.width*260);
    return new File([await new Promise(resolve=>c.toBlob(resolve))],'Advertisement.png',{type:'image/png'});
  }
  // Measure image transforms in PDF user space. Flag unsupported image groups
  // for manual review instead of treating an unknown resolution as sufficient.
  async function pdfDetails(page,lib,blob){
    const ops=await page.getOperatorList(),O=lib.OPS,stack=[];
    let matrix=new DOMMatrix(),ppi=null,manual=false;
    function transform(m){matrix=matrix.multiply(new DOMMatrix(Array.from(m)))}
    for(let i=0;i<ops.fnArray.length;i++){
      const op=ops.fnArray[i],a=ops.argsArray[i];
      if(op===O.save||op===O.paintFormXObjectBegin){
        stack.push(matrix);
        if(op===O.paintFormXObjectBegin&&a[0])transform(a[0]);
      }else if(op===O.restore||op===O.paintFormXObjectEnd){
        matrix=stack.pop()||new DOMMatrix();
      }else if(op===O.transform)transform(a);
      else if(op===O.paintImageXObject||op===O.paintInlineImageXObject){
        const [w,t]=op===O.paintImageXObject?[a[1],a[2]]:[a[0].width,a[0].height];
        const value=72/page.userUnit*Math.min(w/Math.hypot(matrix.a,matrix.b),t/Math.hypot(matrix.c,matrix.d));
        if(Number.isFinite(value))ppi=Math.min(ppi??Infinity,Math.round(value));
        else manual=true;
      }else if([O.paintImageXObjectRepeat,O.paintInlineImageXObjectGroup,O.paintImageMaskXObject,O.paintImageMaskXObjectGroup,O.paintImageMaskXObjectRepeat].includes(op))manual=true;
    }
    let edges=null;
    try{
      if(!window.PDFLib)await new Promise((resolve,reject)=>{
        const script=document.createElement('script');
        script.src='https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js';
        script.onload=resolve;script.onerror=reject;document.head.append(script);
      });
      const doc=await PDFLib.PDFDocument.load(await blob.arrayBuffer()),p=doc.getPage(0);
      if(p.node.has(PDFLib.PDFName.of('TrimBox'))){
        const t=p.getTrimBox(),b=p.getBleedBox(),[x,y,r,u]=page.view;
        edges=[t.x-Math.max(x,b.x),t.y-Math.max(y,b.y),Math.min(r,b.x+b.width)-t.x-t.width,Math.min(u,b.y+b.height)-t.y-t.height].map(n=>+(n*page.userUnit/72).toFixed(4));
      }
    }catch{manual=true}
    return {ppi,manual,edges};
  }
  async function inspect(blob,filename,proof=false){
    const pdf=/\.pdf$/i.test(filename);
    let info;
    if(pdf){
      const lib=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@5.6.205/build/pdf.min.mjs');
      lib.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@5.6.205/build/pdf.worker.min.mjs';
      const task=lib.getDocument({data:await blob.arrayBuffer(),isEvalSupported:false});
      try{
        const doc=await task.promise;
        if(doc.numPages!==1)throw Error('Submit a single ad page.');
        const page=await doc.getPage(1),v=page.getViewport({scale:1});
        info={...await pdfDetails(page,lib,blob),pdf,w:+(v.width/72).toFixed(4),h:+(v.height/72).toFixed(4)};
      }finally{await task.destroy()}
    }else{
      const img=await createImageBitmap(blob);info={pdf,w:img.width,h:img.height};img.close();
    }
    const source=await brandPreviews.openSource({original_filename:filename},blob);
    try{
      const c=await source.page(1,420),g=c.getContext('2d');
      g.globalCompositeOperation='destination-over';g.fillStyle='white';g.fillRect(0,0,c.width,c.height);
      const thumb=c.toDataURL('image/jpeg',.75);
      const bytes=await new Promise((resolve,reject)=>{
        const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.onerror=()=>reject(r.error);r.readAsDataURL(blob);
      });
      let preview;
      if(proof){
        const canvas=await source.page(1,1800),ctx=canvas.getContext('2d');
        ctx.globalCompositeOperation='destination-over';ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
        preview=canvas.toDataURL('image/jpeg',.9);
      }
      return {filename,thumb,bytes,info,preview};
    }finally{await source.close?.()}
  }
  return {enabled,mount,inbox,inspect};
})();
