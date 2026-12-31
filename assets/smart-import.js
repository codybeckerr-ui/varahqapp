(()=>{
  const {normalize,clean,hash,labels}=importFiles, esc=escapeHtml;
  const bucket=()=>sb.storage.from('brand-library');
  const unwrap=({data,error})=>{if(error)throw error;return data;};
  async function libraryRows(id){
    const rows=[];
    if(id)for(let start=0;;start+=500){
      const page=unwrap(await sb.from('brand_assets').select('id,file_path,size_bytes,original_filename,is_primary_logo')
        .eq('organization_id',id).order('id').range(start,start+499));
      rows.push(...page);
      if(page.length<500)break;
    }
    return rows;
  }
  async function compare(g){
    const rows=await libraryRows(g.id),names=new Set(),known=new Set(),seen=new Set();
    g.hasLogo=rows.some(r=>r.is_primary_logo);
    const sizes=new Set(g.files.map(f=>f.size));
    for(const row of rows){
      names.add(row.original_filename?.toLowerCase());
      if(row.size_bytes==null||sizes.has(Number(row.size_bytes))){
        known.add(await hash(unwrap(await bucket().download(row.file_path))));
      }
    }
    for(const f of g.files){
      const name=f.name.toLowerCase();
      f.skip=f.saved?'':known.has(f.hash)?'Already in library':seen.has(f.hash)?'Repeated in this upload':'';
      f.conflict=!f.saved&&!f.skip&&names.has(name);
      if(!f.skip){seen.add(f.hash);names.add(name);}
    }
  }
  function logoScore(f){
    const name=f.name.toLowerCase().replace(/[^a-z0-9]+/g,' ');
    if(!f.include||f.skip||!['Logos','Icons'].includes(f.category)||
      !/^(svg|ai|pdf|eps|png|jpe?g)$/.test(f.ext)||
      /\b(proof|mock ?up|embroidery|stitch|worksheet|campaign|holiday|seasonal|for pink|awareness|fundraiser|co ?brand(ed)?|headshot|photo|guidelines?|business card|flyer|postcard|draft|sample)\b/.test(name))return -Infinity;
    let score=f.category==='Logos'?100:0;
    if(/\b(primary|official|main|master|preferred)\b/.test(name))score+=45;
    if(/\b(full ?colou?r|4c|4cp|process|rgb)\b/.test(name))score+=25;
    if(/\b(horiz(ontal)?|wide|wordmark)\b/.test(name))score+=20;
    if(/\b(secondary|alternate|alt|badge|vertical|stacked|outline|phone|address|url|tagline)\b/.test(name))score-=18;
    if(/\b(white|reverse[d]?|knock ?out|negative)\b/.test(name))score-=24;
    if(/\b(black|gray|grey|mono|grayscale|one colou?r)\b/.test(name))score-=8;
    return score+({svg:8,ai:7,pdf:6,eps:5,png:4}[f.ext]||0);
  }
  async function suggestLogo(g){
    if(g.manualLogo&&eligible(g.logo)&&!g.hasLogo){
      try{await previewLogo(g,g.logo);return;}catch{/* Recheck the suggestion. */}
    }
    if(g.manualLogo)g.useLogo=false;
    g.manualLogo=false;g.logo=null;
    if(g.hasLogo)return;
    const ranked=g.files.map(f=>({f,score:logoScore(f)})).filter(x=>Number.isFinite(x.score))
      .sort((a,b)=>b.score-a.score);
    let best=-Infinity;
    for(const {f,score} of ranked.slice(0,16)){
      if(score+18<=best)break;
      try{
        const {aspect,darkSurface}=await previewLogo(g,f);
        const fit=aspect>=1.35&&aspect<=4?18:aspect>=.8&&aspect<=6?6:-12;
        const value=score+fit-(darkSurface?10:0);
        if(value>best){best=value;g.logo=f;}
      }catch{/* Try the next file when the artwork cannot be displayed. */}
    }
  }
  function eligible(f){
    return f.include&&!f.skip&&canBeWorkspaceLogo({approved:true,category:labels[f.category],original_filename:f.name});
  }
  async function previewLogo(g,f){
    const category=labels[f.category];
    if(f.previewCategory!==category){
      const tile=await brandPreviews.workspaceLogo({id:f.hash,organization_id:g.id,category,
        original_filename:f.name,size_bytes:f.size,file_path:f.ext},await f.read());
      if(labels[f.category]!==category)return;
      f.logoTile=tile;f.previewCategory=category;
    }
    return f.logoTile;
  }
  function logoImage(tile){
    return '<img alt="" class="'+(tile.darkSurface?'si-dark':'')+'" src="'+tile.src+'">';
  }
  function logoChoice(g){
    if(g.hasLogo)return '<p>Current workspace logo will be kept.</p>';
    if(!g.files.some(eligible))return '';
    const current=g.logo?'<label class="si-logo"><input type="checkbox" data-use-logo '+(g.useLogo?'checked':'')+'>'+
      logoImage(g.logo.logoTile)+'<span>Use as workspace logo<small>'+esc(g.logo.name)+'</small></span></label>':'';
    return '<div class="si-current">'+current+'<button type="button" class="btn outline" data-logo-toggle aria-expanded="false">'+
      (g.logo?'Change logo':'Choose logo')+'</button></div><div class="si-options" hidden></div>';
  }
  async function showOptions(g,grid,start=0){
    const items=g.files.filter(eligible),batch=items.slice(start,start+6);
    const cards=batch.map(f=>{
      const option=document.createElement('button');
      option.type='button';option.disabled=true;option.dataset.logoIndex=g.files.indexOf(f);
      option.setAttribute('aria-pressed',String(f===g.logo&&g.useLogo));
      const card=document.createElement('div');
      card.className='si-candidate';
      option.setAttribute('aria-label',f.name);
      option.textContent='Loading…';
      card.append(option,document.createTextNode(f.name));
      grid.append(card);
      return {card,option,f};
    });
    for(const {card,option,f} of cards){
      if(!grid.isConnected||grid.hidden)return;
      try{
        const tile=await previewLogo(g,f);
        if(!grid.isConnected||grid.hidden||!tile)return;
        option.innerHTML=logoImage(tile);
        if(f===g.logo&&g.useLogo)card.insertAdjacentHTML('beforeend','<small>Selected</small>');
        option.disabled=false;
      }catch{option.textContent='Unavailable';}
    }
    if(items.length>start+6)grid.insertAdjacentHTML('beforeend','<button type="button" class="btn outline" data-more-logos="'+(start+6)+'">Show more</button>');
  }
  async function add(g,f){
    const path=g.id+'/'+crypto.randomUUID()+'.'+f.ext;
    const digest=await hash(new Blob([g.id,f.hash]));
    const id=digest.slice(0,32).replace(/^(........)(....)(....)(....)(.*)$/,'$1-$2-$3-$4-$5');
    const original=await f.read();
    unwrap(await bucket().upload(path,original,{contentType:f.mime,cacheControl:'3600',upsert:false}));
    const row={id,organization_id:g.id,name:f.name.slice(0,160),category:labels[f.category],
      library_category:f.category,file_path:path,original_filename:f.name,mime_type:f.mime,
      size_bytes:f.size,approved:true,uploaded_by:state.userId};
    // A unique index permits only one primary per company. Never unset another admin's choice.
    row.is_primary_logo=Boolean(g.useLogo&&g.logo===f&&!g.hasLogo);
    const insert=()=>sb.from('brand_assets').insert(row).select('updated_at').single();
    let {data,error}=await insert();
    if(row.is_primary_logo&&error?.code==='23505'){
      row.is_primary_logo=false;
      ({data,error}=await insert());
    }
    if(error){
      // Definitive rejection only. A lost network response may mean the insert committed.
      if(/^\d{5}$/.test(error.code)){
        unwrap(await bucket().remove([path]));
        if(error.code==='23505'){
          const existing=unwrap(await sb.from('brand_assets').select('file_path').eq('organization_id',g.id).eq('id',id).single());
          if(await hash(unwrap(await bucket().download(existing.file_path)))===f.hash){f.skip='Already in library';return;}
        }
      }
      throw error;
    }
    f.saved={id,path,time:data.updated_at,primary:row.is_primary_logo};
    brandPreviews.warm(row,original);
  }
  async function undo(g,f){
    const {id,path,time}=f.saved;
    if(!f.removed){
      const rows=unwrap(await sb.from('brand_assets').delete().eq('organization_id',g.id)
        .eq('id',id).eq('file_path',path).eq('uploaded_by',state.userId).eq('updated_at',time)
        .eq('is_primary_logo',f.saved.primary).select('id'));
      if(!rows.length)throw Error('Kept because the file changed or access was removed.');
      f.removed=true;
    }
    unwrap(await bucket().remove([path]));
    f.saved=null;f.skip='Removed';f.issue='';
  }
  function chooseColors(g){
    const defaults={primary_color:'#0F2D24',secondary_color:'#7A9B87'};
    g.colors=Object.fromEntries(g.palette.map((v,i)=>[i?'secondary_color':'primary_color',v.hex]));
    g.useColors=(!g.original||g.original.settings)&&Object.keys(g.colors).length>0&&
      Object.keys(g.colors).every(k=>!g.original?.[k]||g.original[k].toUpperCase()===defaults[k]);
  }
  async function applyColors(g){
    let query=sb.from('organizations').update(g.colors).eq('id',g.id);
    if(g.original)for(const k of Object.keys(g.colors)){
      query=g.original[k]==null?query.is(k,null):query.eq(k,g.original[k]);
    }
    const org=unwrap(await query.select('id,primary_color,secondary_color').single());
    if(org.id===state.organization.id){Object.assign(state.organization,org);applyOrganizationTheme();}
    g.applied=true;
  }
  async function quickInbox(){
    const workspace=state.organization.id,actor=state.userId;
    const active=()=>state.userId===actor&&state.organization.id===workspace&&state.isAdmin&&!state.delegatedAccess;
    const dlg=document.createElement('dialog');
    dlg.className='smart-import';
    dlg.setAttribute('aria-label','Quick uploads');
    dlg.innerHTML='<header><h2>Quick uploads</h2><button aria-label="Close">×</button></header><div class="si-body"></div><div role="alert"></div>';
    document.body.append(dlg);
    const body=dlg.querySelector('.si-body'),error=dlg.querySelector('[role=alert]');
    dlg.querySelector('button').onclick=()=>dlg.close();
    dlg.onclose=()=>dlg.remove();dlg.showModal();
    let busy=false,items=[];
    async function call(action,entry){
      if(!active())throw Error('Workspace changed.');
      const data=unwrap(await sb.rpc('quick_inbox',{workspace,action,entry}));
      if(!active()||!dlg.open)throw Error('Review closed.');
      return data;
    }
    async function run(fn){
      if(busy)return;
      busy=true;error.textContent='';
      try{await fn();}catch(e){error.textContent=e.message||'Refresh and try again.';}finally{busy=false;}
    }
    async function refresh(action='list',entry){
      const data=await call(action,entry);
      items=data.items;
      body.innerHTML='<label>QQP upload link<input readonly></label><p>Anyone with this link can submit. Only QQP admins can see this inbox.</p>'+
        '<div class="import-entry"><button class="btn" data-copy>Copy link</button><button class="btn outline" data-rotate>Replace link</button></div>'+
        '<h3>Submissions ('+items.length+')</h3><p>Check the sender and artwork before importing. Remove submissions when finished.</p>'+
        items.map((s,i)=>'<section data-entry="'+i+'"><strong>'+esc(s.company)+'</strong><p>'+esc(s.contact)+' · '+esc(s.email)+'<br>'+esc(new Date(s.created).toLocaleString())+'</p>'+
          '<p>'+esc(s.note)+'</p><p>'+s.names.map((n,j)=>'<button type="button" class="btn outline" data-download="'+j+'">Download '+esc(n)+'</button>').join(' ')+'</p><div class="import-entry">'+
          '<button class="btn" data-review>'+(s.names.length?'Review artwork':'Add client')+'</button><button class="btn outline" data-remove>Remove</button></div></section>').join('');
      body.querySelector('input').value=location.origin+'/upload.html#'+data.token;
    }
    body.onclick=e=>{
      const b=e.target.closest('button');
      if(!b||busy||!active())return;
      run(async()=>{
        if(b.hasAttribute('data-copy')){
          const field=body.querySelector('input');field.select();
          try{await navigator.clipboard.writeText(field.value);b.textContent='Copied';}
          catch{b.textContent='Copy selected link';}
          return;
        }
        if(b.hasAttribute('data-rotate')){
          if(confirm('Replace this upload link? The current link will stop working immediately.'))await refresh('rotate');
          return;
        }
        const s=items[b.closest('section').dataset.entry];
        if(b.hasAttribute('data-remove')){
          if(confirm('Permanently remove this submission from the inbox? Imported files will be kept.'))await refresh('delete',s.id);
          return;
        }
        if(!s.names.length){
          dlg.close();agencyWorkspace.showCreateClient=true;show('clients');
          document.getElementById('clientName').value=s.company;return;
        }
        const original=b.textContent;b.textContent='Loading…';
        const manifest=await call('files',s.id),files=[];
        const valid=()=>active()&&dlg.open;
        for(const [file_index,f] of manifest.entries()){
          if(b.hasAttribute('data-download')&&file_index!==Number(b.dataset.download))continue;
          files[file_index]=await readUpload(f,{workspace,relationship_id:null,client_mode:false,entry:s.id,file_index},valid);
        }
        if(!valid())return;
        b.textContent=original;
        if(b.hasAttribute('data-download')){
          const f=files[b.dataset.download],a=document.createElement('a');
          a.href=URL.createObjectURL(f);a.download=f.name;a.click();
          setTimeout(()=>URL.revokeObjectURL(a.href),30000);return;
        }
        dlg.close();openImport(true,{files,company:s.company});
      });
    };
    body.textContent='Loading submissions…';
    await run(()=>refresh());
  }
  document.addEventListener('click',event=>{
    if(event.target.closest('[data-quick-inbox]')&&state.organization?.id==='103bfc08-181f-421d-ad78-1be52342452a'&&state.isAdmin&&!state.delegatedAccess&&!document.querySelector('.smart-import')){
      quickInbox();return;
    }
    const trigger=event.target.closest('[data-smart-import]');
    if(!trigger||!state.isAdmin||document.querySelector('.smart-import'))return;
    const agency=trigger.dataset.smartImport==='agency';
    if(agency&&(state.delegatedAccess||state.organization.organization_type!=='partner'))return;
    if(state.delegatedAccess&&!state.delegatedAccess.grant.can_manage_brand)return;
    openImport(agency);
  });
  function openImport(agency,incoming){
    const host=state.organization,actor=state.userId;
    const dlg=document.createElement('dialog');dlg.className='smart-import';dlg.setAttribute('aria-labelledby','import-title');
    dlg.innerHTML='<header><div><small>'+esc(host.name)+'</small><h2 id="import-title">Smart import</h2></div><button data-close aria-label="Close import">×</button></header><div class="si-body"></div><div role="alert"></div><footer></footer>';
    document.body.append(dlg);
    const $=s=>dlg.querySelector(s), body=$('.si-body'),footer=$('footer');
    const btn=(action,title,main=false)=>'<button class="btn '+(main?'':'outline')+'" data-action="'+action+'">'+title+'</button>';
    let bulk=false,duplicates=0,folders=[],groups=[],ignored=[],busy=false,changed=false,clients=[],stage='pick';
    const all=()=>groups.flatMap(g=>g.files);
    const selected=f=>!f.skip&&f.include&&!f.saved;
    const hasWork=g=>!bulk||g.files.some(f=>selected(f)||f.saved);
    const classification=g=>hasWork(g)&&g.profile&&!g.profileSaved&&(g.profile.industry||g.profile.specialty)&&(g.id||g.files.some(selected));
    const changes=g=>classification(g)||hasWork(g)&&g.useColors&&!g.applied&&(g.id||g.files.some(selected));
    function status(message){
      body.innerHTML='<p role="status">'+esc(message)+'</p>';footer.replaceChildren();
    }
    async function run(fn){
      if(busy)return;
      busy=true;$('[data-close]').disabled=true;$('[role=alert]').textContent='';
      try{await fn();}
      catch(e){$('[role=alert]').textContent=e.message||'Check your connection and try again.';
        footer.innerHTML=btn('reset','Start over');}
      finally{busy=false;$('[data-close]').disabled=false;}
    }
    function pick(){
      stage='pick';incoming=null;folders=[];groups=[];ignored=[];
      body.innerHTML=(agency?'<label>What’s in the folder?<select id="si-mode"><option value="single">One client</option><option value="bulk">Multiple clients, one folder each</option></select></label>':'')+
        '<div class="si-drop"><h3>Drop a folder or ZIP here</h3><p>Ditto will sort your files, check for duplicates and suggest a workspace logo and colors. Review everything before saving.</p><div class="import-entry">'+
        btn('folder','Choose folder',true)+btn('zip','Choose ZIP')+'</div></div><input hidden type="file" multiple webkitdirectory id="si-folder"><input hidden type="file" accept=".zip" id="si-zip">'+
        '<p>Up to 2,000 files, 50 MB each and 1 GB total. Only selected assets are saved to the shared brand library.</p>';
      footer.innerHTML=btn('close','Cancel');
    }
    function match(g){
      if(!agency)return host.id;
      const matches=clients.filter(o=>normalize(clean(o.name||''))===normalize(clean(g.name)));
      return matches.length===1?matches[0].id:matches.length?'':'new';
    }
    async function scan(input){
      const mode=$('#si-mode')?.value||'single';
      bulk=mode==='bulk';
      status('Reading files…');
      ({groups:folders,ignored}=await importFiles.scan(input,mode,(i,n)=>{$('[role=status]').textContent='Checking file '+i+' of '+n;}));
      if(agency){
        await loadAgencyData();
        clients=agencyWorkspace.clients.map(r=>({...agencyClientOrganization(r),id:r.client_organization_id,
          allowed:r.status==='active'&&r.access?.can_view&&r.access.can_manage_brand,settings:r.access?.can_manage_settings}));
      }else clients=[{...host,allowed:true,settings:!state.delegatedAccess||state.delegatedAccess.grant.can_manage_settings}];
      for(const g of folders){
        if(incoming){g.name=incoming.company;g.folder=incoming.company;g.dest='';}
        else g.dest=match(g);
      }
      // Go straight to a combined review when every destination is unambiguous.
      const resolved=folders.every(f=>f.dest==='new'?normalize(f.name):clients.some(c=>c.id===f.dest&&c.allowed));
      if(agency&&(!bulk||!resolved))destinations();else await review();
    }
    function destinations(){
      stage='dest';
      body.innerHTML='<h3>Confirm where files belong</h3><p>Choose an existing client or name a new one. Folders going to the same client will be combined for review. No invitations will be sent.</p>'+folders.map((g,i)=>
        '<section><strong>'+esc(g.folder||'Uploaded folder')+' · '+g.files.length+' files</strong><select aria-label="Destination '+(i+1)+'" data-dest="'+i+'"><option value="">Choose a client</option>'+
        clients.map(o=>'<option value="'+esc(o.id)+'" '+(g.dest===o.id?'selected ':'')+(o.allowed?'':'disabled')+'>'+esc(o.name||'Unavailable client')+(o.allowed?'':' (no access)')+'</option>').join('')+
        '<option value="new" '+(g.dest==='new'?'selected':'')+'>Create new client</option></select><input aria-label="New client name" maxlength="120" data-name="'+i+'" value="'+esc(g.name)+'" '+(g.dest==='new'?'':'hidden')+'></section>').join('');
      footer.innerHTML=btn('reset','Back')+btn('review','Review files',true);
    }
    async function review(){
      // Keep the original destinations editable when the user goes Back.
      const targets=new Map();
      for(const folder of folders){
        const o=clients.find(c=>c.id===folder.dest);
        const title=o?.name||clean(folder.name);
        if(!o?.allowed&&(folder.dest!=='new'||!normalize(title)||match(folder)!=='new')){
          $('[role=alert]').textContent='Choose an available client or a unique new name for '+folder.folder+'.';return;
        }
        const key=o?'client:'+o.id:'new:'+normalize(title);
        if(!targets.has(key))targets.set(key,{original:o,id:o?.id,title,files:[]});
        const group=targets.get(key);
        group.files.push(...folder.files);
      }
      stage='review';groups=[];duplicates=0;
      for(const g of targets.values()){
        // Prefer a logo over an uncategorized copy of the same artwork.
        g.files.sort((a,b)=>Number(b.category==='Logos')-Number(a.category==='Logos'));
        status('Checking library for '+g.title+'…');
        await compare(g);
        if(bulk){
          duplicates+=g.files.filter(f=>f.skip).length;
          g.files=g.files.filter(f=>!f.skip);
          if(!g.files.length)continue;
        }
        groups.push(g);
        const o=g.original;
        g.hint=industries.detect(g.title,o?.website,g.files);
        g.profile=(!o||o.settings&&!o.industry)?{industry:g.hint.auto?g.hint.industry:'',specialty:o?.specialty||(g.hint.auto?g.hint.specialty:'')}:null;
        for(const f of g.files)f.include=!f.skip&&!f.conflict;
        g.palette=await logoColors.detect(g.files.filter(f=>f.skip||f.include));
        chooseColors(g);g.manualLogo=false;g.useLogo=true;await suggestLogo(g);
        if(incoming){g.useLogo=false;g.useColors=false;g.profile=null;}
      }
      draw();
    }
    function palette(g,i){
      if(!g.palette.length)return '<p>No reliable logo colors found. Brand colors will stay unchanged.</p>';
      return '<h4>Suggested brand colors</h4><div class="si-palette">'+g.palette.map((v,j)=>{
        const k=j?'secondary_color':'primary_color';
        return '<label><input type="color" aria-label="'+(j?'Secondary':'Primary')+' color" data-color="'+k+'" value="'+g.colors[k]+'"><span>'+(j?'Secondary':'Primary')+' <b>'+esc(g.colors[k])+'</b><small>'+v.sources.length+' logo'+(v.sources.length===1?' · check shade':'s')+'</small></span></label>';
      }).join('')+'</div><details><summary>View logo sources</summary>'+g.palette.map(v=>'<p>'+v.hex+' · '+v.sources.map(esc).join(', ')+'</p>').join('')+'</details>'+
      (!g.original||g.original.settings?'<label class="si-check"><input type="checkbox" data-apply '+(g.useColors?'checked':'')+'>Apply colors to '+esc(g.title)+(g.original?'’s workspace theme':'')+'</label>':'<p>A settings admin can update these colors.</p>');
    }
    function fileRows(g){
      const regular=[],conflicts=[];
      g.files.forEach((f,j)=>{
        const rows=bulk&&f.conflict?conflicts:regular;
        rows.push('<div class="si-file" data-file="'+j+'"><input type="checkbox" aria-label="Include '+esc(f.name)+'" '+(f.include?'checked ':'')+(f.skip?'disabled':'')+'>'+
        (f.thumb?'<img alt="" src="'+f.thumb+'">':'<small>'+esc(f.ext.toUpperCase())+'</small>')+'<span>'+esc(f.name)+'<small>'+esc(f.skip||(f.conflict?'Same name, different file · select to keep both':'Ready to add'))+'</small></span>'+
        (f.skip?'<span>'+esc(f.category)+'</span>':'<select aria-label="Category for '+esc(f.name)+'">'+Object.keys(labels).map(c=>'<option '+(c===f.category?'selected':'')+'>'+c+'</option>').join('')+'</select>')+'</div>');
      });
      return (regular.length?'<h4>Brand files</h4>'+regular.join(''):'')+
        (conflicts.length?'<details class="si-conflicts" '+(g.conflictsOpen?'open':'')+'><summary>Same name, different contents ('+conflicts.length+')</summary>'+conflicts.join('')+'</details>':'');
    }
    function draw(){
      const empty=bulk&&!groups.length?'<h3>Everything is up to date</h3><p>No new clients or files to import.</p>':'';
      body.innerHTML=empty+groups.map((g,i)=>'<section data-group="'+i+'"><h3>'+esc(g.title)+(g.id?(bulk?' · Existing client':''):' · New client')+'</h3>'+(g.profile?industries.fields(g.profile,g.hint):'')+palette(g,i)+'<div data-logo-picker>'+logoChoice(g)+'</div>'+
        fileRows(g)+'</section>').join('')+
        (ignored.length?'<details><summary>'+ignored.length+' files skipped</summary>'+ignored.map(([p,r])=>'<p>'+esc(p)+' · '+esc(r)+'</p>').join('')+'</details>':'');
      footer.innerHTML='<span role="status"></span>'+btn(agency?'dest':'reset',bulk?'Edit destinations':'Back')+btn('save','Import',true);
      count();
    }
    function count(){
      const n=all().filter(selected).length, dup=duplicates+all().filter(f=>f.skip).length, color=groups.some(changes);
      const save=$('[data-action=save]');
      save.textContent=n?'Import '+n+(n===1?' file':' files'):color?'Save settings':'Done';
      $('footer span').textContent=dup+' duplicate'+(dup===1?'':'s')+' skipped · '+n+' to add';
    }
    async function save(){
      if(!all().some(selected)&&!groups.some(changes)){dlg.close();return;}
      stage='results';
      const total=all().filter(selected).length;
      let done=0;
      for(const g of groups){
        if(!g.files.some(selected)&&!changes(g))continue;
        status('Verifying '+g.title+'…');
        g.issue='';
        try{
          if(state.userId!==actor||state.organization.id!==host.id)throw Error('Workspace changed. Start again.');
          const planned=g.files.filter(selected),allowed=new Set(planned.filter(f=>f.conflict));
          if(!g.id){
            g.id=unwrap(await sb.rpc('smart_import_client',{agency:host.id,client_name:g.title}));changed=true;
          }
          await compare(g);
          for(const f of planned){
            done++;f.issue='';
            if(f.skip)continue;
            if(f.conflict&&!allowed.has(f)){f.skip='Name changed in library. Review again.';continue;}
            status(g.title+' · Saving '+done+' of '+total+' · '+f.name);
            try{await add(g,f);changed=true;}catch(e){f.issue=e.message||'Upload failed';}
          }
          if(classification(g)){
            const patch={industry:g.profile.industry||null};
            if(!g.original?.specialty&&g.profile.specialty.trim())patch.specialty=g.profile.specialty.trim();
            let update=sb.from('organizations').update(patch).eq('id',g.id);
            update=g.original?.industry==null?update.is('industry',null):update.eq('industry',g.original.industry);
            if(patch.specialty)update=update.is('specialty',null);
            const saved=unwrap(await update.select('id,industry,specialty').single());
            if(state.organization.id===g.id)Object.assign(state.organization,saved);
            g.profileSaved=true;changed=true;
          }
          if(hasWork(g)&&g.useColors&&!g.applied&&!g.files.some(f=>f.issue)){await applyColors(g);changed=true;}
        }catch(e){g.issue=e.message||'Could not verify the library. Try again.';}
      }
      results();
    }
    function results(){
      const saved=all().filter(f=>f.saved);
      body.innerHTML='<h3>Import summary</h3>'+(duplicates?'<p>'+duplicates+' duplicate file'+(duplicates===1?'':'s')+' skipped</p>':'')+groups.filter(g=>hasWork(g)||g.issue||g.files.some(f=>f.issue||f.removed||f.skip)).map(g=>'<section><strong>'+esc(g.title)+'</strong>'+'<p>'+g.files.filter(f=>f.saved&&!f.removed).length+' added · '+g.files.filter(f=>f.skip||!f.include).length+' skipped'+(g.logo?.saved?.primary&&!g.logo.removed?' · Workspace logo set to '+esc(g.logo.name):'')+(g.applied?' · Colors updated':'')+(g.profileSaved?' · Classification saved':'')+'</p>'+
        (g.issue?'<p class="error">'+esc(g.issue)+'</p>':'')+g.files.filter(f=>f.issue||f.skip?.startsWith('Name changed')).map(f=>'<p class="error">'+esc(f.name)+' · '+esc(f.issue||f.skip)+'</p>').join('')+'</section>').join('')+
        (saved.length?'<p>Undo removes only unchanged files added by this import. Companies and their settings are kept.</p>':'');
      footer.innerHTML=(saved.length?btn('undo','Undo files'):'')+(stage!=='undo'&&(all().some(selected)||groups.some(changes))?btn('save','Retry failed'):'')+btn('close','Done',true);
    }
    dlg.addEventListener('change',e=>{
      const el=e.target;
      if(el.type==='file'&&el.files.length)return run(()=>scan([...el.files]));
      if(el.hasAttribute('data-dest')){
        folders[el.dataset.dest].dest=el.value;el.nextElementSibling.hidden=el.value!=='new';return;
      }
      const section=el.closest('[data-group]');
      if(!section)return;
      const g=groups[section.dataset.group],row=el.closest('[data-file]');
      if(el.closest('.industry-fields')){
        if(el.name==='industry'||el.name==='specialty')g.profile[el.name]=el.value;
        count();return;
      }
      const picker=section.querySelector('[data-logo-picker]');
      if(el.hasAttribute('data-use-logo')){
        g.useLogo=el.checked;
        if(picker.querySelector('[aria-expanded=true]'))picker.querySelector('[data-logo-toggle]').click();
        return;
      }
      if(row){
        g.conflictsOpen=Boolean(section.querySelector('.si-conflicts[open]'));
        const f=g.files[row.dataset.file];
        const wasEligible=eligible(f);
        const affectsPalette=['Logos','Icons'].includes(f.category)||['Logos','Icons'].includes(el.value);
        if(el.type==='checkbox')f.include=el.checked;
        else f.category=el.value;
        if(affectsPalette){
          const scroll=body.scrollTop;
          return run(async()=>{status('Updating color suggestions…');g.palette=await logoColors.detect(g.files.filter(f=>f.skip||f.include));
            chooseColors(g);if(incoming)g.useColors=false;await suggestLogo(g);draw();body.scrollTop=scroll;});
        }
        if(!g.hasLogo&&(wasEligible||eligible(f))){
          if(g.logo===f&&!eligible(f)){g.logo=null;g.manualLogo=false;g.useLogo=false;}
          picker.innerHTML=logoChoice(g);
        }
      }else if(el.dataset.color){
        g.colors[el.dataset.color]=el.value.toUpperCase();el.nextElementSibling.querySelector('b').textContent=el.value.toUpperCase();
      }else g.useColors=el.checked;
      count();
    });
    dlg.addEventListener('input',e=>{
      if(e.target.name==='specialty'){groups[e.target.closest('[data-group]').dataset.group].profile.specialty=e.target.value;count();}
      if(e.target.hasAttribute('data-name'))folders[e.target.dataset.name].name=clean(e.target.value);});
    dlg.addEventListener('dragover',e=>e.preventDefault());
    dlg.addEventListener('drop',e=>{
      e.preventDefault();if(stage!=='pick'||busy)return;
      const entries=[...e.dataTransfer.items].map(i=>i.webkitGetAsEntry?.()).filter(Boolean);
      const files=entries.length?entries:[...e.dataTransfer.files];
      run(()=>scan(files));
    });
    dlg.addEventListener('click',e=>{
      const b=e.target.closest('button');if(!b||busy)return;
      const picker=b.closest('[data-logo-picker]');
      if(picker){
        const g=groups[b.closest('[data-group]').dataset.group];
        const grid=picker.querySelector('.si-options');
        if(b.hasAttribute('data-logo-toggle')){
          if(!grid.hidden){picker.innerHTML=logoChoice(g);picker.querySelector('button').focus();return;}
          b.setAttribute('aria-expanded','true');b.textContent='Cancel';
          grid.hidden=false;
          grid.style.minHeight='144px';
          picker.scrollIntoView({block:'start'});
          showOptions(g,grid);
        }else if(b.dataset.moreLogos){
          b.remove();showOptions(g,grid,Number(b.dataset.moreLogos));
        }else if(b.dataset.logoIndex){
          const f=g.files[b.dataset.logoIndex];
          if(!eligible(f)||!f.logoTile)return;
          g.logo=f;g.manualLogo=true;g.useLogo=true;
          picker.innerHTML=logoChoice(g);picker.querySelector('button').focus();
        }
        return;
      }
      const a=b.dataset.action;
      if(b.hasAttribute('data-close')||a==='close')return dlg.close();
      if(a==='zip'||a==='folder')return $('#si-'+a).click();
      run(async()=>{
        if(a==='reset')pick();
        if(a==='dest')destinations();
        if(a==='review')await review();
        if(a==='save')await save();
        if(a==='undo'&&confirm('Remove the files added by this import? Company accounts and settings will stay.')){
          stage='undo';status('Removing imported files…');
          for(const g of groups)for(const f of g.files)if(f.saved){
            try{await undo(g,f);}catch(e){f.issue=e.message;}
          }
          results();
        }
      });
    });
    dlg.oncancel=e=>{if(busy)e.preventDefault();};
    dlg.onclose=async()=>{
      dlg.remove();
      if(!changed||host.id!==state.organization.id)return;
      try{if(agency)await loadAgencyData();else await loadLibraryState();
        if(['home','clients','brandkit'].includes(state.currentView))show(state.currentView);
      }catch{alert('Refresh the page to see your changes.');}
    };
    dlg.showModal();
    if(incoming)run(()=>scan(incoming.files));else pick();
  }
})();
