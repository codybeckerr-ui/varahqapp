const mediaLibrary=(()=>{
  const h=escapeHtml,org=()=>state.organization?.id;
  const publisher=()=>!state.delegatedAccess&&(studio.publishing()||studio.ads());
  const categories=['Cover','Back cover','Index','Fill page','Editorial','House ad','Other'];
  const button=(action,label,id='',primary=false)=>`<button type="button" data-media="${action}" data-key="${h(id)}" class="${primary?'st-primary':''}">${h(label)}</button>`;
  const options=(list,selected)=>list.map(o=>`<option value="${h(o.id)}" ${selected===o.id?'selected':''}>${h(o.name)}</option>`).join('');
  async function api(workspace,action,args={}){
    if(workspace!==org())throw Error('Workspace changed.');
    const {data,error}=action==='replace-fill'?await sb.rpc('ditto_replace_fill',{workspace,args}):await sb.rpc('ditto_media',{workspace,action,args});
    if(error||org()!==workspace)throw Error(error?.message||'Workspace changed.');
    return data;
  }
  function dialog(title,body){
    document.querySelectorAll('.st-dialog[open]').forEach(el=>el.close());
    const el=document.createElement('dialog');el.className='studio st-dialog';el.setAttribute('aria-label',title);
    el.innerHTML=`<div class="st-bar"><h2>${h(title)}</h2><button type="button" data-dismiss>Close</button></div><form class="st-stack">${body}<p role="alert"></p></form>`;
    document.body.append(el);el.onclose=()=>el.remove();el.querySelector('[data-dismiss]').onclick=()=>el.close();el.showModal();
    return el;
  }
  function proofLink(id){
    const workspace=org();
    const el=dialog('Artwork review','<p>Preparing the private review link…</p>');
    sb.rpc('ditto_workspace',{workspace,action:'list',args:{}}).then(({data,error})=>{
      if(!el.open||workspace!==org())return;
      const v=Array.isArray(data)&&data.find(x=>x.id===id&&x.token);
      const form=el.querySelector('form');
      if(!v){form.textContent=error?.message||'Review saved. Open Proofs to check the latest decision.';return}
      form.innerHTML=`<p>Record an existing approval or share the link privately with the reviewer. The approved file will appear in Add File automatically.</p>
        <label>Version ${v.version} · Review link<input readonly value="${location.origin}/review.html#${h(v.token)}"></label>
        <div class="st-buttons"><button type="button" class="st-primary">Copy link</button><button type="button">Open proof</button><button type="button" data-mail>Email proof</button>${v.media?'<button type="button" data-manual>Record manual approval</button>':''}</div><small role="status"></small>`;
      const [copy,open]=form.querySelectorAll('button');
      copy.onclick=async()=>{
        const input=form.querySelector('input');input.select();
        try{await navigator.clipboard.writeText(input.value);form.querySelector('small').textContent='Copied'}
        catch{form.querySelector('small').textContent='Copy the selected link.'}
      };
      form.querySelector('[data-manual]')?.addEventListener('click',()=>{el.close();studio.manual(v)});
      open.onclick=()=>{el.close();studio.openProof(id)};
      form.querySelector('[data-mail]').onclick=()=>approvalMail.open(v);
    });
  }
  async function upload({publication=false,old=null,after=null,replace=null}={}){
    const workspace=org(),manager=publisher();
    const data=replace?{}:await api(workspace,'list');
    if(old)publication=old.client===old.publisher;
    const people=manager?data.clients:data.publishers;
    const requiredReview=!!old||manager&&!publication;
    if(!publication&&!old&&!people.length)throw Error(manager?'Connect a client before uploading an ad.':'Connect a publisher before sharing an ad.');
    const el=dialog(replace?'Replace fill page '+replace.page:old?'New artwork version':publication?'Upload magazine page':manager?'Upload client ad':'Upload my ad',
      (old?`<p>${h(old.clientName)} · Version ${old.version+1}</p>`:publication?'':`<label>${manager?'Client':'Share with publisher'}<select name="owner" required><option value="">Choose…</option>${options(people)}</select></label>`)+
      (replace?`<p>Replace <strong>${h(replace.title)}</strong> on page ${replace.page} in this issue only. The new file will be saved as a fill page in the Publication Library.</p>`:publication?`<label>File type<select name="category">${options(categories.map(name=>({id:name,name})),old?.category)}</select></label>`:'')+
      `<label>Single-page PDF, JPEG or PNG · up to 25 MB<input type="file" accept=".pdf,.png,.jpg,.jpeg" required></label>
       <div data-preview></div><label>Title<input name="title" required maxlength="140" value="${h(old?.name)}"></label>
       <div class="mag-grid"><label>Season or campaign<input name="season" maxlength="60" placeholder="Spring 2027" value="${h(old?.season)}"></label>
       <label>Last valid day<input type="date" name="expires" value="${h(old?.expires)}"></label></div>
       ${replace?'<label class="st-row" data-confirm><input type="checkbox" required name="approved">I approve this file for use and reuse by this publisher.</label>':requiredReview?'<p>Approval is required before this version can be placed. After creating the proof, record manual approval or share the review link. No email is sent automatically.</p>':
        '<label>Release<select name="release"><option value="direct">Approve for use now</option>'+(studio.on('proofs')?'<option value="proof">Create a proof for review</option>':'')+'</select></label><label class="st-row" data-confirm><input type="checkbox" required name="approved">I approve this file for use and reuse by this publisher.</label>'}
       <button class="st-primary" disabled>Save</button>`);
    const form=el.querySelector('form'),fields=form.elements,submit=form.querySelector('button'),file=form.querySelector('[type=file]'),box=form.querySelector('[data-preview]'),error=form.querySelector('[role=alert]');
    let prepared,job=0;
    const review=()=>requiredReview||fields.release?.value==='proof';
    function sync(){
      if(!requiredReview){fields.approved.required=!review();form.querySelector('[data-confirm]').hidden=review()}
      submit.textContent=replace?'Replace fill page':review()?'Create proof':publication?'Save publication file':'Approve and share';
      submit.disabled=!prepared;
    }
    form.onchange=()=>{if(!form.busy)sync()};sync();
    file.onchange=async()=>{
      const current=++job;prepared=null;sync();error.textContent='';box.textContent='Checking file…';
      if(fields.approved)fields.approved.checked=false;
      const f=file.files[0];
      if(!f){box.textContent='';return}
      try{
        if(!/\.(pdf|png|jpe?g)$/i.test(f.name)||f.size>26214400)throw Error('Choose a PDF, JPEG or PNG up to 25 MB.');
        const result=await magazine.inspect(f,f.name,!replace);
        if(current!==job||!el.open)return;
        prepared=result;
        if(!old)fields.namedItem('title').value=f.name.replace(/\.[^.]+$/,'').slice(0,140);
        box.innerHTML=`<img class="mag-preview" src="${result.thumb}" alt="Artwork preview"><small>${dimensions(result)}</small>`;sync();
      }catch(e){if(job===current){box.textContent='';error.textContent=e.message}}
    };
    form.onsubmit=async e=>{
      e.preventDefault();if(!prepared||form.busy)return;
      form.busy=true;submit.disabled=true;file.disabled=true;error.textContent='';
      const args={...prepared,id:old?.id,client:manager&&!publication?fields.owner?.value:workspace,publisher:manager?workspace:fields.owner?.value,
        category:fields.category?.value,season:fields.season.value,expires:fields.expires.value||null,name:fields.namedItem('title').value,
        review:review(),approved:!!fields.approved?.checked};
      try{
        if(replace){
          el.oncancel=e=>e.preventDefault();el.querySelector('[data-dismiss]').disabled=true;
          Object.assign(args,{folder:replace.folder,revision:replace.revision,key:replace.key,previous:replace.previous});
        }
        const result=await api(workspace,replace?'replace-fill':'upload',args);
        if(!el.open)return;
        el.close();
        if(after)await after(result);
        else if(['adlibrary','publicationlibrary','proofs'].includes(state.currentView))show(state.currentView);
        if(result.proof)proofLink(result.proof);
      }catch(e){if(el.open)error.textContent=e.message;else alert(e.message)}
      finally{if(replace){el.oncancel=null;el.querySelector('[data-dismiss]').disabled=false}form.busy=false;submit.disabled=false;file.disabled=false}
    };
  }
  const dimensions=a=>a.info?.w&&a.info?.h?h(a.info.w)+' × '+h(a.info.h)+(a.info.pdf?' in':' px'):'Dimensions unavailable';
  async function revise(proof){
    const data=await api(org(),'list');
    const old=data.items.find(x=>x.proof===proof&&x.latest&&x.canReview);
    if(!old)throw Error('Open the newest version in the originating library.');
    await upload({old});
  }
  async function managedAds(root){
    const access=state.delegatedAccess,workspace=access.partnerOrganizationId,client_id=org();
    const active=()=>root.isConnected&&state.delegatedAccess===access&&org()===client_id;
    async function request(download_id=null){
      const {data,error}=await sb.rpc('ditto_managed_ads',{workspace,relationship:access.relationshipId,client_id,download_id});
      if(!active())throw Error('Workspace changed.');
      if(error||!data)throw Error(error?.message||'Artwork unavailable.');
      return data;
    }
    const data=await request(),items=data.items;
    const filters=[
      ['All ads',()=>true],
      ['Approved',a=>a.status==='Approved'],
      ['Drafts & pending',a=>['Draft','Awaiting review','Changes requested','Review expired'].includes(a.status)]
    ];
    root.innerHTML=`<div class="st-bar"><div class="st-grow"><h2>${h(state.organization.name)} · Ad Library</h2>
      <p>Artwork for this client, including drafts, proofs and approved ads.</p></div>${button('refresh','Refresh')}</div>
      <div class="st-buttons">${filters.map(([name,test],i)=>`<button type="button" data-filter="${i}">${name} (${items.filter(test).length})</button>`).join('')}</div>
      <div class="mag-grid"><label>Search<input type="search" placeholder="Ad, file or issue"></label>
      <label>Status<select><option value="">All statuses</option>${[...new Set(items.map(a=>a.status))].sort().map(s=>`<option>${h(s)}</option>`).join('')}</select></label></div>
      <p role="alert"></p><div data-rows></div>`;
    const rows=root.querySelector('[data-rows]'),search=root.querySelector('input'),status=root.querySelector('select');
    let tab=0;
    function draw(){
      root.querySelectorAll('[data-filter]').forEach((b,i)=>{b.setAttribute('aria-pressed',String(tab===i));b.classList.toggle('st-primary',tab===i)});
      const q=search.value.trim().toLowerCase();
      rows.innerHTML=items.filter(a=>filters[tab][1](a)&&(!status.value||a.status===status.value)&&
        [a.name,a.filename,a.season,a.issue].join(' ').toLowerCase().includes(q)).map(a=>`<div class="st-row">
        <img class="mag-thumb" alt="" src="${h(a.thumb)}"><div class="st-grow" style="overflow-wrap:anywhere;min-width:0"><strong>${h(a.name)}</strong>
        <p>${h(a.issue||a.season||'')}${a.version?' · v'+h(a.version):''}</p><small>${h(a.filename)}</small></div>
        <span class="st-state" data-status="${h(a.status)}">${h(a.status)}</span>
        <div class="st-buttons">${button('get',a.draft?'Download draft':'Download',a.id)}
        ${a.proof&&data.proofs?button('proof','Open proof',a.id):''}</div></div>`).join('')||
        `<p class="st-empty">${items.length?'No ads match these filters.':'No ads saved for this client in this agency yet.'}</p>`;
    }
    root.oninput=()=>{if(status.value)tab=0;draw()};
    root.onclick=async e=>{
      const b=e.target.closest('button');if(!b||!active())return;
      if(b.dataset.filter!==undefined){tab=Number(b.dataset.filter);status.value='';draw();return}
      const a=items.find(x=>x.id===b.dataset.key);
      b.disabled=true;
      try{
        if(b.dataset.media==='refresh')show('adlibrary');
        if(b.dataset.media==='proof'&&a?.proof){
          await returnToAgencyWorkspace();
          if(org()===workspace&&studio.on('proofs'))studio.openProof(a.proof);
        }
        if(b.dataset.media==='get'){
          const bytes=await request(a.id),link=document.createElement('a');
          link.href=URL.createObjectURL(new Blob([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))]));
          link.download=a.filename;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
        }
      }catch(err){if(active())root.querySelector('[role=alert]').textContent=err.message}
      finally{b.disabled=false}
    };
    draw();
  }
  async function render(root,publication,target=''){
    if(state.delegatedAccess){
      if(!publication&&studio.ads())try{await managedAds(root)}catch(e){root.textContent=e.message}
      return;
    }
    const workspace=org(),manager=publisher();
    try{
      const data=await api(workspace,'list');
      if(!root.isConnected)return;
      const list=data.items.filter(a=>(a.client===a.publisher)===publication);
      const statuses=[...new Set(list.map(a=>a.status))].sort();
      const owners=manager?data.clients:data.publishers;
      root.innerHTML=`<div class="st-bar"><div class="st-grow"><h2>${publication?'Magazine pages':manager?'Client ads':'My ads'}</h2>
      <p>${publication?'Publication Library · Covers, indexes, puzzles, editorial, fill pages and house ads.':manager?'Ad Library · Advertiser artwork organized by client. Track approvals and reuse ads across issues.':'Advertisements shared with your publishers.'}</p></div>
      <div class="st-buttons">${button('refresh','Refresh')}${button('upload',publication?'Upload magazine page':manager?'Upload client ad':'Upload my ad','',true)}</div></div>
      ${studio.publishing()&&studio.ads()?`<div class="library-choice"><button type="button" aria-pressed="${!publication}" data-library-view="adlibrary"><strong>Client ads</strong><span>Artwork supplied for advertisers</span></button><button type="button" aria-pressed="${publication}" data-library-view="publicationlibrary"><strong>Magazine pages</strong><span>Content created by your publication</span></button></div>`:''}
      <div class="mag-grid"><label>Search<input type="search" placeholder="Title, filename or season"></label>
      ${publication?'':`<label>${manager?'Client':'Publisher'}<select data-owner><option value="">All</option>${options(owners)}</select></label>`}
      <label>Status<select data-status-filter><option value="">All statuses</option>${options(statuses.map(name=>({id:name,name})))}</select></label></div>
      <p role="alert"></p><div data-rows></div>`;
      root.querySelectorAll('[data-library-view]').forEach(b=>b.onclick=()=>show(b.dataset.libraryView));
      const rows=root.querySelector('[data-rows]');
      function draw(){
        const q=root.querySelector('input').value.trim().toLowerCase(),owner=root.querySelector('[data-owner]')?.value,status=root.querySelector('[data-status-filter]').value;
        rows.innerHTML=list.filter(a=>(!owner||owner===(manager?a.client:a.publisher))&&(!status||a.status===status)&&
          [a.clientName,a.publisherName,a.name,a.filename,a.season,a.category,a.history].join(' ').toLowerCase().includes(q)).map(a=>
          `<div class="st-row"><img class="mag-thumb" alt="" src="${h(a.thumb)}"><div class="st-grow"><strong>${h(a.name)}</strong>
          <p>${h(publication?a.category:manager?a.clientName:a.publisherName)} · v${a.version} · ${dimensions(a)}</p>
          <p>${h(a.filename)} · ${h(a.date.slice(0,10))}${a.season?' · '+h(a.season):''}${a.expires?' · expires '+h(a.expires):''}</p>
          ${a.history?'<p>Used in '+h(a.history)+'</p>':''}</div>
          <span class="st-state" data-status="${h(a.status)}">${h(a.status)}</span>
          <div class="st-buttons">${button('get','Download',a.id)}
          ${a.canReview&&studio.on('proofs')?button('proof','Proof',a.id):''}
          ${a.canReview&&a.latest&&a.status!=='Withdrawn'?button('revise','New version',a.id):''}
          ${a.status!=='Withdrawn'&&(a.canReview||a.client===workspace)?button('withdraw','Withdraw',a.id):''}</div></div>`).join('')||
          `<p class="st-empty">${list.length?'No matching files.':publication?'Upload a cover, index or editorial page to get started.':'No ads yet. Approved ads will appear in the issue picker.'}</p>`;
      }
      draw();root.oninput=draw;
      if(target){
        const entry=[...rows.querySelectorAll('[data-media=get]')].find(b=>b.dataset.key===target);
        const row=entry?.closest('.st-row');
        if(row){row.classList.add('dash-focus');row.scrollIntoView({block:'center'});entry.focus({preventScroll:true})}
        else root.querySelector('[role=alert]').textContent='File unavailable. Refresh the dashboard.';
      }
      root.onclick=async e=>{
        const b=e.target.closest('[data-media]');if(!b)return;
        const a=list.find(x=>x.id===b.dataset.key),act=b.dataset.media;
        b.disabled=true;
        try{
          if(act==='refresh')show(state.currentView);
          if(act==='upload')await upload({publication});
          if(act==='proof')studio.openProof(a.proof);
          if(act==='revise')await upload({old:a});
          if(act==='withdraw'&&confirm('Withdraw this version from all issues?')){
            await api(workspace,'withdraw',{id:a.id});show(state.currentView);
          }
          if(act==='get'){
            const bytes=await api(workspace,'download',{id:a.id});
            const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([Uint8Array.from(atob(bytes),x=>x.charCodeAt(0))]));
            link.download=a.filename;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),60000);
          }
        }catch(e){root.querySelector('[role=alert]').textContent=e.message}
        finally{b.disabled=false}
      };
    }catch(e){root.textContent=e.message}
  }
  return {render,upload,revise};
})();
