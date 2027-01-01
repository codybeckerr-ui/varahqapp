const library = { generatedAssets: [], busy: false, categoryFilter: 'All' };

function personalItem(type, id) {
  const column = {brand_asset:'brand_asset_id', template:'template_id', generated_asset:'generated_asset_id'}[type];
  return state.personalItems.find(item => item[column] === id);
}

function libraryToggleButton(type, id) {
  if (state.delegatedAccess) return '';
  const saved = Boolean(personalItem(type, id));
  return `<button type="button" class="btn outline save-button ${saved?'saved':''}" data-library-type="${type}" data-library-id="${id}" aria-pressed="${saved}">${saved?'★ Saved':'☆ Save'}</button>`;
}

async function loadLibraryState() {
  const [assetsResult, personalResult] = await Promise.all([
    sb.from('brand_assets').select('id,organization_id,name,description,category,library_category,file_path,original_filename,mime_type,size_bytes,approved,is_primary_logo,created_at,updated_at').eq('organization_id', state.organization.id).order('created_at', {ascending:false}),
    state.delegatedAccess ? Promise.resolve({data:[],error:null}) : sb.from('personal_library_items').select('id,brand_asset_id,template_id,generated_asset_id,created_at').eq('organization_id', state.organization.id).eq('user_id', state.userId).order('created_at', {ascending:false})
  ]);
  if (assetsResult.error || personalResult.error) throw assetsResult.error || personalResult.error;
  state.allBrandAssets = assetsResult.data || [];
  state.brandAssets = state.isAdmin ? [...state.allBrandAssets] : state.allBrandAssets.filter(asset => asset.approved);
  state.personalItems = personalResult.data || [];
  await loadSavedGeneratedAssets();
  void applyOrganizationBranding();
}

async function loadSavedGeneratedAssets() {
  const ids = state.personalItems.map(item => item.generated_asset_id).filter(Boolean);
  if (!ids.length) { library.generatedAssets = []; return; }
  const {data, error} = await sb.from('generated_assets').select('id,file_path,output_format,created_at,templates(name)').in('id', ids);
  if (error) throw error;
  library.generatedAssets = data || [];
}

async function signedBrandUrl(asset, seconds=900, download=false) {
  const {data, error} = await sb.storage.from('brand-library').createSignedUrl(asset.file_path, seconds, download ? {download:asset.original_filename} : undefined);
  if (error) throw error;
  return data.signedUrl;
}

function canBeWorkspaceLogo(asset) {
  return asset.approved && (asset.category==='logo' && /\.(svg|ai|pdf|png|jpe?g|eps)$/i.test(asset.original_filename) ||
    ['icon','other'].includes(asset.category) && /\.(svg|ai|pdf|png|jpe?g)$/i.test(asset.original_filename));
}

function logoHelp(asset){
  return /\.ai$/i.test(asset.original_filename)
    ? 'Save the Illustrator file with “Create PDF Compatible File” enabled, or upload an SVG or PDF.'
    : 'This artwork couldn’t be displayed. Choose a readable image or an unlocked PDF with artwork on page 1.';
}

