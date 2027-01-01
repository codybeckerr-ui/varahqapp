// The source PDF remains in private template storage. Rendering previews is local.
const fixedPDF=(()=>{
  const lookup=id=>state.templates.find(t=>t.id===id&&t.organization_id===state.organization.id);
  const active=t=>lookup(t.id)===t&&(state.isAdmin||t.status==='published');
  async function original(t){
    if(!active(t)||t.master_file_path!==state.organization.id+'/'+t.id+'/master.pdf')throw Error('Reopen the template to check access.');
    const {data,error}=await sb.storage.from('template-masters').download(t.master_file_path);
    if(error||!data||!active(t))throw Error('Could not open this PDF. Refresh the library and check access.');
    return data;
  }
  function save(t,file){
    const url=URL.createObjectURL(file),a=document.createElement('a');
    a.download=t.name.replace(/\.pdf$/i,'').replace(/[^\p{L}\p{N} ._()-]/gu,'_')+'.pdf';
    a.href=url;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
  async function thumbnail(t){
    const source=await brandPreviews.openSource({original_filename:'master.pdf'},await original(t));
    try{return {image:(await source.page(1,440)).toDataURL('image/png').split(',')[1]}}
    finally{await source.close()}
  }
  async function review(id){
    const t=lookup(id);
    if(document.querySelector('[data-fixed-dialog]'))return;
    if(!t||!active(t)){alert('Reopen Templates to refresh your workspace and check PDF access.');return}
    const live=t.status==='published',admin=state.isAdmin;
    if(live&&!t.download_only)return;
    const dialog=document.createElement('dialog');
    dialog.dataset.fixedDialog='';
    dialog.style.cssText='width:min(740px,94vw);max-height:90dvh;overflow:auto;border:none;border-radius:16px;padding:20px;color:var(--ink)';
    dialog.innerHTML='<button class="btn outline" style="float:right" data-close>Close</button><small>Download only · PDF</small><h2 style="overflow-wrap:anywhere">'+html(t.name)+'</h2>'+
      '<p>Everyone with access gets the original PDF, including every page. No personalization, resizing or added bleed.</p>'+
      '<div data-page></div><div class="workflow-actions"><button class="btn outline" data-back hidden>Previous</button><span data-count></span><button class="btn outline" data-next hidden>Next</button></div>'+
      '<p role="status">Opening PDF…</p><div class="workflow-actions"><button class="btn outline" data-get disabled>Download PDF</button>'+
      (admin&&!live?'<button class="btn" data-publish disabled>Publish download only</button>':'')+
      (admin&&t.download_only?'<button class="btn outline" data-revert>'+(live?'Return to draft':'Switch to personalization')+'</button>':'')+'</div>';
    document.body.append(dialog);dialog.showModal();
    const q=s=>dialog.querySelector(s),status=q('[role=status]');
    let source,page=1;
    q('[data-close]').onclick=()=>dialog.close();
    dialog.onclose=()=>{source?.close();dialog.remove()};
    async function change(publish){
      if(!active(t)||!state.isAdmin)return;
      if(!publish&&live&&!confirm('Remove this PDF from the team gallery and return it to drafts?'))return;
      const buttons=dialog.querySelectorAll('button');
      buttons.forEach(b=>b.disabled=true);
      try{
        const {error}=await sb.rpc('set_download_template',{p_id:id,p_revision:t.revision,p_publish:publish});
        if(error)throw error;
        if(state.organization.id!==t.organization_id)return;
        await loadTemplates();
        dialog.close();show('templates');
        content.insertAdjacentHTML('afterbegin','<p class="notice" role="status">'+(publish?'Published as a download-only PDF.':'Private draft ready for setup.')+'</p>');
      }catch(e){status.textContent=e.message||'Reopen this template and try again.'}
      finally{buttons.forEach(b=>b.disabled=false)}
    }
    if(q('[data-revert]'))q('[data-revert]').onclick=()=>change(false);
    async function render(n){
      const back=q('[data-back]'),next=q('[data-next]');
      back.disabled=next.disabled=true;
      try{
        const image=await source.page(n,1200);
        image.style.cssText='display:block;max-width:100%;max-height:47vh;margin:10px auto;object-fit:contain';
        q('[data-page]').replaceChildren(image);page=n;
        q('[data-count]').textContent='Page '+page+' of '+source.count;
        back.hidden=next.hidden=source.count===1;
        status.textContent=live?'':'Check the original before sharing it with your team.';
        const publish=q('[data-publish]');
        if(publish){publish.disabled=false;publish.onclick=()=>change(true)}
      }catch{status.textContent='Preview unavailable. Check the PDF and reopen it.'}
      finally{back.disabled=page<=1;next.disabled=page>=source.count}
    }
    try{
      const file=await original(t);
      if(!dialog.open)return;
      q('[data-get]').disabled=false;q('[data-get]').onclick=()=>save(t,file);
      source=await brandPreviews.openSource({original_filename:'master.pdf'},file);
      if(!dialog.open){await source.close();return}
      q('[data-back]').onclick=()=>render(page-1);
      q('[data-next]').onclick=()=>render(page+1);
      await render(1);
    }catch{status.textContent='Cannot preview this file. Check that the PDF opens without a password.'}
  }
  content.addEventListener('change',e=>{
    if(e.target.id!=='templateMode')return;
    const fixed=e.target.value==='download';
    const editor=e.target.form.querySelector('[data-editor]');
    if(editor){editor.hidden=fixed;editor.style.display=fixed?'none':''}
    document.getElementById('templateUploadButton').textContent=fixed?'Preview original PDF':'Create private draft';
  });
  content.addEventListener('click',async e=>{
    const b=e.target.closest('[data-fixed-preview],[data-fixed-get]');
    if(!b)return;
    if(b.dataset.fixedPreview)return review(b.dataset.fixedPreview);
    const t=lookup(b.dataset.fixedGet);
    if(!t?.download_only||t.status!=='published')return;
    b.disabled=true;
    try{save(t,await original(t))}catch(err){alert(err.message)}
    finally{b.disabled=false}
  });
  return {review,thumbnail};
})();
