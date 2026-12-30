// Read only embedded artwork. Never execute PostScript or interpret machine commands.
const previewFormats=(()=>{
  function check(ok){if(!ok)throw Error('No compatible preview');}
  const u32=(b,p)=>new DataView(b.buffer,b.byteOffset,b.length).getUint32(p,true);
  const text=b=>new TextDecoder('latin1').decode(b);
  async function emb(b){
    // Wilcom CFB v3: follow directory and mini-stream chains to DESIGN_ICON.
    check(u32(b,0)===0xe011cfd0&&u32(b,4)===0xe11ab1a1&&b[30]===9&&b[32]===6);
    const sector=i=>b.subarray((i+1)*512,(i+2)*512);
    const fatCount=u32(b,44);
    check(fatCount>0&&fatCount<=109);
    const fat=new Uint8Array(512*fatCount);
    for(let i=0;i<fatCount;i++)fat.set(sector(u32(b,76+i*4)),i*512);
    function chain(i,limit,table=fat,read=sector){
      const out=new Uint8Array(limit),seen=new Set();
      let at=0;
      while(i!==0xfffffffe&&at<limit){
        check(!seen.has(i)&&i*4<table.length);seen.add(i);
        const chunk=read(i).subarray(0,limit-at);
        check(chunk.length);out.set(chunk,at);at+=chunk.length;
        i=u32(table,i*4);
      }
      return out.subarray(0,at);
    }
    const dir=chain(u32(b,48),262144),decoder=new TextDecoder('utf-16le');
    let entry;
    for(let i=0;i+128<=dir.length;i+=128){
      if(dir[i+66]===2&&decoder.decode(dir.subarray(i,i+22))==='DESIGN_ICON'){entry=i;break;}
    }
    check(entry);
    const size=u32(dir,entry+120),start=u32(dir,entry+116);
    check(size>4&&size<=2097152);
    let icon;
    if(size<4096){
      const small=chain(u32(b,60),262144),root=chain(u32(dir,116),Math.min(u32(dir,120),4194304));
      icon=chain(start,size,small,i=>root.subarray(i*64,i*64+64));
    }else icon=chain(start,size);
    if(text(icon.subarray(0,2))!=='BM'){
      const length=u32(icon,0);check(length>54&&length<=4194304);
      const reader=new Blob([icon.subarray(4)]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
      icon=new Uint8Array(length);
      let at=0;
      try{
        while(true){
          const {done,value}=await reader.read();if(done)break;
          icon.set(value,at);at+=value.length;
        }
        check(at===length);
      }finally{await reader.cancel();}
    }
    check(text(icon.subarray(0,2))==='BM'&&u32(icon,18)<=4096&&u32(icon,22)<=4096);
    return new Blob([icon],{type:'image/bmp'});
  }
  function dst(b,side){
    check(text(b.subarray(0,3))==='LA:'&&b.length<3000000);
    let x=0,y=0,left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
    const path=new Path2D();
    path.moveTo(0,0);
    const signed=(byte,pos,neg)=>((byte>>pos)&1)-((byte>>neg)&1);
    for(let i=512;i+2<b.length;i+=3){
      const a=b[i],d=b[i+1],c=b[i+2];
      if(c===0xf3)break;
      const axis=(p,q,r,s,t,u)=>signed(a,p,q)+3*signed(d,p,q)+9*signed(a,r,s)+27*signed(d,r,s)+81*signed(c,t,u);
      const ox=x,oy=y;
      x+=axis(0,1,2,3,2,3);y-=axis(7,6,5,4,5,4);
      if(c&192){path.moveTo(x,y);continue;}
      path.lineTo(x,y);
      left=Math.min(left,x,ox);right=Math.max(right,x,ox);top=Math.min(top,y,oy);bottom=Math.max(bottom,y,oy);
    }
    check(right>left&&bottom>top);
    const scale=(side-12)/Math.max(right-left,bottom-top);
    const canvas=document.createElement('canvas');
    canvas.width=Math.ceil((right-left)*scale)+12;canvas.height=Math.ceil((bottom-top)*scale)+12;
    const ctx=canvas.getContext('2d');
    ctx.translate(6-left*scale,6-top*scale);ctx.scale(scale,scale);
    ctx.lineWidth=2;ctx.strokeStyle='#243a32';ctx.stroke(path);
    return canvas;
  }
  // Adobe binary EPS can contain a single-strip, indexed TIFF with alpha.
  function indexedPreview(b){
    const offset=u32(b,20),length=u32(b,24);
    check(offset>=30&&length&&offset+length<=b.length);
    const t=b.subarray(offset,offset+length),v=new DataView(t.buffer,t.byteOffset,t.length);
    const short=p=>v.getUint16(p,true);
    check(u32(t,0)===0x002a4949);
    const dir=u32(t,4),tags=new Map();
    check(short(dir)<=128);
    for(let j=0;j<short(dir);j++){
      const p=dir+2+j*12;
      tags.set(short(p),u32(t,p+8));
    }
    const get=k=>tags.get(k),w=get(256),h=get(257),channels=get(277),start=get(273),map=get(320);
    check(w&&h&&w*h<=4000000&&get(259)===1&&get(262)===3&&get(258)===8&&[1,2].includes(channels));
    check(map+1536<=length&&start+w*h*channels<=length&&get(279)===w*h*channels);
    const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d'),img=ctx.createImageData(w,h);
    for(let i=0,p=start;i<w*h;i++,p+=channels){
      for(let j=0;j<3;j++)img.data[i*4+j]=short(map+512*j+t[p]*2)>>8;
      img.data[i*4+3]=channels===2?t[p+1]:255;
    }
    ctx.putImageData(img,0,0);return canvas;
  }
  function eps(b){
    if(u32(b,0)===0xc6d3d0c5&&u32(b,24))return indexedPreview(b);
    // EPSI interchange preview, 1/2/4/8 bit grayscale.
    const src=text(b.subarray(0,8388608));
    const m=/%%BeginPreview:\s+(\d+)\s+(\d+)\s+(\d+)\s+\d+\s+([%\s0-9a-f]+?)%%EndPreview/i.exec(src);
    check(m);
    const w=+m[1],h=+m[2],depth=+m[3],hex=m[4].replace(/[%\s]/g,'');
    check(w&&h&&w<=4096&&h<=4096&&w*h<=4000000&&[1,2,4,8].includes(depth));
    const stride=Math.ceil(w*depth/8),mask=(1<<depth)-1;
    check(hex.length>=stride*h*2);
    const c=document.createElement('canvas');c.width=w;c.height=h;
    const ctx=c.getContext('2d'),pixels=ctx.createImageData(w,h);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const offset=2*(y*stride+Math.floor(x*depth/8));
      const value=(parseInt(hex.slice(offset,offset+2),16)>>(8-depth-x*depth%8))&mask;
      const i=(y*w+x)*4;
      pixels.data.fill(255-Math.round(255*value/mask),i,i+3);pixels.data[i+3]=255;
    }
    ctx.putImageData(pixels,0,0);return c;
  }
  return {emb,dst,eps};
})();
