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
  const baseKit=views.brandkit;
  views.brandkit=(...args)=>(eligible()?
    '<div class="import-entry" style="margin-bottom:14px"><button type="button" class="btn outline" data-client-uploads>'+
    (state.delegatedAccess?'Client uploads & link':'Client uploads')+'</button><small>Incoming files are kept separate from approved assets.</small></div>':'')+baseKit(...args);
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
        if(action!=='download'){paint(data);return;}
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
