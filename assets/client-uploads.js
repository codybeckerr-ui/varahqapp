// Keep existing inline artwork readable alongside newer chunked files.
async function readUpload(meta,args,valid){
  const pieces=[];
  for(let part=0;part<(meta.parts||1);part++){
    if(!valid())throw Error('Workspace changed.');
    let encoded=meta.data;
    if(meta.parts){
      const {data,error}=await sb.rpc('read_upload_part',{...args,part});
      if(error)throw error;
      encoded=data;
    }
    if(!encoded)throw Error('File unavailable.');
    pieces.push(Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)));
  }
  const file=new File(pieces,meta.name,{type:'application/octet-stream'});
  if(meta.parts&&file.size!==meta.size)throw Error('Incomplete download. Please retry.');
  return file;
}
// Uploads are filed under the client without becoming approved artwork.
(()=>{
  const eligible=()=>state.isAdmin&&!state.previewAsUser&&(state.delegatedAccess?
    state.delegatedAccess.grant?.can_view&&state.delegatedAccess.grant?.can_manage_brand:
    state.organization?.organization_type==='company');
  library.canReviewUploads=eligible;
  const baseKit=views.brandkit;
  views.brandkit=(...args)=>{
    const markup=baseKit(...args);
    if(!eligible())return markup;
    queueMicrotask(loadReviews);
    return '<div class="import-entry" style="margin-bottom:14px"><button type="button" class="btn outline" data-client-uploads>'+
      (state.delegatedAccess?'Manage upload link & history':'Upload history')+'</button><small>Manage submissions and download originals.</small></div>'+markup;
  };
  async function loadReviews(){
    const root=content.querySelector('[data-upload-review]');
    if(!root||!eligible())return;
    const actor=state.userId,client_id=state.organization.id,relationship_id=state.delegatedAccess?.relationshipId||null;
    const scope={client_id,relationship_id};
    const same=()=>eligible()&&actor===state.userId&&client_id===state.organization.id&&
      relationship_id===(state.delegatedAccess?.relationshipId||null);
    const revision=crypto.randomUUID();
    root.dataset.revision=revision;
    const valid=()=>root.isConnected&&root.dataset.revision===revision&&same();
    const chip=content.querySelector('[data-brand-filter="Client Uploads"]');
    const status=root.querySelector('[role=status]');
    const list=root.querySelector('[data-review-list]');
    const refresh=root.querySelector('[data-refresh]');
    refresh.onclick=loadReviews;
    refresh.disabled=true;
    status.textContent='Checking client uploads…';
    list.replaceChildren();
    try{
      const {data,error}=await sb.rpc('client_library_uploads',scope);
      if(!valid())return;
      if(error||!Array.isArray(data))throw error||Error('No response');
      if(chip)chip.textContent='Client Uploads'+(data.length?' ('+data.length+' pending)':'');
      const visible=['All','Client Uploads'].includes(library.categoryFilter);
      root.hidden=!visible||(!data.length&&library.categoryFilter==='All');
      status.textContent=data.length?'Review each file before sharing it with your team.':'No uploads awaiting review.';
      list.innerHTML=data.map((row,i)=>`
        <article class="card" style="min-width:0;overflow-wrap:anywhere;margin:12px 0" data-review-row="${i}" data-inbox-key="${escapeHtml(row.entry)}-${row.file_index}">
          <div class="template-meta"><strong>${escapeHtml(row.name)}</strong><span class="pill">Pending Review</span></div>
          <p class="muted">${escapeHtml(new Date(row.created).toLocaleDateString())}${row.note?' · '+escapeHtml(row.note):''}</p>
          <div class="import-entry">
            <button type="button" class="btn outline" data-review="preview">Preview</button>
            <button type="button" class="btn outline" data-review="download">Download</button>
            <label style="min-width:0;max-width:100%">Category after approval
              <input style="max-width:100%" list="brandCardCategoryOptions" maxlength="80" value="${escapeHtml(row.category)}">
            </label>
            <button type="button" class="btn outline" data-review="save">Save category</button>
            <button type="button" class="btn" data-review="approve">Approve &amp; share</button>
          </div><div role="status"></div>
        </article>`).join('');
      if(root.dataset.focusFile){
        const match=[...list.children].find(el=>el.dataset.inboxKey===root.dataset.focusFile);
        if(match){match.scrollIntoView({block:'center'});match.querySelector('button').focus()}
        else status.textContent='This upload is no longer pending.';
        delete root.dataset.focusFile;
      }
      list.onclick=async event=>{
        const button=event.target.closest('[data-review]');
        if(!button||!valid()||list.inert)return;
        const card=button.closest('[data-review-row]'),row=data[card.dataset.reviewRow];
        const action=button.dataset.review,msg=card.querySelector('[role=status]');
        const {entry,file_index}=row, args={...scope,entry,file_index};
        const category=card.querySelector('input').value.trim();
        if(['save','approve'].includes(action)&&(!category||category==='All')){msg.textContent='Enter a category.';return;}
        if(action==='approve'&&!confirm('Share '+row.name+' with everyone in '+state.organization.name+' as an approved brand file?'))return;
        list.inert=true;refresh.disabled=true;
        msg.textContent=action==='save'?'Saving…':'Retrieving file…';
        try{
          let id;
          if(action==='approve'||action==='save'){
            const reserved=await sb.rpc('client_library_uploads',{...args,category});
            if(!valid())return;
            if(reserved.error||!reserved.data?.asset_id)throw reserved.error||Error('Could not save category.');
            id=reserved.data.asset_id;
            if(action==='save'){msg.textContent='Category saved. Still pending review.';return;}
          }
          const meta=await sb.rpc('client_upload_box',{...args,action:'download'});
          if(meta.error)throw meta.error;
          const file=await readUpload(meta.data,{workspace:client_id,relationship_id,client_mode:true,entry,file_index},valid);
          if(!valid())return;
          if(action==='preview'){
            const source=await brandPreviews.openSource({original_filename:file.name},file);
            try{
              const canvas=await source.page(1,1100);
              if(!valid())return;
              canvas.style.cssText='display:block;width:100%;max-height:58vh;object-fit:contain';
              msg.textContent=source.count>1?'Page 1 of '+source.count+' · Download to check all pages.':'Artwork preview';
              msg.append(canvas);
            }finally{await source.close?.()}
            return;
          }
          if(action==='download'){
            const link=document.createElement('a');
            link.href=URL.createObjectURL(file);link.download=file.name;link.click();
            setTimeout(()=>URL.revokeObjectURL(link.href),30000);
            msg.textContent='';return;
          }
          msg.textContent='Adding to approved files…';
          const ext=file.name.split('.').pop().toLowerCase();
          const mime={pdf:'application/pdf',jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',ai:'application/illustrator',eps:'application/postscript'}[ext];
          if(typeof mime!=='string')throw Error('Unsupported file type.');
          // Separate paths isolate concurrent retries. The reserved asset ID can only be inserted once.
          const path=client_id+'/'+crypto.randomUUID()+'.'+ext;
          const bucket=sb.storage.from('brand-library');
          const upload=await bucket.upload(path,new Blob([file],{type:mime}),{contentType:mime,upsert:false});
          if(upload.error)throw upload.error;
          if(!same()){await bucket.remove([path]);return;}
          const asset={id,organization_id:client_id,uploaded_by:actor,approved:true,is_primary_logo:false,
            name:Array.from(file.name).slice(0,160).join(''),original_filename:file.name,category:'other',
            library_category:brandCategory({library_category:category,original_filename:file.name}),
            mime_type:mime,size_bytes:file.size,file_path:path,created_at:new Date().toISOString()};
          const result=await sb.from('brand_assets').insert(asset);
          if(result.error){
            if(result.status>=400&&result.status<500)await bucket.remove([path]);
            throw result.error;
          }
          if(!same())return;
          for(const key of ['allBrandAssets','brandAssets']){
            if(!state[key].some(a=>a.id===id))state[key].unshift(asset);
          }
          if(valid()){
            library.categoryFilter=asset.library_category;show('brandkit');
            const notice=content.querySelector('#brand-success');
            if(notice)notice.textContent=file.name+' approved in '+asset.library_category+'.';
          }
        }catch(e){if(valid())msg.textContent=e.message||'Could not complete this action. Refresh and retry.';}
        finally{list.inert=false;refresh.disabled=false;}
      };
    }catch(e){if(valid()){root.hidden=false;status.textContent='Could not load client uploads. Please refresh.';}}
    finally{if(valid())refresh.disabled=false;}
  }
  content.addEventListener('click',event=>{
    if(!event.target.closest('[data-client-uploads]')||!eligible())return;
    const client_id=state.organization.id,relationship_id=state.delegatedAccess?.relationshipId||null;
    if(state.delegatedAccess&&!relationship_id)return;
    const actor=state.userId, name=state.organization.name;
    const d=document.createElement('dialog');
    d.className='smart-import';
    d.setAttribute('aria-label','Client uploads');
    d.innerHTML='<header><h2>Client uploads</h2><button aria-label="Close">×</button></header><div class="si-body">Loading…</div><div role="alert"></div>';
    const body=d.querySelector('.si-body'),err=d.querySelector('[role=alert]');
    d.querySelector('h2').textContent='Client uploads · '+name;
    d.querySelector('button').onclick=()=>d.close();
    d.onclose=()=>d.remove();
    document.body.append(d);d.showModal();
    const valid=()=>d.open&&eligible()&&state.userId===actor&&state.organization.id===client_id&&
      (state.delegatedAccess?.relationshipId||null)===relationship_id;
    let busy=false;
    function paint({token,items}){
      const control=(action,label,primary=false)=>'<button type="button" data-action="'+action+'" class="btn '+(primary?'':'outline')+'" style="white-space:normal;overflow-wrap:anywhere">'+html(label)+'</button>';
      body.innerHTML=(relationship_id?
        '<h3>Quick upload link</h3><p>Anyone with this reusable link can upload to '+html(name)+' without signing in. They can’t see existing files.</p>'+
        (token?'<input aria-label="Quick upload link" readonly><div class="import-entry" style="margin-top:10px">'+
         control('copy','Copy link',true)+control('rotate','Replace link')+control('disable','Disable link')+'</div>':
         control('create','Create upload link',true)):'')+
        '<div class="import-entry"><h3>Received ('+items.length+')</h3>'+control('list','Refresh')+'</div>'+
        (items.length?'<p>Sender details are unverified. Review files before using them.</p>':'<p>No files received yet.</p>')+
        items.map(s=>'<section data-entry="'+html(s.id)+'"><strong>'+html(s.contact)+'</strong> · '+html(s.email)+
         '<p>'+html(new Date(s.created).toLocaleString())+'</p><p>'+html(s.note)+'</p><div class="import-entry">'+
         s.names.map((n,i)=>'<span data-index="'+i+'" style="max-width:100%">'+control('download','Download '+n)+'</span>').join('')+
         control('remove','Remove submission')+'</div></section>').join('');
      if(token&&relationship_id)body.querySelector('input').value=location.origin+'/upload.html#client-'+token;
    }
    async function run(action,b){
      if(busy||!valid())return;
      if(action==='rotate'&&!confirm('Replace the link for '+name+'? The old link will stop working. Existing files stay here.'))return;
      if(action==='disable'&&!confirm('Disable uploads through this link for '+name+'? Existing files stay here.'))return;
      if(action==='remove'&&!confirm('Permanently remove this submission and all its files from '+name+'?'))return;
      busy=true;err.textContent='';
      try{
        if(action==='copy'){
          const input=body.querySelector('input');input.select();
          try{await navigator.clipboard.writeText(input.value);b.textContent='Copied';}
          catch{b.textContent='Copy selected link';}
          return;
        }
        const entry=b?.closest('[data-entry]')?.dataset.entry||null;
        const file_index=action==='download'?Number(b.closest('[data-index]').dataset.index):null;
        const {data,error}=await sb.rpc('client_upload_box',{client_id,relationship_id,action,entry,file_index});
        if(!valid())return;
        if(error)throw error;
        if(action!=='download'){paint(data);if(action==='remove'||(action==='list'&&b))loadReviews();return;}
        const a=document.createElement('a');
        const file=await readUpload(data,{workspace:client_id,relationship_id,client_mode:true,entry,file_index},valid);
        if(!valid())return;
        a.href=URL.createObjectURL(file);
        a.download=data.name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      }catch(e){
        if(body.textContent==='Loading…')body.textContent='';
        err.textContent=e.message||'Could not open client uploads. Please try again.';
      }finally{busy=false;}
    }
    body.onclick=e=>{const b=e.target.closest('[data-action]');if(b)run(b.dataset.action,b);};
    run('list');
  });
})();
