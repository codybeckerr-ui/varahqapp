(()=>{
  const $=s=>document.querySelector(s),form=$('form'),drop=$('#drop'),error=$('[role=alert]');
  const clientMode=location.hash.startsWith('#client-');
  const link=location.hash.slice(clientMode?8:1);
  let files=[],busy=false,agency;
  window.addEventListener('hashchange',()=>location.reload());
  async function rpc(method,params){
    if(window.self!==window.top||!/^[a-f0-9-]{36}$/i.test(link))throw Error('Open the complete link provided by your company.');
    const res=await fetch('https://wzgfzopxltgfkejpofat.supabase.co/rest/v1/rpc/'+method,{
      method:'POST',headers:{apikey:'sb_publishable_R4UOrzo-lb95ExANWotdPw_2VSADYzc','Content-Type':'application/json'},
      body:JSON.stringify({link,...params}),cache:'no-store'
    });
    if(!res.ok){
      const {message,code}=await res.json().catch(()=>({}));
      const known=['This link is unavailable.','Upload inbox full. Please contact the recipient.','Check the artwork file format.','Check the contact details and file limits.','Unsupported file.','Too many unfinished uploads. Try again later.','Incomplete upload. Please retry.'];
      if(known.includes(message))throw Error(message);
      if(res.status===413)throw Error('The transfer was too large. Please send fewer files.');
      if(code==='57014'||res.status>=500)throw Error('The upload timed out. Your files are still selected. Please retry.');
      throw Error('Could not complete the request. Please try again.');
    }
    return res.json();
  }
  let pending;
  async function retry(method,params){
    for(let attempt=0;attempt<3;attempt++){
      try{return await rpc(method,params);}
      catch(e){
        if(attempt===2||(!(e instanceof TypeError)&&!e.message.includes('timed out')))throw e;
        await new Promise(resolve=>setTimeout(resolve,500*(attempt+1)));
      }
    }
  }
  async function send(payload){
    if(!files.length)return rpc('quick_submit',{submission:payload});
    payload.files=files.map(f=>({name:f.name,size:f.size}));
    const key=JSON.stringify(payload);
    if(pending?.key!==key)pending={key,transfer:crypto.randomUUID()};
    const args={client_mode:clientMode,transfer:pending.transfer};
    const size=196608,total=files.reduce((sum,f)=>sum+f.size,0);
    let done=0;
    for(const [file_index,f] of files.entries()){
      for(let offset=0,part=0;offset<f.size;offset+=size,part++){
        const slice=f.slice(offset,offset+size);
        const chunk=await new Promise((resolve,reject)=>{
          const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);
          reader.onerror=()=>reject(Error('File could not be read.'));reader.readAsDataURL(slice);
        });
        $('#send').textContent='Uploading '+(file_index+1)+' of '+files.length+' · '+Math.floor(100*done/total)+'%';
        const result=await retry('upload_part',{...args,file_index,part,chunk});
        if(result==='received')return;
        if(result!=='continue')throw Error('Incomplete upload. Please retry.');
        done+=slice.size;
      }
    }
    $('#send').textContent='Saving files…';
    if(await retry('finish_upload',{...args,submission:payload})!=='received')throw Error('Incomplete upload. Please retry.');
  }
  function render(){
    $('ul').replaceChildren();
    files.forEach((file,i)=>{
      const li=document.createElement('li'),remove=document.createElement('button');
      li.textContent=file.name;remove.textContent='Remove';remove.type='button';
      remove.onclick=()=>{if(!busy){pending=null;files.splice(i,1);error.textContent='';render();}};
      li.append(remove);$('ul').append(li);
    });
    $('#send').textContent=clientMode?'Upload files':files.length?'Send artwork to '+agency:'Send details to '+agency;
  }
  function add(batch){
    if(busy)return;
    const next=[...files,...batch];
    if(next.length>10||next.reduce((n,f)=>n+f.size,0)>10485760){error.textContent='Files not added. Choose up to 10 files totaling 10 MB or less.';return;}
    if(next.some(f=>!f.size||f.name.length>200||!/[.](pdf|png|jpe?g|ai|eps)$/i.test(f.name))){error.textContent='Files not added. Choose nonempty PDF, PNG, JPG, AI or EPS files.';return;}
    pending=null;files=next;error.textContent='';render();
  }
  $('input[type=file]').onchange=e=>{add(e.target.files);e.target.value='';};
  drop.ondragover=e=>{e.preventDefault();drop.classList.add('over');};
  drop.ondragleave=()=>drop.classList.remove('over');
  drop.ondrop=e=>{e.preventDefault();drop.classList.remove('over');add(e.dataTransfer.files);};
  form.onsubmit=async e=>{
    e.preventDefault();if(busy)return;
    const payload=Object.fromEntries(new FormData(form));payload.files=[];
    if(clientMode){
      delete payload.company;
      if(!files.length){error.textContent='Choose at least one file.';return;}
      if(!payload.contact.trim()){error.textContent='Enter your name.';return;}
    }else if(!payload.company.trim()||!payload.contact.trim()){error.textContent='Enter your name and company.';return;}
    busy=true;error.textContent='';$('#send').textContent='Sending…';
    for(const el of form.elements)el.disabled=true;
    try{
      await send(payload);
      form.reset();form.hidden=true;files=[];
      $('h1').textContent='Submission received';
      $('#intro').textContent=clientMode?'Your files were saved to '+agency+'. You can reuse this link for future uploads.':agency+' received your details'+(payload.files.length?' and artwork':'')+' for review. You can close this page.';
    }catch(e){
      error.textContent=e instanceof TypeError?'Connection interrupted. Your files are still selected. Please retry.':e.message;busy=false;for(const el of form.elements)el.disabled=false;render();
    }
  };
  rpc('upload_info',{client_mode:clientMode}).then(info=>{
    applyLinkTheme(info.palette);
    const name=clientMode?info:info.agency;
    if(clientMode){
      agency=name.client;
      $('#agency').textContent=name.agency;
      $('h1').textContent='Upload files for '+agency;
      $('#intro').textContent='Files go directly to '+agency+' in '+name.agency+'’s workspace.';
      $('[name=company]').closest('label').remove();
      $('#drop small').textContent='PDF, JPG, PNG, AI or EPS';
      $('footer').textContent='No sign-in needed. This link only accepts uploads. It cannot display files.';
      render();form.hidden=false;return;
    }
    agency=name;$('#agency').textContent=name;$('footer span').textContent=name;
    $('h1').textContent='Send files to '+name;
    $('#intro').textContent='Enter your company details and attach any artwork you’d like to share.';render();form.hidden=false;
  }).catch(e=>{$('h1').textContent='Unable to open upload';$('#intro').textContent=e.message;});
})();
