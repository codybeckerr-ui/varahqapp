// Use the visible logo, not the full document ink list (which includes hidden objects).
const importPalette=(()=>{
  const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
  const chroma=a=>Math.max(...a)-Math.min(...a);
  const hex=a=>'#'+a.map(x=>x.toString(16).padStart(2,'0')).join('').toUpperCase();
  async function render(file){
    const blob=await file.read(), c=document.createElement('canvas');
    const ctx=c.getContext('2d',{willReadFrequently:true});
    if(['ai','pdf'].includes(file.ext)){
      const pdf=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@5.6.205/build/pdf.min.mjs');
      pdf.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@5.6.205/build/pdf.worker.min.mjs';
      const task=pdf.getDocument({data:await blob.arrayBuffer(),isEvalSupported:false,maxImageSize:24000000});
      task.onPassword=()=>task.destroy();
      try{
        const page=await (await task.promise).getPage(1), box=page.getViewport({scale:1});
        const viewport=page.getViewport({scale:420/Math.max(box.width,box.height)});
        c.width=Math.ceil(viewport.width);c.height=Math.ceil(viewport.height);
        await page.render({canvasContext:ctx,viewport,background:'rgba(0,0,0,0)'}).promise;
      }finally{await task.destroy();}
    }else{
      const img=new Image(), url=URL.createObjectURL(blob.slice(0,blob.size,file.mime));
      try{
        img.src=url;await img.decode();
        const scale=420/Math.max(img.naturalWidth,img.naturalHeight);
        c.width=Math.ceil(img.naturalWidth*scale);c.height=Math.ceil(img.naturalHeight*scale);
        ctx.drawImage(img,0,0,c.width,c.height);
      }finally{URL.revokeObjectURL(url);}
    }
    return c;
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
      if(b.n<total*.035||top.length===5)break;
      if(!top.some(v=>distance(b.rgb,v.rgb)<42))top.push({...b,share:b.n/total});
    }
    return top;
  }
  async function detect(files){
    const clusters=[],seen=new Set();
    const logos=files.filter(f=>['Logos','Icons'].includes(f.category)&&
      /^(ai|pdf|svg|jpg|jpeg|png)$/.test(f.ext)&&
      !/proof|stitchout|worksheet|mock.?up|headshot|photo|campaign|holiday|awareness|fundraiser|pink ribbon|for pink|seasonal/i.test(f.name));
    for(const f of logos.sort((a,b)=>Number(b.category==='Logos')-Number(a.category==='Logos'))){
      if(seen.has(f.hash)||seen.size>=16)continue;
      seen.add(f.hash);
      try{
        const canvas=await render(f);
        f.thumb=canvas.toDataURL('image/webp',.8);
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
      if(chroma(v.rgb)<14)v.score*=Math.max(...v.rgb)<35?.25:.65;
      v.hex=hex(v.rgb);
    }
    const ranked=clusters.sort((a,b)=>b.score-a.score);
    const first=ranked[0];
    if(!first)return [];
    const second=ranked.slice(1).find(v=>distance(first.rgb,v.rgb)>62&&
      (v.sources.length>=2||first.sources.length===1&&first.sources.some(n=>v.sources.includes(n))));
    return [first,second].filter(Boolean);
  }
  return {detect};
})();
