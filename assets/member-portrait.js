// Workspace membership is enforced by RLS. Only the legacy local copy uses browser storage.
const photoKey=()=>`ditto:portrait:${state.userId}:${state.organization.id}`;
let portraitState=null;
function localPortrait(){
  try{return localStorage.getItem(photoKey())||'';}catch{return '';}
}
function currentPortrait(){
  if(!state.userId||!state.organization||state.delegatedAccess)return null;
  const key=photoKey();
  if(portraitState?.key!==key){
    portraitState={key,user_id:state.userId,organization_id:state.organization.id,
      src:localPortrait(),revision:null,ready:false,error:'',saving:false,reading:null};
  }
  return portraitState;
}
function memberPortrait(){return currentPortrait()?.src||'';}
function portraitPanel(){
  const p=currentPortrait();
  if(!p)return '';
  const local=p.src&&!p.revision;
  return `<section class="card portrait-panel" aria-labelledby="portrait-title">
    ${p.src?`<img src="${html(p.src)}" width="76" height="76" alt="Your headshot">`:''}
    <div><h2 id="portrait-title">Headshot</h2>
      <p>${local?'This photo is only on this browser. Sync it to use it on other devices.':'Choose a PNG or JPG up to 16 MB. Your photo syncs across devices for this workspace and fills editable headshot fields.'}</p>
      <fieldset ${!p.ready||p.saving?'disabled':''}>
        ${local?'<button class="btn" data-photo="sync">Sync this photo</button>':''}
        <input type="file" id="memberPhoto" aria-label="Choose a headshot" accept="image/png,image/jpeg">
        ${p.src?`<button class="btn outline" data-photo="remove">${local?'Remove local photo':'Remove from all devices'}</button>`:''}
      </fieldset>
      <p role="status">${html(p.error||(!p.ready?'Checking for a saved photo…':p.revision?'Synced across devices.':''))}</p>
      ${p.error?'<button class="btn outline" data-photo="retry">Refresh photo</button>':''}
    </div></section>`;
}
function refreshPanel(p){
  if(currentPortrait()!==p)return;
  const panel=content.querySelector('.portrait-panel');
  if(panel)panel.outerHTML=portraitPanel();
}
function ownPhoto(query,p){
  return query.eq('organization_id',p.organization_id).eq('user_id',p.user_id);
}
function syncPortrait(){
  const p=currentPortrait();
  if(!p||p.saving||state.isAdmin)return;
  if(p.reading)return p.reading;
  p.reading=(async()=>{
    try{
      const {data,error}=await ownPhoto(sb.from('member_portraits').select('revision,portrait'),p).maybeSingle();
      if(error)throw error;
      if(currentPortrait()!==p||p.saving)return;
      const revision=data?.revision||null;
      const changed=p.revision!==revision||p.src!==(data?.portrait||localPortrait());
      const redraw=changed||p.error||!p.ready;
      p.revision=revision;
      p.src=data?.portrait||localPortrait();
      p.ready=true;
      p.error='';
      if(revision){try{localStorage.removeItem(p.key);}catch{}}
      if(redraw)refreshPanel(p);
      if(changed){
        galleryCache.clear();
        if(content.querySelector('.gallery [data-results]'))updateFinder();
      }
    }catch{
      if(currentPortrait()!==p||p.saving)return;
      p.ready=false;
      p.error='Could not check for changes. Refresh before replacing your headshot.';
      refreshPanel(p);
    }finally{p.reading=null;}
  })();
  return p.reading;
}
async function preparePortrait(file){
  if(file.size>16000000||!['image/jpeg','image/png'].includes(file.type))throw Error();
  const bitmap=await createImageBitmap(file);
  try{
    const canvas=document.createElement('canvas');
    let scale=Math.min(1,1800/Math.max(bitmap.width,bitmap.height)),data;
    do{
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));
      canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
      data=canvas.toDataURL('image/png');
      scale*=.8;
    }while(data.length>950000);
    if(!data.startsWith('data:image/png;base64,'))throw Error();
    return data;
  }finally{bitmap.close();}
}
async function savePortrait(action,file){
  const p=currentPortrait();
  if(!p||p.saving||!p.ready||state.isAdmin)return;
  p.saving=true;
  p.error='';
  const panel=content.querySelector('.portrait-panel');
  panel.querySelector('fieldset').disabled=true;
  panel.querySelector('[role=status]').textContent=action==='remove'?'Removing photo…':'Saving photo…';
  let writing=false;
  try{
    const portrait=file?await preparePortrait(file):action==='sync'?p.src:'';
    if(currentPortrait()!==p||!panel.isConnected)return;
    writing=true;
    const revision=portrait?crypto.randomUUID():null;
    if(p.revision||portrait){
      const table=sb.from('member_portraits');
      const write=p.revision
        ?ownPhoto(portrait?table.update({portrait,revision}):table.delete(),p).eq('revision',p.revision)
        :table.insert({organization_id:p.organization_id,user_id:p.user_id,portrait,revision});
      const {data,error}=await write.select('revision').single();
      if(error||!data)throw error||Error();
    }
    try{localStorage.removeItem(p.key);}catch{}
    p.src=portrait;
    p.revision=revision;
    if(currentPortrait()===p){
      galleryCache.clear();
      if(content.querySelector('.gallery [data-results]'))updateFinder();
    }
  }catch{
    p.error=writing?'Could not save this change. Refresh to check for a newer photo before trying again.':'Choose a valid PNG or JPG up to 16 MB.';
    if(writing)p.ready=false;
  }finally{
    p.saving=false;
    refreshPanel(p);
    if(currentPortrait()===p&&content.querySelector('.portrait-panel')){
      if(!p.error&&!p.src)content.querySelector('.portrait-panel [role=status]').textContent='Photo removed.';
      content.querySelector('.portrait-panel [data-photo="retry"],#memberPhoto:not(:disabled)')?.focus({preventScroll:true});
    }
  }
}
content.addEventListener('change',({target})=>{
  if(target.id==='memberPhoto'&&target.files.length)savePortrait('upload',target.files[0]);
});
content.addEventListener('click',({target})=>{
  const action=target.closest('.portrait-panel [data-photo]')?.dataset.photo;
  if(action==='retry')syncPortrait();
  if(action==='sync'||action==='remove')savePortrait(action);
});
function refreshVisiblePortrait(){
  if(document.visibilityState==='visible'&&content.querySelector('.gallery,.portrait-panel'))syncPortrait();
}
window.addEventListener('focus',refreshVisiblePortrait);
document.addEventListener('visibilitychange',refreshVisiblePortrait);
