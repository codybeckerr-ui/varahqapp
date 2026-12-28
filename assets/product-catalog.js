/* Dimensions are finished inches, flat inches for folded sheets, or output pixels.
   A category can contain different output types, e.g. real estate signs and cards. */
const catalogGroups=[
 ['Business essentials','print',[
  ['Business card',3.5,2],['Square business card',2.5,2.5],['Mini business card',3.5,1.5],
  ['Appointment card',3.5,2],['Loyalty card',3.5,2],['Letterhead',8.5,11,0],
  ['Notepad',4.25,5.5],['Notepad',5.5,8.5],['Presentation folder',9,12],['#10 envelope',9.5,4.125],
  ['Name badge',3,2],['Employee ID',3.375,2.125]]],
 ['Flyers & promotional print','print',[
  ['Quarter-sheet flyer',4.25,5.5],['Half-sheet flyer',5.5,8.5],['Standard flyer',8.5,11],
  ['Legal flyer',8.5,14],['Tabloid flyer',11,17],['Sell sheet',8.5,11],['Rack card',4,9],
  ['Door hanger',3.5,8.5],['Large door hanger',4.25,11],['Bookmark',2,6],['Gift certificate',3.5,8.5],['Event ticket',2,5.5]]],
 ['Postcards & direct mail','print',[
  ['Small postcard',4,6],['Standard postcard',5,7],['Medium postcard',5.5,8.5],['Large postcard',6,9],
  ['Oversized postcard',6,11],['EDDM postcard',6.5,9],['EDDM postcard',6.5,11],['EDDM jumbo',8.5,11],
  ['Invitation',5,7],['Thank-you card',4.25,5.5]]],
 ['Brochures & folded materials','print',[
  ['Tri-fold brochure',11,8.5],['Legal tri-fold',14,8.5],['Large tri-fold',17,11],['Bi-fold brochure',11,8.5],
  ['Large bi-fold',17,11],['Z-fold brochure',11,8.5],['Gate fold',17,11],['Folded greeting card',10,7],
  ['Folded business card',3.5,4],['Small booklet page',5.5,8.5],['Standard booklet page',8.5,11],['Brochure',11,8.5]]],
 ['Real estate','print',[
  ['Agent business card',3.5,2],['Property flyer',8.5,11],['Property feature sheet',11,17],
  ['Just listed postcard',6,9],['Just sold postcard',6,9],['Open house postcard',6,11],
  ['Property door hanger',4.25,11],['Property brochure',11,8.5]]],
 ['Real estate','large',[
  ['Real estate yard sign',24,18],['Large yard sign',36,24],['Sign rider',24,6],['Sign rider',24,8],
  ['Open house directional sign',24,18],['Open house A-frame insert',24,36]]],
 ['Signs & large format','print',[['Small poster',11,17]]],
 ['Signs & large format','large',[
  ['Yard sign',24,18],['Medium poster',18,24],['Large poster',24,36],['Oversized poster',36,48],
  ['Foam board',24,36],['Foam board',36,48],['A-frame insert',24,36],['Vinyl banner',48,24],
  ['Vinyl banner',72,36],['Vinyl banner',96,36],['Vinyl banner',96,48],['Retractable banner',33,80],
  ['Trade show backdrop',96,96],['Trade show backdrop',120,96],['Window cling',12,12],['Window graphic',24,24],
  ['Vehicle magnet',24,12],['Vehicle magnet',24,18]]],
 ['Stickers & labels','print',[
  ...['Circle','Square'].flatMap(shape=>[2,3,4].map(n=>[shape+' sticker',n,n])),
  ['Rectangle sticker',3,2],['Rectangle sticker',4,2],['Bumper sticker',11.5,3],['Shipping label',4,6,0],['Address label',2.625,1,0]]],
 ['Restaurants & hospitality','print',[
  ['Standard menu',8.5,11],['Legal menu',8.5,14],['Large menu',11,17],['Drink menu',4,9],
  ['Table tent face',4,6],['Table tent face',5,7],['Coaster',3.5,3.5],['Coaster',4,4],
  ['Placemat',17,11],['Gift card',3.375,2.125]]],
 ['Social media','social',[
  ['Instagram square',1080,1080],['Instagram portrait',1080,1350],['Instagram 3:4 post',1080,1440],
  ['Instagram story',1080,1920,60,250],['Instagram Reel cover',1080,1920,60,300],
  ['Facebook post',1200,630],['Facebook square',1080,1080],['Facebook story',1080,1920,60,250],
  ['Facebook cover',1640,624],['LinkedIn post',1200,627],['LinkedIn square',1200,1200],
  ['LinkedIn profile banner',1584,396],['LinkedIn company banner',1128,191],['X post',1600,900],
  ['X header',1500,500],['YouTube thumbnail',1280,720],['YouTube channel banner',2560,1440,507,509],
  ['TikTok vertical',1080,1920,60,250],['Pinterest pin',1000,1500],['Landscape post',1200,628]]],
 ['Digital marketing','digital',[
  ['Email signature',600,200],['Email header',1200,400],['Email banner',600,300],['Website hero',1920,800],
  ['Website banner',1920,600],['Digital business card',1080,630],['Digital signage landscape',1920,1080],
  ['Digital signage portrait',1080,1920],['Presentation slide',1920,1080],['Virtual meeting background',1920,1080],
  ['Display ad',300,250],['Leaderboard ad',728,90],['Half-page ad',300,600],['Mobile banner',320,50],['Social link preview',1200,630]]]
];
const products={print:[],large:[],social:[],digital:[]};
const productGroup=new Map();
for(const [group,kind,rows] of catalogGroups){
  for(const row of rows){
    products[kind].push(row);
    productGroup.set(row,group);
  }
}
function foldDefaults(name){
  if(/tri-fold|z-fold/i.test(name))return {fold:'thirds',pages:2};
  if(name==='Gate fold')return {fold:'gate',pages:2};
  if(name==='Folded business card')return {fold:'halfY',pages:2};
  if(/bi-fold|folded greeting/i.test(name))return {fold:'half',pages:2};
  return {};
}
function foldStops(s){
  return ({half:[.5],thirds:[1/3,2/3],gate:[.25,.75]})[s?.fold?.replace(/Y$/,'')]||[];
}
function addFoldGuides(stage,s){
  for(const ratio of foldStops(s)){
    const vertical=!s.fold.endsWith('Y'),length=vertical?s.width:s.height;
    const margin=vertical?s.safe:s.safeY,total=length+2*s.bleed;
    const band=document.createElement('span');
    band.className='panel-band '+(vertical?'vertical':'horizontal');
    band.style[vertical?'left':'top']=(s.bleed+ratio*length-margin)*100/total+'%';
    band.style[vertical?'width':'height']=margin*200/total+'%';
    stage.append(band);
  }
}
function rotateSpec(s){
  const result={...s,width:s.height,height:s.width,safe:s.safeY,safeY:s.safe};
  if(s.fold)result.fold=s.fold.endsWith('Y')?s.fold.slice(0,-1):s.fold+'Y';
  return result;
}
function fitSpec(s,pages){
  if(!pages?.length||pages.length>10||s.format!=='pdf'&&pages.length!==1)return null;
  for(const variant of s.format==='pdf'?[s,rotateSpec(s)]:[s]){
    if(pages.every(p=>sizeMatch(p,variant)))return {...variant,pages:pages.length};
  }
  return null;
}
function displaySize(s){return s.width+' × '+s.height+(s.format==='pdf'?' in':' px');}
function productKey(s){return JSON.stringify([s.kind,s.name,s.width,s.height]);}
function recentProductKey(){return 'ditto.products.'+state.organization.id+'.'+state.userId;}
function recentProducts(){
  try{return JSON.parse(localStorage.getItem(recentProductKey())||'[]').slice(0,8);}catch{return [];}
}
function rememberProduct(s){
  try{
    const key=productKey(s);
    localStorage.setItem(recentProductKey(),JSON.stringify([key,...recentProducts().filter(k=>k!==key)].slice(0,8)));
  }catch{}
}
function matchesCatalog(pages){
  return Object.keys(products).flatMap(kind=>productChoices(kind)).map(item=>({...item,fit:fitSpec(item.spec,pages)}));
}
function openProductPicker(trigger){
  const root=trigger.closest('[data-editor]'),guided=!root;
  const builder=guided||root.dataset.editor==='builder';
  const pages=builder?workflow.pages:[];
  const current=guided?workflow.production:readProduct(root);
  const items=matchesCatalog(pages),recent=recentProducts();
  if(current&&current.kind)items.sort((a,b)=>Number(b.spec.kind===current.kind)-Number(a.spec.kind===current.kind));
  const groups=[...new Set(catalogGroups.map(g=>g[0]))];
  const dialog=document.createElement('dialog');
  dialog.className='product-picker';
  dialog.setAttribute('aria-labelledby','catalogTitle');
  dialog.innerHTML=`<div class="workflow-top"><h3 id="catalogTitle">Choose a product</h3><button type="button" class="btn outline" data-close>Close</button></div>
    <div class="catalog-filters"><label>Search products<input type="search" autofocus placeholder="Try postcard or 6 × 9"></label>
    <label>Category<select>${['All products',...(pages.length?['Recommended']:[]),'Recently used','Company & agency presets',...groups].map(g=>specOption(g,g,false)).join('')}</select></label></div>
    <div class="catalog-meta"><small role="status"></small><button class="guide-link" type="button" data-custom>Custom size</button></div>
    <div class="catalog-list"></div>`;
  document.body.append(dialog);
  const find=q=>dialog.querySelector(q),search=find('input'),filter=find('select'),list=find('.catalog-list');
  const normalize=t=>t.toLowerCase().replace(/[″"]/g,'').replace(/(\d)\s*[x×]\s*(?=\d)/g,'$1 ').replace(/[-×]/g,' ').trim();
  function draw(){
    const query=normalize(search.value).split(/\s+/),byGroup=new Map();
    const all=filter.value==='All products';
    let count=0;
    for(const [i,item] of items.entries()){
      const s=item.spec,key=productKey(s),group=item.group||'Company & agency presets';
      const terms=normalize([group,item.label,s.name,s.kind,displaySize(s),item.fit?displaySize(item.fit):''].join(' '));
      const sizes=[s,item.fit].filter(Boolean);
      const numeric=query.filter(t=>/^\d+(?:\.\d+)?$/.test(t)).map(Number);
      if(numeric.length===2&&!sizes.some(v=>v.width===numeric[0]&&v.height===numeric[1]||
        v.format==='pdf'&&v.width===numeric[1]&&v.height===numeric[0]))continue;
      if(!query.every(t=>/^\d+(?:\.\d+)?$/.test(t)?terms.split(' ').includes(t):terms.includes(t)))continue;
      const sections=[...(item.fit?['Recommended']:[]),...(recent.includes(key)?['Recently used']:[]),group];
      if(!all&&!sections.includes(filter.value))continue;
      const section=all?sections[0]:filter.value;
      if(!byGroup.has(section))byGroup.set(section,[]);
      byGroup.get(section).push(i);count++;
    }
    find('[role=status]').textContent=count+' '+(count===1?'match':'matches');
    list.innerHTML=['Recommended','Recently used','Company & agency presets',...groups].map(group=>{
      const indexes=byGroup.get(group);
      if(!indexes)return '';
      if(group==='Recently used')indexes.sort((a,b)=>recent.indexOf(productKey(items[a].spec))-recent.indexOf(productKey(items[b].spec)));
      return `<h4>${html(group)}</h4>`+indexes.map(i=>{
        const item=items[i],s=item.fit||item.spec;
        return `<button type="button" data-pick="${i}"><span>${html(item.label)}</span><small>${displaySize(s)}${item.fit&&s.format!=='pdf'?' · ratio match':''}</small></button>`;
      }).join('');
    }).join('')||'<p>No matches. Try another name or choose Custom size.</p>';
    list.scrollTop=0;
  }
  function choose(s,custom){
    dialog.close();
    if(!trigger.isConnected)return;

    if(current?.review)s.review=true;
    if(builder){
      workflow.production=s;workflow.inferredBleed=false;
      markDirty();
      if(custom)workflow.advanced=true;
      paintWorkflow();
      if(!custom)workflowMessage(s.name+' selected. Save the draft to keep this size.');
    }else syncProduct(root,s,true);
    const area=content.querySelector('[data-editor="'+(builder?'builder':root.dataset.editor)+'"]');
    if(custom)area?.querySelector('[data-spec=width]')?.focus();
    else (area?.querySelector('[data-catalog]')||content.querySelector('[data-catalog]'))?.focus({preventScroll:true});
  }
  search.oninput=filter.onchange=draw;
  dialog.onclick=e=>{
    const button=e.target.closest('button');
    if(!button)return;
    if(button.hasAttribute('data-close'))return dialog.close();
    if(button.hasAttribute('data-custom')){
      const s={...(current||stockProduct('print',products.print[0])),name:'Custom'};
      if(!current&&pages.length)Object.assign(s,{width:+(pages[0].width/72).toFixed(4),height:+(pages[0].height/72).toFixed(4),pages:pages.length,bleed:0,color:'Preserve'});
      return choose(s,true);
    }
    const item=items[+button.dataset.pick];
    if(item){rememberProduct(item.spec);choose({...item.fit||item.spec},false);}
  };
  dialog.onclose=()=>dialog.remove();
  draw();dialog.showModal();
}
content.addEventListener('click',e=>{
  const trigger=e.target.closest('[data-catalog]');
  if(trigger&&!workflow.busy)openProductPicker(trigger);
});
