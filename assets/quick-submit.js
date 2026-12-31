(()=>{
  const $=s=>document.querySelector(s),form=$('form'),drop=$('#drop'),error=$('[role=alert]');
  const clientMode=location.hash.startsWith('#client-');
  const link=location.hash.slice(clientMode?8:1);
  let files=[],busy=false,agency;
  window.addEventListener('hashchange',()=>location.reload());
  async function request(submission){
    if(window.self!==window.top||!/^[a-f0-9-]{36}$/i.test(link))throw Error('Open the complete link provided by your company.');
    const res=await fetch('https://wzgfzopxltgfkejpofat.supabase.co/rest/v1/rpc/'+(clientMode?'client_upload_submit':'quick_submit'),{
      method:'POST',headers:{apikey:'sb_publishable_R4UOrzo-lb95ExANWotdPw_2VSADYzc','Content-Type':'application/json'},
      body:JSON.stringify({link,submission}),cache:'no-store'
    });
    if(!res.ok){
      const msg=(await res.json().catch(()=>({}))).message;
      throw Error(['This link is unavailable.','Upload inbox full. Please contact the recipient.','Check the artwork file format.','Check the contact details and file limits.'].includes(msg)?msg:'Could not submit. Check your files and try again.');
    }
    return res.json();
  }
  function render(){
    $('ul').replaceChildren();
    files.forEach((file,i)=>{
      const li=document.createElement('li'),remove=document.createElement('button');
      li.textContent=file.name;remove.textContent='Remove';remove.type='button';
      remove.onclick=()=>{if(!busy){files.splice(i,1);error.textContent='';render();}};
      li.append(remove);$('ul').append(li);
    });
    $('#send').textContent=clientMode?'Upload files':files.length?'Send artwork to '+agency:'Send details to '+agency;
  }
  function add(batch){
    if(busy)return;
    const next=[...files,...batch];
    if(next.length>10||next.reduce((n,f)=>n+f.size,0)>10485760){error.textContent='Files not added. Choose up to 10 files totaling 10 MB or less.';return;}
    if(next.some(f=>!f.size||f.name.length>200||!/[.](pdf|png|jpe?g|ai|eps)$/i.test(f.name))){error.textContent='Files not added. Choose nonempty PDF, PNG, JPG, AI or EPS files.';return;}
    files=next;error.textContent='';render();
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
      for(const f of files){
        const data=await new Promise((resolve,reject)=>{
          const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(Error('File could not be read.'));reader.readAsDataURL(f);
        });
        payload.files.push({name:f.name,data});
      }
      await request(payload);
      form.reset();form.hidden=true;files=[];
      $('h1').textContent='Submission received';
      $('#intro').textContent=clientMode?'Your files were saved to '+agency+'. You can reuse this link for future uploads.':agency+' received your details'+(payload.files.length?' and artwork':'')+' for review. You can close this page.';
    }catch(e){
      error.textContent=e.message;busy=false;for(const el of form.elements)el.disabled=false;render();
    }
  };
  request().then(name=>{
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
