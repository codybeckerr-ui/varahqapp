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
      !/proof|stitchout|worksheet|mock.?up|headshot|photo|campaign|holiday|awareness|fundraiser|pink ribbon|for pink|seasonal/i.test(f.name));
    for(const f of logos.sort((a,b)=>Number(b.category==='Logos')-Number(a.category==='Logos'))){
      if(seen.size>=16)break;
      if(seen.has(f.hash))continue;
      seen.add(f.hash);
      try{
        const canvas=await render(f);
        if(f.path)f.thumb=canvas.toDataURL("image/webp",.8);

        if(/co[ _-]?brand|sponsor|partner[ _-]?logo/i.test(f.name))continue;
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

// Only initialize untouched theme slots. The conditional update also checks the
// original pair on the server in case another admin saves during rendering.
const autoBrandColors=(()=>{
  const defaults={primary_color:'#0F2D24',secondary_color:'#7A9B87'};
  const keys=Object.keys(defaults);
  const missing=(org,k)=>!org[k]||org[k].toUpperCase()===defaults[k];
  const running=new WeakMap();
  function edits(org){
    const form=document.getElementById('organizationSettingsForm');
    return form&&keys.some((k,i)=>form.elements[i?'secondaryColor':'primaryColor'].value.toUpperCase()!==(org[k]||defaults[k]).toUpperCase());
  }
  async function fill(org,files){
    const before={...org};
    const palette=await logoColors.detect(files);
    if(state.organization!==org||!state.isAdmin||edits(org)||running.get(org)!==files.map(f=>f.hash).join(','))return;
    const changes={};
    for(const [i,c] of palette.entries()){
      const k=keys[i];
      if(!missing(before,k)||c.hex===defaults[k])continue;
      const other=keys[1-i];
      if(c.hex===(changes[other]||before[other]||'').toUpperCase())continue;
      changes[k]=c.hex;
    }
    if(!Object.keys(changes).length)return;
    let query=sb.from('organizations').update(changes).eq('id',org.id);
    for(const k of keys)query=before[k]==null?query.is(k,null):query.eq(k,before[k]);
    const {data,error}=await query.select('id,primary_color,secondary_color').maybeSingle();
    if(error)throw error;
    if(!data||state.organization!==org||edits(org))return;
    Object.assign(org,data);
    applyOrganizationTheme();
    const form=document.getElementById('organizationSettingsForm');
    if(form){
      form.elements.primaryColor.value=org.primary_color||defaults.primary_color;
      form.elements.secondaryColor.value=org.secondary_color||defaults.secondary_color;
    }
    const status=document.getElementById('brand-success')||document.getElementById('organizationSettingsMessage');
    if(status)status.textContent='Saved '+Object.keys(changes).map(k=>k.split('_')[0]+' '+changes[k]).join(' and ')+' from approved logos.';
  }
  return function(){
    const org=state.organization;
    if(!org||!state.isAdmin||state.previewAsUser||org.organization_type==='partner'||
       (state.delegatedAccess&&!state.delegatedAccess.grant?.can_manage_settings)||!keys.some(k=>missing(org,k)))return;
    const logos=state.brandAssets.filter(a=>a.organization_id===org.id&&a.category==='logo'&&a.approved)
      .sort((a,b)=>Number(!!b.is_primary_logo)-Number(!!a.is_primary_logo)||a.original_filename.localeCompare(b.original_filename));
    if(!logos.length)return;
    const signature=logos.map(a=>a.id).join(',');
    if(running.get(org)===signature)return;
    running.set(org,signature);
    const files=logos.map(a=>({category:'Logos',hash:a.id,name:a.original_filename,ext:a.original_filename.split('.').pop().toLowerCase(),
      read:()=>brandPreviews.original(a)}));
    return fill(org,files).catch(()=>{
      running.delete(org);
      if(state.organization!==org)return;
      const status=document.getElementById('brand-success')||document.getElementById('organizationSettingsMessage');
      if(status)status.textContent='Couldn’t save colors automatically. Set them in workspace settings.';
    });
  };
})();