let logoRevision=0;
async function applyOrganizationBranding() {
  const revision=++logoRevision;
  const primary=state.brandAssets.find(asset=>asset.is_primary_logo);
  const org=state.organization;
  const shell=document.getElementById('shell');
  const pairs=['organizationLogo','mobileOrganizationLogo'].map(id=>[document.getElementById(id),document.getElementById(id==='organizationLogo'?'organizationLogoFallback':'mobileOrganizationFallback')]);
  const ditto=primary?.id==='0de1f05a-40c2-414d-a96f-cd6c3c79f946';
  shell.classList.toggle('ditto-agency',ditto);
  shell.classList.remove('light-artwork');
  for(const [image,fallback] of pairs){
    image.classList.add('hidden');
    image.removeAttribute('src');
    fallback.textContent=org.name;
    fallback.classList.remove('hidden');
  }
  if(!primary||primary.organization_id!==org.id)return;
  try{
    const tile=ditto?null:await brandPreviews.workspaceLogo(primary);
    if(revision!==logoRevision||state.organization?.id!==org.id)return;
    shell.classList.toggle('light-artwork',!!tile?.darkSurface);
    for(const [image,fallback] of pairs){
      image.onerror=()=>{
        if(revision!==logoRevision)return;
        image.classList.add('hidden');fallback.classList.remove('hidden');
      };
      image.src=ditto?(image.id==='organizationLogo'&&readableText(org.primary_color||'#0F2D24')==='#FFFFFF'?'/assets/ditto-reverse.svg':'/assets/ditto.svg'):tile.src;
      image.alt=ditto?'Ditto':org.name+' logo';
      image.classList.remove('hidden');fallback.classList.add('hidden');
    }
  }catch{
    // Keep the organization name visible when artwork is unavailable.
  }
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const assetPreview = brandPreviews.markup;

function brandCategory(asset) {
  const label=asset.library_category?.trim()||'General';
  return asset.category==='embroidery'||/embroid|stitch[ -]?out|sew[ -]?out/i.test(label)||
    /\.(emb|dst|exp|jef|pes)$|\bembroidery\b|stitch[ _-]?out|sew[ _-]?out/i.test(asset.original_filename||'')?'Embroidery':label;
}

function brandAssetCard(asset) {
  return `<article class="asset-card">${assetPreview(asset)}<div class="asset-body"><div class="template-meta"><strong>${html(asset.name)}</strong><span class="pill">${html(brandCategory(asset))}</span></div>${asset.is_primary_logo?'<small class="primary-label">Workspace logo</small>':''}${asset.description?`<p class="muted">${html(asset.description)}</p>`:''}<small class="muted">${html(asset.category)} · ${html(asset.original_filename)} · ${formatBytes(asset.size_bytes)}</small>${state.isAdmin?`<div class="category-editor"><input data-brand-category-input="${asset.id}" list="brandCardCategoryOptions" maxlength="80" value="${html(brandCategory(asset))}" aria-label="Category for ${html(asset.name)}"><button type="button" class="btn outline" data-save-brand-category="${asset.id}">Save category</button></div>`:''}<div class="workflow-actions"><button type="button" class="btn" data-brand-download="${asset.id}">Download</button>${studio.actions(asset)}${libraryToggleButton('brand_asset',asset.id)}${state.isAdmin&&canBeWorkspaceLogo(asset)&&!asset.is_primary_logo?`<button type="button" class="btn outline" data-primary-logo="${asset.id}">Use as workspace logo</button>`:''}${state.isAdmin?`<button type="button" class="btn outline danger-button" data-delete-brand="${asset.id}">Delete</button>`:''}</div></div></article>`;
}

function brandLibraryView() {
  const controls=state.isAdmin?`<div class="brand-actions">
    ${typeof importFiles!=='undefined'&&(!state.delegatedAccess||state.delegatedAccess.grant.can_manage_brand)?'<button type="button" class="btn outline" data-smart-import="library">Smart import</button>':''}
    <button class="btn" type="button" data-add-brand aria-expanded="false" aria-controls="brand-upload">+ Add file</button>
  </div>`:'';
  const upload = state.isAdmin ? `<section id="brand-upload" class="card library-upload" hidden><div><h2>Add an approved brand file</h2><p class="muted">Everyone in ${html(state.organization.name)} can view and download this file.</p></div><form id="brandAssetForm" class="upload-form"><label for="brandAssetName">Display name</label><input id="brandAssetName" name="name" type="text" maxlength="160" placeholder="Primary green logo" required><label for="brandAssetCategory">File type</label><select id="brandAssetCategory" name="category"><option value="logo">Logo</option><option value="icon">Icon</option><option value="guideline">Brand guideline</option><option value="embroidery">Embroidery file</option><option value="font">Licensed font</option><option value="other">Other</option></select><label for="brandLibraryCategory">Library category</label><input id="brandLibraryCategory" name="libraryCategory" type="text" list="brandUploadCategoryOptions" maxlength="80" value="General" required>${categoryDatalist('brandUploadCategoryOptions')}<label for="brandAssetDescription">Description <span class="muted">(optional)</span></label><textarea id="brandAssetDescription" name="description" maxlength="1000" placeholder="When should the team use this file?"></textarea><label class="file-drop" for="brandAssetFile"><b>Choose an approved file</b><span class="muted"><br>PNG, JPG, SVG, PDF, EPS, AI, DST, PES, EXP, JEF, TTF, or OTF · 50 MB max</span><input id="brandAssetFile" name="file" type="file" accept=".png,.jpg,.jpeg,.svg,.pdf,.eps,.ai,.dst,.pes,.exp,.jef,.ttf,.otf" required></label><label class="check-label"><input name="primary" type="checkbox"> Use this as the workspace logo</label><button class="btn" type="submit">Upload to Brand Library</button><div id="brandAssetMessage" class="form-message" role="status" aria-live="polite"></div></form></section>` : `<div class="notice">These files are approved and managed by your organization’s administrators. Find your favorites under Saved.</div>`;
  const categories=[...new Set(state.brandAssets.map(asset=>brandCategory(asset)))].sort();
  const reviews=library.canReviewUploads?.();
  if(reviews&&!categories.includes('Client Uploads'))categories.unshift('Client Uploads');
  const incoming=reviews?`<section data-upload-review hidden style="margin:16px 0">
    <div class="import-entry"><h3>Client Uploads</h3><button type="button" class="btn outline" data-refresh>Refresh</button></div>
    <small role="status"></small><div data-review-list></div></section>`:'';
  if(library.categoryFilter!=='All'&&!categories.includes(library.categoryFilter))library.categoryFilter='All';
  const filtered=state.brandAssets.filter(asset=>library.categoryFilter==='All'||(brandCategory(asset))===library.categoryFilter);
  const everyday=[],production=[];
  for(const asset of filtered){
    const category=brandCategory(asset);
    const technical=category==='Embroidery'||/\.(ai|eps)$/i.test(asset.original_filename||'')||
      /^(production files?|print[- ]ready|thread (colors|specifications)|ink specifications)$/i.test(category);
    (technical?production:everyday).push(asset);
  }
  const grid=items=>items.length?`<div class="asset-grid">${items.map(brandAssetCard).join('')}</div>`:'';
  const assets=filtered.length ? grid(everyday)+(production.length?`
    <details class="card" style="margin-top:20px" ${library.categoryFilter!=='All'?'open':''}>
      <summary style="cursor:pointer;font-weight:700;padding:10px 0">Production files (${production.length})</summary>
      <p class="muted">Files for your embroiderer, printer or designer. Check the description for sizing and usage instructions.</p>
      ${grid(production)}
    </details>`:'') : reviews&&['All','Client Uploads'].includes(library.categoryFilter)?'<p class="muted">No approved files in this view.</p>':'<div class="empty"><h3>No files in this category</h3><p class="muted">Choose another category'+(state.isAdmin?' or add an approved file':'')+'.</p></div>';
  return `<div data-guide-root></div><div class="library-heading brand-header"><strong>${state.brandAssets.length} shared file${state.brandAssets.length===1?'':'s'}</strong>${controls}</div><div id="brand-success" role="status"></div>${upload}${categoryButtons(categories,library.categoryFilter,'data-brand-filter')}${incoming}${assets}${state.isAdmin?categoryDatalist('brandCardCategoryOptions'):''}`;
}

function myLibraryView() {
  const savedAssets = state.personalItems.map(item => ({item, asset:state.brandAssets.find(asset => asset.id === item.brand_asset_id)})).filter(entry => entry.asset);
  const savedTemplates = state.personalItems.map(item => ({item, template:state.templates.find(template => template.id === item.template_id)})).filter(entry => entry.template);
  const savedFiles = state.personalItems.map(item => ({item, asset:library.generatedAssets.find(asset => asset.id === item.generated_asset_id)})).filter(entry => entry.asset);
  const total = savedAssets.length + savedTemplates.length + savedFiles.length;
  if (!total) return `<div class="empty"><h3>Your library is ready</h3><p class="muted">Save organization logos and files, published templates, or files you generate. Only you can see this page.</p><div class="workflow-actions centered"><button class="btn" onclick="show('brandkit')">${state.isAdmin?'Browse Brand Library':'Browse brand files'}</button><button class="btn outline" onclick="show('templates')">Browse Templates</button></div></div>`;
  return `<p class="muted">Your private shortcuts and generated files. Removing an item here does not delete the organization’s original.</p>
    ${savedAssets.length?`<section class="library-section"><h2>Favorite brand files</h2><div class="asset-grid">${savedAssets.map(({asset})=>brandAssetCard(asset)).join('')}</div></section>`:''}
    ${savedTemplates.length?`<section class="library-section"><h2>Saved templates</h2><div class="templates">${savedTemplates.map(({template})=>`<article class="template"><div class="preview">PDF MASTER</div><div class="body"><div class="template-meta"><strong>${html(template.name)}</strong><span class="pill">${html(template.status)}</span></div><p class="muted">${html(template.description||'')}</p><div class="workflow-actions"><button class="btn" ${template.download_only&&template.status==='published'?'data-fixed-get':'data-personalize-template'}="${template.id}">${template.download_only?(template.status==='published'?'Download PDF':'Review PDF'):'Personalize'}</button>${libraryToggleButton('template',template.id)}</div></div></article>`).join('')}</div></section>`:''}
    ${savedFiles.length?`<section class="library-section"><h2>Saved creations</h2><div class="card">${savedFiles.map(({asset})=>`<div class="download-row"><span>${html(asset.templates?.name||'Template')} · ${html(asset.output_format.toUpperCase())} · ${new Date(asset.created_at).toLocaleString()}</span><span class="row-actions"><button class="btn outline" data-saved-download="${asset.id}">Download</button>${libraryToggleButton('generated_asset',asset.id)}</span></div>`).join('')}</div></section>`:''}`;
}

views.brandkit = brandLibraryView;
views.mylibrary = myLibraryView;

const hydrateAssetPreviews = brandPreviews.hydrate;

async function toggleLibraryItem(button) {
  if (library.busy) return;
  library.busy = true;
  button.disabled = true;
  const type = button.dataset.libraryType;
  const id = button.dataset.libraryId;
  const existing = personalItem(type, id);
  try {
    if (existing) {
      const {error} = await sb.from('personal_library_items').delete().eq('id', existing.id);
      if (error) throw error;
    } else {
      const column = {brand_asset:'brand_asset_id', template:'template_id', generated_asset:'generated_asset_id'}[type];
      if (!column) throw new Error('This item cannot be saved.');
      const {error} = await sb.from('personal_library_items').insert({user_id:state.userId, organization_id:state.organization.id, [column]:id});
      if (error) throw error;
    }
    await loadLibraryState();
    show(state.currentView);
  } catch (error) {
    button.disabled = false;
    button.textContent = error.message || 'Try again';
  } finally { library.busy = false; }
}

async function uploadBrandAsset(form) {
  if (!state.isAdmin || library.busy) return;
  const file = form.elements.file.files[0];
  const allowed = ['png','jpg','jpeg','svg','pdf','eps','ai','dst','pes','exp','jef','ttf','otf'];
  const extension = file?.name.split('.').pop()?.toLowerCase();
  const message = document.getElementById('brandAssetMessage');
  if (!file || !allowed.includes(extension)) { message.className='form-message error'; message.textContent='Choose one of the supported file types.'; return; }
  if (file.size > 50 * 1024 * 1024) { message.className='form-message error'; message.textContent='That file is larger than 50 MB.'; return; }
  if (form.elements.primary.checked && !canBeWorkspaceLogo({approved:true,category:form.elements.category.value,original_filename:file.name})) { message.className='form-message error'; message.textContent='Choose a logo, icon or photo in a supported format.'; return; }
  library.busy = true;
  const button = form.querySelector('button[type=submit]');
  button.disabled = true;
  message.className='form-message muted'; message.textContent='Uploading the approved file…';
  const assetId = crypto.randomUUID();
  const path = `${state.organization.id}/${assetId}.${extension}`;
  try {
    const mime = file.type || 'application/octet-stream';
    if(form.elements.primary.checked){
      const candidate={id:assetId,organization_id:state.organization.id,category:form.elements.category.value,file_path:path,size_bytes:file.size,original_filename:file.name,mime_type:mime};
      try{await brandPreviews.workspaceLogo(candidate,file);}catch{throw Error(logoHelp(candidate));}
    }
    const {error:uploadError} = await sb.storage.from('brand-library').upload(path, file, {contentType:mime, cacheControl:'3600', upsert:false});
    if (uploadError) throw uploadError;
    const {error:insertError} = await sb.from('brand_assets').insert({id:assetId, organization_id:state.organization.id, name:form.elements.name.value.trim(), description:form.elements.description.value.trim()||null, category:form.elements.category.value, library_category:brandCategory({category:form.elements.category.value,original_filename:file.name,library_category:form.elements.libraryCategory.value}), file_path:path, original_filename:file.name, mime_type:mime, size_bytes:file.size, approved:true, uploaded_by:state.userId});
    if (insertError) { await sb.storage.from('brand-library').remove([path]); throw insertError; }
    brandPreviews.warm({id:assetId,organization_id:state.organization.id,file_path:path,original_filename:file.name,size_bytes:file.size,category:form.elements.category.value,mime_type:mime},file);
    if (form.elements.primary.checked) {
      const {error} = await sb.rpc('set_primary_brand_logo', {p_asset_id:assetId});
      if (error) throw error;
    }
    await loadLibraryState();
    show('brandkit');
    const success = document.getElementById('brand-success');
    if (success) { success.className='form-message success'; success.textContent='The approved file is now available to the organization.'; }
  } catch (error) {
    message.className='form-message error'; message.textContent=error.message||'The file could not be uploaded.';
    button.disabled=false;
  } finally { library.busy=false; }
}

async function downloadBrandAsset(id) {
  const asset = state.brandAssets.find(item => item.id === id);
  if (!asset) return;
  const url = await signedBrandUrl(asset, 300, true);
  const link=document.createElement('a');link.href=url;link.target='_blank';link.rel='noopener';link.click();
}

async function downloadSavedAsset(id) {
  const asset = library.generatedAssets.find(item => item.id === id);
  if (!asset) return;
  const {data, error} = await sb.storage.from('generated-assets').createSignedUrl(asset.file_path, 300, {download:true});
  if (error) throw error;
  const link=document.createElement('a');link.href=data.signedUrl;link.target='_blank';link.rel='noopener';link.click();
}

async function setPrimaryLogo(id,button,view='brandkit'){
  const org=state.organization;
  const asset=state.brandAssets.find(item=>item.id===id&&item.organization_id===org.id);
  if(!asset||!canBeWorkspaceLogo(asset)||library.busy)return;
  library.busy=true;button.disabled=true;
  const notice=()=>document.getElementById(view==='settings'?'organizationLogoMessage':'brand-success');
  try{
    try{await brandPreviews.workspaceLogo(asset);}catch{throw Error(logoHelp(asset));}
    if(state.organization!==org||!button.isConnected)return;
    const {error}=await sb.rpc('set_primary_brand_logo',{p_asset_id:id});
    if(error)throw error;
    if(state.organization!==org)return;
    await loadLibraryState();
    if(state.organization!==org||state.currentView!==view)return;
    show(view);
    const message=notice();
    if(message){message.className='form-message success';message.textContent='Workspace logo updated.';}
  }catch(error){
    if(button.isConnected){
      const message=notice();
      if(message){message.className='form-message error';message.textContent=error.message;message.scrollIntoView({block:'nearest'});}
    }
  }finally{library.busy=false;button.disabled=false;}
}

async function deleteBrandAsset(id) {
  const asset = state.brandAssets.find(item => item.id === id);
  if (!asset || !confirm(`Delete “${asset.name}” from the organization’s Brand Library?`)) return;
  const {error:rowError} = await sb.from('brand_assets').delete().eq('id', id);
  if (rowError) throw rowError;
  const {error:fileError} = await sb.storage.from('brand-library').remove([asset.file_path]);
  if (fileError) console.error('Brand file cleanup failed', fileError);
  await loadLibraryState();
  show('brandkit');
}

async function saveLibraryCategory(table, id, input) {
  const asset=table==='brand_assets'&&state.brandAssets.find(a=>a.id===id);
  const category=asset?brandCategory({...asset,library_category:input.value}):input.value.trim();
  if(!input.value.trim()){input.focus();return;}
  if(!category||category.length>80){input.focus();return;}
  const {error}=await sb.from(table).update({library_category:category}).eq('id',id);
  if(error){input.setCustomValidity(error.message);input.reportValidity();return;}
  input.setCustomValidity('');
  if(table==='brand_assets')await loadLibraryState();else await loadTemplates();
  show(state.currentView);
}

content.addEventListener('submit', event => {
  if (event.target.id !== 'brandAssetForm') return;
  event.preventDefault();
  uploadBrandAsset(event.target);
});

content.addEventListener('click', async event => {
  const toggle=event.target.closest('[data-add-brand]');
  if(toggle){
    const panel=document.getElementById('brand-upload');
    panel.hidden=!panel.hidden;
    toggle.setAttribute('aria-expanded',String(!panel.hidden));
    toggle.textContent=panel.hidden?'+ Add file':'Close form';
    if(!panel.hidden)document.getElementById('brandAssetName').focus({preventScroll:true});
    return;
  }
  const brandFilter=event.target.closest('[data-brand-filter]');
  if(brandFilter){library.categoryFilter=brandFilter.dataset.brandFilter;show('brandkit');return;}
  const saveBrandCategory=event.target.closest('[data-save-brand-category]');
  if(saveBrandCategory){const id=saveBrandCategory.dataset.saveBrandCategory;await saveLibraryCategory('brand_assets',id,document.querySelector(`[data-brand-category-input="${id}"]`));return;}
  const saveTemplateCategory=event.target.closest('[data-save-template-category]');
  if(saveTemplateCategory){const id=saveTemplateCategory.dataset.saveTemplateCategory;await saveLibraryCategory('templates',id,document.querySelector(`[data-template-category-input="${id}"]`));return;}
  const save = event.target.closest('[data-library-type]');
  if (save) { await toggleLibraryItem(save); return; }
  const brandDownload = event.target.closest('[data-brand-download]');
  if (brandDownload) { await downloadBrandAsset(brandDownload.dataset.brandDownload); return; }
  const savedDownload = event.target.closest('[data-saved-download]');
  if (savedDownload) { await downloadSavedAsset(savedDownload.dataset.savedDownload); return; }
  const primary = event.target.closest('[data-primary-logo]');
  if (primary) { await setPrimaryLogo(primary.dataset.primaryLogo, primary); return; }
  const remove = event.target.closest('[data-delete-brand]');
  if (remove) { await deleteBrandAsset(remove.dataset.deleteBrand); }
});

const workflowShow = show;
show = function(view) {
  workflowShow(view);
  const guideRoot=content.querySelector('[data-guide-root]');
  if (view==='brandkit'&&guideRoot) guideTools.mount(guideRoot).catch(err=>{guideRoot.textContent='Brand guide unavailable. '+err.message;});
  if (view === 'brandkit' || view === 'mylibrary') hydrateAssetPreviews();

};

content.addEventListener('change',event=>{
  const form=event.target.closest('#brandAssetForm');
  if(!form||!['file','category'].includes(event.target.name))return;
  const field=form.elements.libraryCategory;
  const embroidery=brandCategory({category:form.elements.category.value,original_filename:form.elements.file.files[0]?.name})==='Embroidery';
  if(embroidery&&!field.readOnly){
    field.dataset.previous=field.value;
    field.value='Embroidery';
  }else if(!embroidery&&field.readOnly)field.value=field.dataset.previous||'General';
  field.readOnly=embroidery;
});

const guideTools=(()=>{
const h=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const levels={existing:'Existing workspace permissions',private:'Private — agency only',guide:'Guide only — no original files',everyday:'Guide + approved everyday images',full:'Guide + all approved files, including production'};
const button=(key,label,primary=false)=>`<button type="button" class="btn ${primary?'':'outline'}" data-guide="${key}">${h(label)}</button>`;
const css=`<style>
.kit{background:white;color:#1c2e38;border:1px solid #dde4e8;border-radius:16px;padding:20px;margin:12px 0 20px;overflow-wrap:anywhere}
.kit h3,.kit p{margin:0 0 12px}.kit p,.kit small{line-height:1.55;color:#465765}
.kit .tools{display:flex;gap:9px;flex-wrap:wrap;align-items:center;margin:12px 0}
.kit details{padding:14px 0;border-top:1px solid #dde4e8}.kit summary{cursor:pointer;font-weight:700;margin-bottom:10px}
.kit label{display:block;margin:12px 0;font-weight:650}.kit :is(input:not([type=checkbox]),textarea,select){box-sizing:border-box;width:100%;font:inherit;color:#1c2e38;background:white;border-radius:8px;border:1px solid #bdccd3;padding:10px;margin:6px 0;max-width:100%}
.kit input[type=checkbox]{width:18px;height:18px;vertical-align:middle}
.kit textarea{min-height:94px}.kit article{padding:12px 0;border-bottom:1px solid #dde4e8}
.kit iframe{width:100%;height:64vh;border:0}.kit img{max-width:160px;max-height:85px}.kit [role=alert]{color:#993429}
.kit .steps button{font-size:13px;padding:8px 10px}.kit .steps [aria-current]{box-shadow:inset 0 -3px var(--g)}
</style>`;
async function thumbnail(a){
 const tile=await brandPreviews.workspaceLogo(a),img=new Image();img.src=tile.src;await img.decode();
 const c=document.createElement('canvas');c.width=420;c.height=224;
 const ctx=c.getContext('2d');ctx.fillStyle=tile.darkSurface?'#23333b':'#f1f5f6';ctx.fillRect(0,0,420,224);
 const scale=Math.min(380/img.width,184/img.height);ctx.drawImage(img,(420-img.width*scale)/2,(224-img.height*scale)/2,img.width*scale,img.height*scale);
 return c.toDataURL('image/jpeg',.85);
}
function seed(org,assets,old){
 const list=assets.map(a=>{
  const prev=old?.files?.find(f=>f.id===a.id);
  const type=brandCategory(a)==='Embroidery'?'production':['logo','icon'].includes(a.category)?'logo':/\.(eps|ai|pdf)$/i.test(a.original_filename)?'production':'other';
  return prev||{type,id:a.id,filename:a.original_filename,title:a.name,notes:a.description||'',include:!old&&!!a.is_primary_logo,link:''};
 });
 return {intro:'',colors:['Primary','Secondary'].map((name,i)=>({name,hex:workspaceColors.resolved(org)[i]})),fonts:'',rules:'',colorNotes:'',...old,files:list};
}
let lastUrl;
function release(){if(lastUrl)URL.revokeObjectURL(lastUrl);lastUrl=null}
async function mount(root){
 release();
 const org=state.organization,workspace=org.id,alive=()=>root.isConnected&&state.organization?.id===workspace;
 const assets=state.brandAssets.filter(a=>a.approved&&a.organization_id===workspace);
 let data,kit,step=0,busy=false,dirty=false;
 const rpc=async(action='read',payload=null)=>{
  if(!alive())throw Error('Workspace changed');
  const r=await sb.rpc('brand_guide',{workspace,action,expected:data?.revision??null,payload});
  if(r.error)throw Error(r.error.message);
  if(!alive())throw Error('Workspace changed');
  data=r.data;
 };
 function put(body){if(!alive())return;release();root.innerHTML=css+'<div class="kit">'+body+'<p role="status"></p><div role="alert"></div></div>'}
 const message=t=>{const el=root.querySelector('[role=status]');if(el)el.textContent=t};
 function home(){
  dirty=false;kit=null;
  const edit=data.editor&&state.isAdmin&&!state.previewAsUser;
  if(!edit&&!data.published&&!data.pending){root.replaceChildren();return}
  put(`<h3>Brand guide</h3><p>${data.pending?'Waiting for company approval':data.draft?'Draft saved':data.published?'Published '+new Date(data.published_at).toLocaleDateString():'Create a reference guide from approved files and your own usage notes.'}</p>
  <div class="tools">${data.published?button('view','View Brand Guide',true):''}
  ${edit&&!data.pending?button('edit',data.draft?'Continue draft':data.published?'Edit Brand Kit':'Create My Brand Kit',!data.published):''}
  ${data.pending?button('review','Review draft',true):''}</div>
  ${data.manager&&state.delegatedAccess&&!state.previewAsUser?`<details><summary>Client access · ${levels[data.level]}</summary>
  <label>Access for ${h(org.name)}<select data-level>${Object.entries(levels).map(([k,v])=>`<option value="${k}" ${k===data.level?'selected':''}>${v}</option>`).join('')}</select></label>
  <p>Applies to all company logins including admins. Managed levels reserve file editing for agency staff. Everyday includes approved PNG, JPEG and WebP logos, icons and photos. The guide includes any descriptions and previews you publish. Viewers can copy what they see. Existing downloads and unexpired links may still work.</p>
  ${button('access','Save client access')}<h4>Recent changes</h4>${(data.history||[]).map(e=>`<p>${h(e.action)} · ${h(new Date(e.at_time).toLocaleString())}</p>`).join('')}</details>`:''}`);
 }
 const steps=['Logos','Colors','Fonts','Production & files','Guidelines','Preview'];
 const field=(label,k,placeholder='')=>`<label>${label}<textarea data-field="${k}" maxlength="3000" placeholder="${h(placeholder)}">${h(kit[k])}</textarea></label>`;
 function editor(){
  const files=kit.files.map((f,i)=>{
   if((f.type==='logo')!==(step===0))return '';
   return `<article data-file="${i}"><label><input type="checkbox" data-prop="include" ${f.include?'checked':''}> ${h(f.filename)}</label>
   <div ${f.include?'':'hidden'} data-options><label>Display name<input data-prop="title" maxlength="150" value="${h(f.title)}"></label>
   ${step===3?`<label>Related logo<select data-prop="link"><option value="">None</option>${kit.files.filter(a=>a.type==='logo'&&a.include).map(a=>`<option value="${h(a.id)}" ${f.link===a.id?'selected':''}>${h(a.title)}</option>`).join('')}</select></label>`:''}
   <label>${step===0?'When to use this logo':'Instructions, size and thread colors'}<textarea maxlength="1500" data-prop="notes">${h(f.notes)}</textarea></label></div></article>`;
  }).join('')||'<p>No approved files in this section. You can skip it.</p>';
  const sections=[field('Introduction','intro')+files,kit.colors.map((c,i)=>`<label>${h(c.name)} · HEX<input data-color="${i}" value="${h(c.hex)}" maxlength="7" placeholder="#123456"></label>`).join('')+field('Color instructions','colorNotes','Add confirmed Pantone or CMYK values if available.'),field('Fonts and usage','fonts','Headlines, body copy and alternatives'),files,field('Usage guidelines','rules','Clear space, minimum size and restrictions'),'<div data-preview></div>'];
  put(`<h3>${h(org.name)} · Brand Kit</h3><p>Skip any section. Clear unconfirmed colors. Only checked files will appear in the guide.</p>
  <div class="tools steps">${steps.map((label,i)=>button('step'+i,(i+1)+' '+label)).join('')}</div>
  ${sections[step]}<div class="tools">${step?button('back','Back'):''}${step<5?button('next','Continue',true):''}${button('save','Save & close')}${button('close','Cancel')}</div>`);
  root.querySelector('[data-guide=step'+step+']').setAttribute('aria-current','step');
 }
 root.oninput=e=>{
  if(!kit||!alive())return;
  const el=e.target,d=el.dataset;
  if(d.field)kit[d.field]=el.value;
  else if(d.color!=null)kit.colors[d.color].hex=el.value.trim().toUpperCase();
  else if(d.prop){
   const row=el.closest('[data-file]');kit.files[row.dataset.file][d.prop]=el.type==='checkbox'?el.checked:el.value;
   if(d.prop==='include')row.querySelector('[data-options]').hidden=!el.checked;
  }else return;
  dirty=true;
 };
 const pack=()=>({...kit,files:kit.files.filter(f=>f.include).map(f=>({...f,link:kit.files.some(x=>x.id===f.link&&x.include)?f.link:''}))});
 async function preview(model,mode){
  message('Preparing PDF…');
  if(mode==='edit'){
   if(model.colors.some(c=>c.hex&&!/^#[a-f0-9]{6}$/i.test(c.hex)))throw Error('Use six-digit HEX colors or clear the field.');
   for(const f of kit.files.filter(x=>x.include&&!x.preview)){
    if(!alive())return;
    const asset=assets.find(a=>a.id===f.id);
    if(asset&&/\.(png|webp|jpe?g|svg|pdf|eps|ai|dst|emb)$/i.test(f.filename))try{f.preview=await thumbnail(asset)}catch{}
   }
   model=pack();
  }
  const blob=await guidePdf(org,model,assets,mode!=='view');
  if(!alive())return;
  release();lastUrl=URL.createObjectURL(blob);
  const canReview=data.admin&&(!state.delegatedAccess||data.level==='private');
  const controls=mode==='view'?'':mode==='review'?(canReview?button('approve','Approve & publish',true)+button('return','Return to draft'):button('return','Withdraw draft')):(data.admin&&(!state.delegatedAccess||data.level==='private')?button('publish','Publish guide',true):'')+(data.level!=='private'?button('submit','Request company approval'): '');
  const target=root.querySelector('[data-preview]');
  target.innerHTML=`<div class="tools">${mode==='view'&&data.level==='guide'&&!data.editor?'':`<a class="btn outline" href="${lastUrl}" download="${h(org.name)}-Brand-Guide.pdf">Download PDF</a>`}<a href="${lastUrl}" target="_blank" rel="noopener">Open PDF</a>${controls}</div><iframe title="Brand guide preview" src="${lastUrl}"></iframe>`;
  message(mode==='view'?'':'Review all names, instructions and images before publishing.');
 }
 root.onclick=async e=>{
  const b=e.target.closest('[data-guide]');if(!b||busy||!alive())return;
  busy=true;const k=b.dataset.guide;
  root.querySelector('[role=alert]').textContent='';
  try{
   if(k==='edit'){kit=seed(org,assets,data.draft||data.published);step=0;editor()}
   else if(k==='close'){if(!dirty||confirm('Discard unsaved changes?'))home()}
   else if(k==='view'||k==='review'){
    put(button('close','Back to Brand Library')+'<div data-preview></div>');
    await preview(k==='view'?data.published:data.draft,k);
   }else if(k==='access'){
    const level=root.querySelector('[data-level]').value;
    if(level===data.level)return;
    if(!confirm('Change access for all '+org.name+' company accounts to '+levels[level]+'?'))return;
    await rpc('access',{level,before:data.level});home();message('Client access saved.');
   }else if(['submit','publish','approve','return','save'].includes(k)){
    if(k==='submit'&&!confirm('Make this draft available for review in the company Brand Library?'))return;
    if(['approve','publish'].includes(k)&&!confirm('Publish this guide and replace the current version?'))return;
    await rpc(k==='approve'?'publish':k,kit?pack():null);home();
    message(({submit:'Waiting for review in the company Brand Library.',publish:'Guide published.',approve:'Guide published.',return:'Returned to draft.',save:'Draft saved.'})[k]);
   }else{
    step=k==='next'?step+1:k==='back'?step-1:Number(k.slice(4));editor();
    root.scrollIntoView({block:'start'});
    if(step===5)await preview(kit,'edit');
   }
  }catch(err){if(alive()){message('');root.querySelector('[role=alert]').textContent=err.message}}
  finally{busy=false}
 };
 await rpc();if(!alive())return;
 if(!data.editor&&data.level!=='existing'){
  for(const el of content.querySelectorAll('.brand-actions,.category-editor,[data-delete-brand],[data-primary-logo],#brand-upload'))el.hidden=true;
  if(['guide','private'].includes(data.level))for(const el of content.querySelectorAll('.brand-header,.empty,.notice'))el.hidden=true;
 }
 home();
 if(!data.editor&&!data.published&&!data.pending&&['guide','private'].includes(data.level))root.textContent='No brand guide has been shared with you.';
}
return {mount};
})();
async function guidePdf(org,kit,assets,draft){
 if(!window.PDFLib) await new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src='https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js';
  script.onload=resolve;script.onerror=()=>reject(Error('Could not load the PDF tools. Please try again.'));
  document.head.append(script);
 });
 const {PDFDocument,StandardFonts,rgb}=window.PDFLib;
 const pdf=await PDFDocument.create(),normal=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 const clean=v=>Array.from(String(v||'').replace(/\s+/g,' ')).map(c=>{try{normal.encodeText(c);return c}catch{return '?'}}).join('');
 const color=v=>rgb(...[1,3,5].map(i=>parseInt(v.slice(i,i+2),16)/255));
 const ink=color('#182631'),muted=color('#465C66'),paper=color('#F1F5F6'),white=rgb(1,1,1);
 const palette=kit.colors.filter(c=>/^#[0-9a-f]{6}$/i.test(c.hex));
 const accent=color(palette[0]?.hex||'#247E71');
 let p,y;
 const box=(x,y,width,height,color)=>p.drawRectangle({x,y,width,height,color});
 const txt=(v,x,y,size=11,font=normal,tone=ink)=>p.drawText(clean(v),{x,y,size,font,color:tone});
 function wrap(value,width,size,font=normal){
  const result=[];let line='';
  for(let char of clean(value)){
   if(font.widthOfTextAtSize(line+char,size)>width){
    const at=line.lastIndexOf(' ');
    result.push(at>0?line.slice(0,at):line);line=at>0?line.slice(at+1):'';
   }
   line+=char;
  }
  if(line.trim())result.push(line.trim());return result;
 }
 function page(){
  p=pdf.addPage([612,792]);box(0,782,612,10,accent);
  txt(draft?'DRAFT   /   BRAND GUIDE':'BRAND GUIDE',44,746,10,bold);
  txt(wrap(org.name,310,10)[0],250,746,10,normal,muted);
  box(44,51,524,1,paper);txt('DITTO     /     '+(draft?'For review':'Approved guide'),44,31,9,bold,muted);
  txt(String(pdf.getPageCount()).padStart(2,'0'),550,31,10,bold);y=703;
 }
 const room=h=>{if(y-h<65)page()};
 function paragraph(v,size=11,font=normal,width=518,x=44){
  for(const line of wrap(v,width,size,font)){room(size+5);txt(line,x,y,size,font);y-=size+5}
  y-=7;
 }
 function section(v){room(136);y-=12;txt(v,44,y,21,bold);y-=30}
 page();paragraph(org.name,31,bold);paragraph(kit.intro);
 const files=kit.files.filter(f=>f.include);
 for(const type of ['logo','colors','fonts','production','other','rules']){
  if(type==='colors'){
   if(!palette.length&&!kit.colorNotes)continue;
   section('Brand colors');
   for(const c of palette){
    room(64);box(44,y-38,76,49,color(c.hex));txt(c.name,135,y-3,13,bold);
    txt(c.hex+'    /    RGB '+[1,3,5].map(i=>parseInt(c.hex.slice(i,i+2),16)).join(', '),135,y-22,11,normal,muted);y-=63;
   }
   paragraph(kit.colorNotes);continue;
  }
  if(type==='fonts'||type==='rules'){
   if(kit[type]){section(type==='fonts'?'Typography':'Usage guidelines');paragraph(kit[type])}
   continue;
  }
  const group=files.filter(f=>f.type===type);
  if(!group.length)continue;
  section({logo:'Logo variations',production:'Production files',other:'Additional resources'}[type]);
  for(const f of group){
   const a=assets.find(a=>a.id===f.id);
   room(108);const top=y;let pic;
   if(/^data:image\/jpeg;base64,/.test(f.preview||''))try{pic=await pdf.embedJpg(f.preview)}catch{}
   if(pic)p.drawImage(pic,{x:44,y:y-71,width:150,height:80});
   else{box(44,y-71,150,80,paper);txt('File reference',57,y-34,11,bold,muted)}
   const before=p;paragraph(f.title,13,bold,351,210);paragraph(f.filename,10,normal,351,210);
   if(f.link){const logo=files.find(g=>g.id===f.link&&g.type==='logo');if(logo)paragraph('Logo / '+logo.title,10,bold,351,210)}
   if(f.notes)paragraph(f.notes,11,normal,351,210);
   if(p===before)y=Math.min(y,top-91);
   y-=9;
  }
 }
 pdf.setTitle(clean(org.name)+' Brand Guide');
 return new Blob([await pdf.save()],{type:'application/pdf'});
}
