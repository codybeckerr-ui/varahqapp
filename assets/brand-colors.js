// Use the visible logo, not the full document ink list (which includes hidden objects).
const logoColors=(()=>{
  const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
  const chroma=a=>Math.max(...a)-Math.min(...a);
  const hex=a=>'#'+a.map(x=>x.toString(16).padStart(2,'0')).join('').toUpperCase();
  async function render(file){
    const blob=await file.read();
    const source=await brandPreviews.openSource({original_filename:file.name},blob);
    try{return await source.page(1,420);}
    finally{await source.close?.();}
  }
  function swatches(canvas){
    const {width:w,height:h}=canvas, d=canvas.getContext('2d').getImageData(0,0,w,h).data;
    const bins=new Map();
    for(let i=0;i<d.length;i+=4){
      if(d[i+3]<225)continue;
      const rgb=[d[i],d[i+1],d[i+2]];
      if(Math.min(...rgb)>236)continue;
      const key=rgb.map(v=>v>>3).join(',');
      if(!bins.has(key))bins.set(key,{rgb,n:0});
      bins.get(key).n++;
    }
    const sorted=[...bins.values()].sort((a,b)=>b.n-a.n);
    const total=sorted.reduce((n,b)=>n+b.n,0);
    // Reject continuous-tone images and antialiasing fringes.
    if(total<40||sorted.slice(0,8).reduce((n,b)=>n+b.n,0)<total*.42)return [];
    const top=[];
    for(const b of sorted){
      if(b.n<total*.01||top.length===5)break;
      if(b.n<total*.035&&chroma(b.rgb)<55)continue;
      if(!top.some(v=>distance(b.rgb,v.rgb)<42))top.push({...b,share:b.n/total});
    }
    return top;
  }
  async function detect(files){
    const clusters=[],seen=new Set();
    const logos=files.filter(f=>['Logos','Icons'].includes(f.category)&&
      /^(ai|pdf|eps|svg|jpg|jpeg|png)$/.test(f.ext)&&
      (f.primary||!/proof|stitchout|worksheet|mock.?up|headshot|photo|campaign|holiday|awareness|fundraiser|pink ribbon|for pink|seasonal/i.test(f.name)));
    for(const f of logos.sort((a,b)=>Number(b.category==='Logos')-Number(a.category==='Logos'))){
      if(seen.size>=16)break;
      if(seen.has(f.hash))continue;
      seen.add(f.hash);
      try{
        const canvas=await render(f);
        if(f.path)f.thumb=canvas.toDataURL("image/webp",.8);

        if(!f.primary&&/co[ _-]?brand|sponsor|partner[ _-]?logo/i.test(f.name))continue;
        const weight=(f.category==='Icons'?.45:1)*(/primary|main logo|official/i.test(f.name)?1.4:1);
        for(const b of swatches(canvas)){
          let match=clusters.find(v=>distance(v.rgb,b.rgb)<46);
          if(!match){match={rgb:b.rgb,score:0,sources:[],best:0};clusters.push(match);}
          if(match.sources.includes(f.name))continue;
          const vote=weight*(.65+.35*b.share);
          if(vote>match.best){match.best=vote;match.rgb=b.rgb;}
          match.score+=vote;match.sources.push(f.name);
        }
      }catch{/* Unsupported previews never block original-file imports. */}
    }
    for(const v of clusters){
      if(chroma(v.rgb)<14)v.score*=Math.max(...v.rgb)<35?(v.sources.length>=3?.85:.25):.65;
      v.hex=hex(v.rgb);
    }
    const ranked=clusters.sort((a,b)=>b.score-a.score);
    const first=ranked[0];
    if(!first)return [];
    const second=ranked.slice(1).find(v=>distance(first.rgb,v.rgb)>62&&
      (v.sources.length>=2||(first.sources.length===1||chroma(first.rgb)<14&&chroma(v.rgb)>55)&&first.sources.some(n=>v.sources.includes(n))));
    return [first,second].filter(Boolean);
  }
  return {detect};
})();


