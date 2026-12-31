// Thumbnails are authenticated proofs. Never create downloads or approval requests here.
function designGallery(items,filters){
  const categories=[...new Set(items.map(t=>t.library_category||'General'))].sort();
  const recent=new Set((state.recentGeneratedAssets||[]).map(x=>x.template_id));
  return `<section class="design-picker">${filters?`<div class="design-filters">
    <input type="search" aria-label="Find a template" placeholder="Find a template">
    <select aria-label="Template category"><option value="">All categories</option>${categories.map(c=>`<option>${html(c)}</option>`).join('')}</select>
    <select aria-label="Show templates"><option value="">All templates</option><option value="saved">Saved</option><option value="recent">Recently used</option></select></div>`:''}
    <div class="design-grid">${items.map(t=>`<article data-recent="${recent.has(t.id)}" data-category="${html(t.library_category||'General')}">
      <button type="button" data-art-thumb="${html(t.id)}" data-personalize-template="${html(t.id)}" aria-label="Preview ${html(t.name)}">${html(t.library_category||'General')}</button>
      <strong>${html(t.name)}</strong><small>${t.production_spec?.review?'Approval required':'Direct download'} · ${html((t.production_spec?.format||'pdf').toUpperCase())}</small>
      <div><button type="button" class="btn" data-personalize-template="${html(t.id)}">Personalize</button> ${libraryToggleButton('template',t.id)}</div></article>`).join('')}</div>
      <p hidden role="status">No matches. Try another category or search.</p></section>`;
}
(()=>{
  content.addEventListener('input',e=>{
    const bar=e.target.closest('.design-filters');
    if(!bar)return;
    const [query,category,scope]=bar.children;
    let count=0;
    for(const card of bar.parentElement.querySelectorAll('article')){
      card.hidden=!!((category.value&&card.dataset.category!==category.value)||
        (scope.value==='recent'&&card.dataset.recent!=='true')||
        (scope.value==='saved'&&!card.querySelector('[aria-pressed=true]'))||
        !card.textContent.toLowerCase().includes(query.value.trim().toLowerCase()));
      if(!card.hidden)count++;
    }
    bar.parentElement.querySelector('[role=status]').hidden=!!count;
  });
  const cache=new Map(),queue=[],watched=new WeakSet();
  let running=0,scope;
  const identity=()=>JSON.stringify([state.userId,state.organization?.id,state.previewAsUser,state.delegatedAccess?.relationshipId,state.profile]);
  async function next(){
    while(queue.length&&running<2){
      const node=queue.shift(),id=node.dataset.artThumb;
      if(!node.isConnected||!node.getClientRects().length){if(node.isConnected)observer.observe(node);continue}
      const t=state.templates.find(x=>x.id===id&&x.status==='published');
      if(!t)continue;
      const owner=identity();
      if(owner!==scope){cache.clear();scope=owner}
      const key=id+':'+t.revision+':'+t.updated_at;
      running++;
      try{
        if(!cache.has(key)){
          if(cache.size>=32)cache.delete(cache.keys().next().value);
          cache.set(key,templateRequest('thumbnail',{template_id:id}));
        }
        const data=await cache.get(key);
        if(!node.isConnected||identity()!==owner||!data.image)continue;
        const img=new Image();
        img.alt=data.personalized?'Personalized sample':'Original design';
        img.src='data:image/png;base64,'+data.image;
        node.replaceChildren(img);
        if(!data.personalized)node.title='Original design · Personalize to fill in missing details';
      }catch{cache.delete(key);node.title='Open the template to see its artwork'}
      finally{running--}
    }
  }
  const observer=new IntersectionObserver(entries=>{
    for(const e of entries)if(e.isIntersecting){observer.unobserve(e.target);queue.push(e.target)}
    next();
  });
  new MutationObserver(changes=>{
    for(const c of changes)for(const el of c.addedNodes)if(el.nodeType===1){
      for(const n of [el,...el.querySelectorAll('[data-art-thumb]')]){
        if(n.hasAttribute('data-art-thumb')&&!watched.has(n)){watched.add(n);observer.observe(n)}
      }
    }
  }).observe(content,{subtree:true,childList:true});
})();
content.addEventListener('input',event=>{
  if(!event.target.matches('[data-art-search]')||state.delegatedAccess||!state.isAdmin)return;
  const term=event.target.value.trim().toLowerCase(),results=content.querySelector('[data-art-results]');
  results.hidden=!term;results.replaceChildren();
  if(!term)return;
  const matches=[];
  for(const c of agencyWorkspace.clients){
    if(c.status!=='active'||!c.access?.can_view)continue;
    const name=agencyClientOrganization(c)?.name||'Client';
    if(name.toLowerCase().includes(term))matches.push(`<button class="dash-jump" data-client-details="${html(c.id)}">${html(name)}</button>`);
    if(c.access.can_manage_brand)for(const a of agencyWorkspace.brandAssets){
      if(a.organization_id===c.client_organization_id&&[a.name,a.original_filename].join(' ').toLowerCase().includes(term))
        matches.push(`<button class="dash-jump" data-incoming="${html(c.id)}" data-open-art="${html(a.id)}">${html(name)} · ${html(a.name)}</button>`);
    }
  }
  results.innerHTML=matches.slice(0,20).join('')||(term?'No matching client or file.':'');
  if(matches.length>20)results.insertAdjacentHTML('beforeend','<small>Showing 20 results. Refine your search.</small>');
});
content.addEventListener('click',async event=>{
  const button=event.target.closest('[data-incoming]');
  if(!button||state.delegatedAccess||!state.isAdmin)return;
  const c=agencyWorkspace.clients.find(r=>r.id===button.dataset.incoming&&r.access?.can_manage_brand);
  if(!c)return;
  button.disabled=true;
  try{
    await activateManagedClient(c);
    if(state.delegatedAccess?.relationshipId!==c.id)return;
    library.categoryFilter=button.dataset.openArt?'All':'Client Uploads';
    show('brandkit');
    if(button.dataset.openArt){
      const preview=[...content.querySelectorAll('[data-asset-preview]')].find(b=>b.dataset.assetPreview===button.dataset.openArt);
      if(preview){preview.closest('details')?.setAttribute('open','');preview.click()}
      else document.getElementById('brand-success').textContent='Preview unavailable. Check the library for the original.';
    }else{
      const root=content.querySelector('[data-upload-review]');
      if(root)root.dataset.focusFile=button.dataset.fileKey;
    }
  }catch(e){alert(e.message||'Reopen the client to check access.')}
  finally{button.disabled=false}
});
