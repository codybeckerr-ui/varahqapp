const magazine=(()=>{
  const issueTabs=new Map();
  const h=escapeHtml, org=()=>state.organization.id;
  const enabled=()=>state.isAdmin&&!state.delegatedAccess&&state.organization.specialty?.toLowerCase()==='magazine publishing';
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
  async function mount(host,folder,refresh,nested,partner){
    const workspace=org(),publisher=partner?.id||workspace,clientMode=!!partner;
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
      d?.close();const el=d=document.createElement('dialog');el.className='studio st-dialog';el.setAttribute('aria-label',title);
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
      const result=await call(act,args);d?.close();reload(act==='issue'?result:folder);
    }
    function row(s){
      const bookings=board.bookings.filter(b=>b.spec===s.id);
      const drafts=bookings.filter(b=>b.draft).length;
      return `<div class="mag-box"><div class="st-bar"><div class="st-grow"><h3>${h(s.name)}</h3><p>${dims(s)}</p></div><div class="st-buttons">${btn('size','Edit',s.id)}${!s.reserved?btn('remove','Remove',s.id):''}</div></div>
      ${s.folder?`<p>${s.capacity} total · ${s.filled} filled · ${drafts?drafts+' draft · ':''}${s.reserved-s.filled-drafts} awaiting artwork · ${s.capacity-s.reserved} open</p>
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
      if(!folder)return `<div class="st-buttons"><button type="button" data-st="new-folder" data-id="">New folder</button>${btn('new','New publication')}${board.publications.length?btn('issue','New issue','',true):''}</div>
        ${board.publications.map(p=>`<details class="mag-box"><summary>${h(p.name)} · ${sizes(p.id).length} default sizes</summary>
        <p>Changes apply to new issues only.</p>${sizes(p.id).map(row).join('')}${btn('custom','Add size',p.id)}</details>`).join('')||'<p>Create a publication, then set its default ad sizes.</p>'}<br><h3>All issues</h3>`;
      if(nested)return '<button type="button" hidden data-mag-add data-mag="add"></button>';
      issue=board.issues.find(i=>i.folder===folder);pub=issue?.publication;
      if(!issue)return `<button type="button" hidden data-mag-add data-mag="add"></button><div class="mag-box"><p>Keep existing files and add ad placements.</p>${board.publications.length?btn('issue','Set up issue'):btn('new','New publication')}</div>`;
      const list=sizes(pub,folder),sum=k=>list.reduce((n,s)=>n+s[k],0);
      return `<div class="st-bar"><div class="st-grow"><h3>${h(by(board.publications,pub).name)}</h3><p>${deadline(issue.deadline)} · ${board.bookings.some(b=>b.draft)?board.bookings.filter(b=>b.draft).length+' drafts · '+sum('filled')+' approved':sum('filled')+' of '+sum('capacity')+' filled'} · ${sum('capacity')-sum('reserved')} open</p></div>
      <div class="st-buttons">${btn('deadline','Deadline')}${btn('custom','Add size',pub)}${btn('refresh','Refresh')}<button type="button" hidden data-mag-add data-mag="add"></button></div></div>
      <div data-placements><p>Size changes apply only to this issue.</p>${list.map(row).join('')}${board.clients.length===1?'<p>Connect advertisers in Clients to assign placements and see shared ads.</p>':''}</div>`;
    }
    async function click(e){
      const button=e.target.closest('[data-mag]');if(!button||button.disabled||d?.querySelector('form')?.busy)return;
      const {mag:act,key:id}=button.dataset;
      button.disabled=true;
      try{
        const s=by(board.sizes,id),b=by(board.bookings,id);
        const due=`<label>Artwork deadline<input type="date" name="deadline" value="${issue?.deadline||''}"></label>`;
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
        if(act==='issue'||act==='deadline')modal(act==='deadline'?'Artwork deadline':folder?'Set up issue':'New issue',
          (act==='issue'?(folder?'':nameField())+select('publication','Publication',board.publications)+'<p>Default placements will be copied into this issue.</p>':'')+due,'Save',a=>save(act,{publication:pub,...a,folder:folder||null,deadline:a.deadline||null}));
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
            await organizer.browse(open.length?'<h3>Fill an open placement</h3>'+select('spec','Ad placement',open)+'<div class="st-buttons">'+btn('choose','Client approved ads')+btn('own','Publication files')+'</div>':'');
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
          box.innerHTML=(owner?btn('compose',clientMode?'Approve new ad':'Upload publication file'):'')+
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
    async function showAdvertisers(root){
      root.textContent='Loading advertisers…';
      try{
        const {data,error}=await sb.rpc('ditto_media',{workspace,action:'list',args:{}});
        if(error)throw error;
        if(!root.isConnected||workspace!==org())return;
        const ids=new Set(board.bookings.map(b=>b.ad).filter(Boolean));
        for(const key of organizer?.sequence()||[])if(key.startsWith('ad:'))ids.add(key.slice(3));
        const ads=data.items.filter(a=>a.publisher===workspace&&a.client!==workspace);
        const matches=a=>ids.has(a.id)||a.info?.sourceIssue===folder;
        const families=new Set(ads.filter(matches).map(a=>a.proof).filter(Boolean));
        const entries=ads.filter(a=>matches(a)||families.has(a.proof))
          .filter(a=>!a.proof||a.latest||!ads.some(x=>x.proof===a.proof&&x.latest))
          .map(a=>({name:a.clientName,title:a.name,status:a.status,proof:a.canReview&&studio.on('proofs')?a.proof:null,client:a.client}));
        for(const b of board.bookings){
          if(b.ad&&ads.some(a=>a.id===b.ad))continue;
          if(b.draft&&entries.some(a=>a.client===b.client))continue;
          entries.push({name:clients(b.client),title:b.art?.name||b.draft?.name||b.size?.name||'Placement',status:b.art?'Placed':b.draft?'Draft':b.ad?'Withdrawn':'Awaiting artwork'});
        }
        entries.sort((a,b)=>String(a.name).localeCompare(String(b.name)));
        const statuses=[...new Set(entries.map(a=>a.status))];
        root.innerHTML='<div class="st-bar"><input class="st-grow" type="search" aria-label="Find advertiser" placeholder="Find advertiser or ad"><select aria-label="Approval status"><option value="">All statuses</option>'+
          statuses.map(s=>`<option value="${h(s)}">${h(s)} (${entries.filter(a=>a.status===s).length})</option>`).join('')+'</select></div><div data-ad-list></div>';
        const search=root.querySelector('input'),filter=root.querySelector('select');
        function paint(){
          const list=entries.filter(a=>(!filter.value||a.status===filter.value)&&(a.name+' '+a.title).toLowerCase().includes(search.value.trim().toLowerCase()));
          root.querySelector('[data-ad-list]').innerHTML=list.map(a=>`<div class="st-row"><div class="st-grow"><strong>${h(a.name)}</strong><p>${h(a.title)}</p></div>
            <span class="st-state" data-status="${h(a.status)}">${h(a.status)}</span>
            ${a.proof?`<button type="button" data-review="${h(a.proof)}">Open proof</button>`:''}</div>`).join('')||'<p>No matching ads for this issue.</p>';
        }
        root.onclick=e=>{const id=e.target.closest('[data-review]')?.dataset.review;if(id)studio.openProof(id,folder)};
        search.oninput=filter.onchange=paint;paint();
      }catch{root.textContent='Could not load ads. Choose Advertisers to retry.'}
    }
    function issueViews(){
      if(clientMode||nested)return;
      if(!folder){
        if(!board.publications.length)return;
        const select=document.createElement('select');
        select.setAttribute('aria-label','Filter issues by publication');
        select.innerHTML='<option value="">All publications</option>'+board.publications.map(p=>`<option value="${h(p.id)}">${h(p.name)}</option>`).join('');
        host.querySelector(':scope > h3')?.after(select);
        host.querySelector('.il-section')?.before(select);
        select.onchange=()=>{
          for(const link of host.parentElement.querySelectorAll('[data-st=folder][data-id]:not([data-id=""])')){
            const row=link.closest('.st-row');if(!row)continue;
            row.hidden=!!select.value&&!board.issues.some(i=>i.folder===link.dataset.id&&i.publication===select.value);
            row.querySelectorAll('[data-step]').forEach(b=>b.hidden=!!select.value);
            row.draggable=!select.value;
          }
        };
        return;
      }
      if(!issue)return;
      const nav=document.createElement('div'),ads=document.createElement('div');
      nav.className='st-buttons issue-switch';
      nav.innerHTML='<button type="button">Page layout</button><button type="button">Advertisers</button><button type="button">Sizes & placements</button>';
      const grid=host.querySelector('.il-section'),sizes=host.querySelector('[data-placements]');
      const buttons=[...nav.children];
      function select(i){
        issueTabs.set(workspace+":"+folder,i);
        buttons.forEach((b,n)=>b.setAttribute('aria-pressed',String(i===n)));
        if(grid)grid.hidden=i!==0;
        sizes.hidden=i!==2;ads.hidden=i!==1;
        if(i===1)showAdvertisers(ads);
      }
      buttons.forEach((b,i)=>b.onclick=()=>select(i));
      buttons[0].disabled=!grid;
      host.prepend(host.querySelector(':scope > .st-bar'),nav,ads);
      select(grid?(issueTabs.get(workspace+':'+folder)??(organizer.sequence().length?0:2)):2);
    }
    function labelIssues(){
      if(clientMode||folder)return;
      for(const link of host.parentElement.querySelectorAll('[data-st="folder"]')){
        const item=board.issues.find(i=>i.folder===link.dataset.id);
        if(!item)continue;
        const caption=document.createElement('small');
        caption.textContent=by(board.publications,item.publication).name+' · '+deadline(item.deadline);
        caption.dataset.issueLabel=caption.textContent;
        link.closest('.st-row').insertBefore(caption,link.nextSibling);
      }
    }
    try{
      board=await call('board',{folder:folder||null});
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
