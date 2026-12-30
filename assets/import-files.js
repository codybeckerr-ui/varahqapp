// Local-only reader. Keep archives out of cloud storage and inflate a single file at a time.
const importFiles = (()=>{
  const MiB=1024*1024, maxFiles=2000, maxBytes=1024*MiB;
  const types={pdf:'application/pdf',ai:'application/illustrator',eps:'application/postscript',
    png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',svg:'image/svg+xml',ttf:'font/ttf',otf:'font/otf'};
  const stitches=['emb','dst','jef','exp','pes'];
  const labels={Logos:'logo',Icons:'icon','Brand Guidelines':'guideline','Licensed Fonts':'font',
    Embroidery:'embroidery','Embroidery Worksheets':'embroidery','Stitchout References':'embroidery',Headshots:'other',Photography:'other','Marketing Materials':'other',Other:'other'};
  const crcTable=Uint32Array.from({length:256},(_,n)=>{
    for(let j=0;j<8;j++)n=n&1?(n>>>1)^0xedb88320:n>>>1;
    return n;
  });
  async function unzip(zip){
    if(zip.size>maxBytes)throw Error('Use a ZIP smaller than 1 GB.');
    const read=async(start,end)=>new DataView(await zip.slice(start,end).arrayBuffer());
    const tail=await read(Math.max(0,zip.size-65557),zip.size);
    let end=tail.byteLength-22;
    while(end>=0&&(tail.getUint32(end,true)!==0x06054b50||end+22+tail.getUint16(end+20,true)!==tail.byteLength))end--;
    if(end<0||tail.getUint32(end+4,true))throw Error('Choose a complete, single ZIP file.');
    const count=tail.getUint16(end+10,true), start=tail.getUint32(end+16,true), length=tail.getUint32(end+12,true);
    if(count>10000||length>16*MiB||start+length>zip.size)throw Error('Split the archive into smaller ZIPs.');
    const dir=await read(start,start+length), decoder=new TextDecoder('utf-8',{fatal:true});
    let pos=0;
    const files=[];
    for(let i=0;i<count;i++){
      const u16=n=>dir.getUint16(pos+n,true),u32=n=>dir.getUint32(pos+n,true);
      if(u32(0)!==0x02014b50)throw Error('Damaged ZIP directory.');
      const flags=u16(8),method=u16(10),crc=u32(16),packed=u32(20),size=u32(24),offset=u32(42);
      const path=decoder.decode(new Uint8Array(dir.buffer,pos+46,u16(28)));
      const link=(u32(38)>>>28)===10;
      pos+=46+u16(28)+u16(30)+u16(32);
      if(path.endsWith('/'))continue;
      const issue=link?'Shortcut':flags&1?'Encrypted file':![0,8].includes(method)?'Unsupported compression':'';
      files.push({path,size,issue,async read(){
        const local=await read(offset,offset+30);
        const from=offset+30+local.getUint16(26,true)+local.getUint16(28,true);
        if(local.getUint32(0,true)!==0x04034b50||from+packed>start)throw Error('Invalid ZIP entry.');
        let stream=zip.slice(from,from+packed).stream();
        if(method===8)stream=stream.pipeThrough(new DecompressionStream('deflate-raw'));
        const reader=stream.getReader(), bytes=new Uint8Array(size);
        let written=0,check=-1;
        while(true){
          const {value,done}=await reader.read();
          if(done)break;
          if(written+value.length>size){await reader.cancel();throw Error('Invalid file size.');}
          bytes.set(value,written);written+=value.length;
          for(const byte of value)check=(check>>>8)^crcTable[(check^byte)&255];
        }
        if(written!==size||((~check)>>>0)!==crc)throw Error('Damaged file.');
        return new Blob([bytes]);
      }});
    }
    return files;
  }
  async function walk(entry,items){
    if(items.length>10000)throw Error('Split the folder into smaller batches.');
    if(entry.isFile){
      const file=await new Promise((ok,fail)=>entry.file(ok,fail));
      items.push({path:entry.fullPath.slice(1),size:file.size,read:async()=>file});
    }else if(entry.isDirectory){
      const reader=entry.createReader();
      while(true){
        const batch=await new Promise((ok,fail)=>reader.readEntries(ok,fail));
        if(!batch.length)break;
        for(const child of batch)await walk(child,items);
      }
    }
  }
  function group(path){
    const p=path.toLowerCase();
    if(/stitch[ -]?out|scanned proof|sew[ -]?out/.test(p))return 'Stitchout References';
    if(stitches.includes(p.split('.').pop()))return 'Embroidery';
    if(/embroid|stitches|production worksheet/.test(p))return p.endsWith('.pdf')?'Embroidery Worksheets':'Embroidery';
    if(/\.(ttf|otf)$/.test(p))return 'Licensed Fonts';
    if(/guideline|brand standards|style guide/.test(p))return 'Brand Guidelines';
    if(/icon|favicon/.test(p))return 'Icons';
    if(/logo|wordmark|lockup|brand mark/.test(p))return 'Logos';
    if(/headshots?|portraits?/.test(p))return 'Headshots';
    if(/photos?|photography/.test(p))return 'Photography';
    if(/brochures?|flyers?|postcards?|business cards?/.test(p))return 'Marketing Materials';
    return 'Other';
  }
  const normalize=s=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  const clean=s=>s.trim().replace(/(?:[ _-]+copy(?:\s+\d+)?|\s+\(\d+\))$/i,'').trim();
  const hash=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
  async function scan(input,mode,progress){
    let files=[],fallback='';
    if(input.length===1&&/\.zip$/i.test(input[0].name)&&!input[0].isDirectory){
      const zip=input[0].isFile?await new Promise((ok,fail)=>input[0].file(ok,fail)):input[0];
      fallback=zip.name.slice(0,-4);
      files=await unzip(zip);
    }else for(const f of input){
      if(f.isDirectory||f.isFile)await walk(f,files);
      else files.push({path:f.webkitRelativePath||f.name,size:f.size,read:async()=>f});
    }
    let total=0;
    const usable=[],ignored=[];
    for(const file of files){
      const parts=file.path.replaceAll('\\','/').split('/');
      if(parts.some(p=>!p||p.startsWith('.')||p==='__MACOSX'||/^(thumbs\.db|desktop\.ini)$/i.test(p)))continue;
      const name=parts.at(-1),ext=name.split('.').pop().toLowerCase();
      const issue=file.issue||(!Object.hasOwn(types,ext)&&!stitches.includes(ext)?'Unsupported file':
        !file.size?'Empty file':file.size>50*MiB?'Over 50 MB':name.length>255?'Filename too long':'');
      if(issue){ignored.push([file.path,issue]);continue;}
      total+=file.size;
      if(total>maxBytes||usable.length>=maxFiles)throw Error('Split into batches of up to 2,000 assets and 1 GB each.');
      usable.push({...file,name,parts,ext,mime:types[ext]||'application/octet-stream'});
    }
    if(!usable.length)throw Error('No supported brand files found. Choose the original folder or an unencrypted ZIP.');
    const common=usable.every(f=>f.parts.length>1&&f.parts[0]===usable[0].parts[0]);
    const level=mode==='bulk'&&common?1:0;
    if(mode==='bulk'&&usable.some(f=>/^(logos?|icons?|embroidery|brand guidelines|fonts?|photos?|artwork|assets|graphics|brand assets)$/i.test(f.parts.slice(0,-1)[level]||''))){
      throw Error('These look like asset folders. Choose One client, or select a parent folder containing one folder per client.');
    }
    const groups=new Map();
    usable.sort((a,b)=>a.path.localeCompare(b.path));
    for(const [idx,f] of usable.entries()){
      progress(idx+1,usable.length);
      const company=mode==='bulk'?f.parts.slice(0,-1)[level]:common?f.parts[0]:fallback;
      if(mode==='bulk'&&!company){ignored.push([f.path,'Place inside a company folder']);continue;}
      try{f.hash=await hash(await f.read());}
      catch{ignored.push([f.path,'Cannot read this file. Try the original folder.']);continue;}
      f.category=group(f.parts.slice(mode==='bulk'?level+1:common?1:0).join('/'));
      if(!groups.has(company))groups.set(company,{folder:company,name:clean(company||''),files:[]});
      groups.get(company).files.push(f);
    }
    if(!groups.size)throw Error('No readable assets found. Check the folder structure or try an uncompressed folder.');
    return {groups:[...groups.values()],ignored};
  }
  return {scan,normalize,hash,labels,clean};
})();