// One scan per approved logo revision. Keep extracted colors separate from
// contrast adjustments made for text and buttons.
const workspaceColors=(()=>{
  const slots=['primary_color','secondary_color'],source=['theme_logo_primary','theme_logo_secondary'];
  const defaults=['#0F2D24','#7A9B87'];
  const cache=new Map(),pending=new WeakMap();
  function automatic(org,i){
    const current=org[slots[i]]?.toUpperCase();
    return org[source[i]]?org[source[i]]===current:!current||current===defaults[i];
  }
  function files(org){
    const logos=(state.brandAssets||[]).filter(a=>a.organization_id===org.id&&canBeWorkspaceLogo(a));
    const primary=logos.find(a=>a.is_primary_logo);
    // Illustrator files can contain multiple color variants. Look for corroboration in named logo exports.
    const variants=primary&&/\.ai$/i.test(primary.original_filename)?logos.filter(a=>a!==primary&&a.category==='logo'&&/\.(pdf|svg)$/i.test(a.original_filename)).slice(0,4):[];
    return (primary?[primary,...variants]:logos.filter(a=>a.category==='logo').slice(0,16)).map(a=>({
      category:'Logos',primary:!!a.is_primary_logo,name:a.original_filename,
      ext:a.original_filename.split('.').pop().toLowerCase(),hash:[a.id,a.updated_at,a.file_path].join(':'),
      read:()=>brandPreviews.original(a)
    }));
  }
  function scan(org){
    const items=files(org);
    if(!items.length)return null;
    const key=JSON.stringify([org.id,...items.map(x=>x.hash)]);
    if(!cache.has(key)){
      const entry={key};
      cache.set(key,entry);
      entry.ready=logoColors.detect(items).catch(()=>[]).then(palette=>{
        entry.palette=palette;
        if(!palette.length)cache.delete(key);
        return palette;
      });
    }
    return cache.get(key);
  }
  function override(org,i){
    const current=org?.[slots[i]];
    return current&&(org[source[i]]||current.toUpperCase()!==defaults[i])?current:null;
  }
  function background(org){
    return org.background_color&&org.background_color.toUpperCase()!=='#E8E7E1'?org.background_color:org.parentPalette?.background||'#F5F6F8';
  }
  function effective(org){
    const entry=[0,1].some(i=>automatic(org,i))?scan(org):null;
    const [primary,secondary]=resolved(org,entry?.palette);
    return {primary,secondary,background:background(org)};
  }
  async function inherit(org){
    delete org.parentPalette;
    if(org.organization_type!=='company')return;
    try{
      const {data,error}=await sb.rpc('parent_palette',{workspace:org.id});
      if(!error&&data?.primary&&state.organization===org)org.parentPalette=data;
    }catch{/* Standalone workspaces can render without a parent. */}
  }
  function resolved(org,palette=[]){
    const values=[override(org,0)||org.parentPalette?.primary||'#334155',
      override(org,1)||org.parentPalette?.secondary||override(org,0)||'#64748B'];
    if(palette.length){
      if(automatic(org,0))values[0]=palette[0].hex;
      if(automatic(org,1))values[1]=(palette[1]&&palette[1].hex!==values[0].toUpperCase()?palette[1].hex:palette.find(c=>c.hex!==values[0].toUpperCase())?.hex)||values[0];
    }
    return values;
  }
  function canSave(){
    return state.isAdmin&&!state.previewAsUser&&(!state.delegatedAccess||state.delegatedAccess.grant?.can_manage_settings);
  }
  function edited(org){
    const form=document.getElementById('organizationSettingsForm');
    return form?.dataset.workspace===org.id&&form.querySelector('[type=color][data-edited]');
  }
  function sync(org,entry){
    if(!entry||!canSave())return;
    if(pending.get(org)?.key===entry.key)return pending.get(org).promise;
    const before={...org};
    const job={key:entry.key};
    pending.set(org,job);
    const valid=()=>state.organization===org&&canSave()&&pending.get(org)===job&&scan(org)?.key===entry.key;
    job.promise=entry.ready.then(async palette=>{
      if(!palette.length||!valid())return;
      if(edited(org)||organizationAdmin.busy){pending.delete(org);return}
      const colors=resolved(before,palette),changes={};
      slots.forEach((key,i)=>{
        if(automatic(before,i)&&colors[i]!==before[key]?.toUpperCase()){
          changes[key]=colors[i];changes[source[i]]=colors[i];
        }
      });
      if(!Object.keys(changes).length)return;
      let query=sb.from('organizations').update(changes).eq('id',org.id);
      for(const k of [...slots,...source])query=before[k]==null?query.is(k,null):query.eq(k,before[k]);
      const {data,error}=await query.select('id,primary_color,secondary_color,theme_logo_primary,theme_logo_secondary').maybeSingle();
      if(error||!data)throw Error('Could not save logo colors');
      if(!valid()||edited(org)||organizationAdmin.busy)return;
      cacheOrganizationColors(org,data);
      applyOrganizationTheme();
    }).catch(()=>{
      pending.delete(org);
      if(state.organization!==org)return;
      const status=document.getElementById('organizationSettingsMessage');
      if(status)status.textContent='Logo colors are displayed locally. Refresh to retry saving.';
    });
    return job.promise;
  }
  return {scan,sync,automatic,resolved,override,background,inherit,effective};
})();
function autoBrandColors(){
  const org=state.organization;
  if(org)return workspaceColors.sync(org,workspaceColors.scan(org));
}
