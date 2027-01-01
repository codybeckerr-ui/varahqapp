// One-time, explicit setup in the signed-in demo. Use normal storage, test and publish checks.
(()=>{
  const org='fecadf19-7430-4acb-b889-7e194a85cd24';
  const legacy=['b54add50-8615-444c-a72a-083e0eb5f6c4','2e64ecf0-1368-4f1f-b98d-bf294191aecf','f0ed8719-0f5b-4a76-87ca-7744c0ee55bb','565017cd-b125-4d38-be98-4811e6c8af1c','ea45c931-8c09-4fec-b6ff-43bd6ccc2e62'];
  const allowed=()=>state.organization?.id===org&&state.isAdmin&&!state.delegatedAccess&&location.hostname==='dittosuite.com';
  const previous=templateLibrary;
  templateLibrary=function(){
    const panel=allowed()&&state.templates.some(t=>legacy.includes(t.id)&&t.status==='published');
    return (panel?'<section class="card"><h3>Northline demo</h3><p>Install five tested real estate designs and the brand kit. Previous demo designs will return to drafts.</p><button class="btn" type="button" id="setupNorthline">Set up Northline designs</button><p role="status" id="setupStatus"></p></section>':'')+previous();
  };
  let busy=false;
  document.addEventListener('click',async e=>{
    if(e.target.id!=='setupNorthline'||busy||!allowed())return;
    const output=document.getElementById('setupStatus'),user=state.userId;
    function check(){if(!allowed()||state.userId!==user||!output.isConnected)throw Error('Reopen Northline to continue.')}
    async function result(task){const {data,error}=await task;if(error)throw error;check();return data}
    const read=(table,id)=>result(sb.from(table).select(table==='templates'?'id,status,revision,name':'id,name').eq('organization_id',org).eq('id',id).maybeSingle());
    async function add(x,master){
      const table=master?'templates':'brand_assets';
      const existing=await read(table,x.id);
      if(existing){
        if(existing.name!==x.name)throw Error('Existing design changed. Review before continuing.');
        return existing;
      }
      const pdf=master||x.category==='guideline',mime=pdf?'application/pdf':'image/png',ext=pdf?'.pdf':'.png';
      const bucket=sb.storage.from(master?'template-masters':'brand-library'),path=org+'/'+x.id+(master?'/master.pdf':ext);
      const file=new Blob([Uint8Array.from(atob(master?x.pdf:x.data),c=>c.charCodeAt(0))],{type:mime});
      await result(bucket.upload(path,file,{contentType:mime,cacheControl:'3600',upsert:false}));
      const props=master?{library_category:x.category,status:'draft',master_file_path:path,created_by:user}:
        {category:x.category,library_category:pdf?'Guidelines':'Logos',file_path:path,original_filename:x.name+ext,mime_type:mime,size_bytes:file.size,approved:true,uploaded_by:user};
      const {error}=await sb.from(table).insert({id:x.id,organization_id:org,name:x.name,...props});
      if(error){if(!await read(table,x.id))await bucket.remove([path]);throw error}
      return read(table,x.id);
    }
    busy=true;e.target.disabled=true;
    try{
      const kit=await (await fetch('./assets/northline-designs.json')).json();
      check();
      if(kit.templates.length!==5||kit.files.length!==3)throw Error('Incomplete demo kit');
      for(const x of kit.templates){
        output.textContent='Checking '+x.name;
        let t=await add(x,true);
        const template_id=x.id;
        if(t.status==='draft'){
          const saved=await templateRequest('save',{template_id,revision:t.revision,fields:x.fields,production:null});
          check();
          await templateRequest('test',{template_id,revision:saved.revision,values:x.values},true);
          check();t=await read('templates',x.id);
        }
        if(t.status==='testing')await templateRequest('publish',{template_id,revision:t.revision},true);
        check();
        if((await read('templates',x.id)).status!=='published')throw Error('Review the test before publishing.');
      }
      for(const x of kit.files){output.textContent='Adding '+x.name;await add(x,false)}
      await result(sb.rpc('set_primary_brand_logo',{p_asset_id:kit.files[0].id}));
      output.textContent='Returning old samples to drafts';
      for(const template_id of legacy){
        const old=await read('templates',template_id);
        if(old?.status==='published'&&old.revision!==[8,8,37,8,6][legacy.indexOf(template_id)])throw Error('A previous design changed. Check before retiring it.');
        if(old?.status==='published')await templateRequest('unpublish',{template_id,revision:old.revision},true);
        check();
      }
      await Promise.all([loadTemplates(),loadLibraryState()]);check();show('templates');
    }catch(err){output.textContent+=' — '+err.message;e.target.disabled=false}
    finally{busy=false}
  });
})();
