(()=>{
  const link=location.hash.slice(1),form=document.querySelector('form');
  const result=document.getElementById('result'),review=document.getElementById('review');
  async function request(fields={}){
    if(window.top!==window.self||!/^[a-f0-9-]{36}$/i.test(link))throw Error('Open the complete link from the sender.');
    const res=await fetch('https://wzgfzopxltgfkejpofat.supabase.co/rest/v1/rpc/ditto_review',{
      method:'POST',headers:{apikey:'sb_publishable_R4UOrzo-lb95ExANWotdPw_2VSADYzc','Content-Type':'application/json'},
      body:JSON.stringify({link,...fields}),cache:'no-store'
    });
    if(!res.ok)throw Error(res.status===400?'This proof is no longer available. Ask the sender for the latest link.':'Unable to reach Ditto. Try again later.');
    return res.json();
  }
  function finish(message){
    review.remove();result.hidden=false;result.textContent=message;
  }
  request().then(data=>{
    applyLinkTheme(data.palette);
    document.getElementById('company').textContent=data.company;
    document.querySelector('h1').textContent=data.title;
    document.getElementById('version').textContent='Version '+data.version;
    showPages(document.getElementById('art'),data.images);
    result.hidden=true;review.hidden=false;
  }).catch(e=>finish(e.message));
  form.onsubmit=async e=>{
    e.preventDefault();
    const decision=e.submitter?.value;if(!decision)return;
    const person=form.elements.person.value.trim(),note=form.elements.note.value.trim();
    const error=form.querySelector('[role=alert]');
    if(!person||(!note&&decision==='Changes requested')){error.textContent=!person?'Enter your name.':'Describe what needs to change.';return;}
    if(decision==='Approved'&&!form.elements.release.checked){
      error.textContent='Confirm that this artwork is ready for production.';form.elements.release.focus();return;
    }
    if(decision==='Changes requested'&&!confirm('Send your changes and close this review?'))return;
    const buttons=form.querySelectorAll('button');buttons.forEach(b=>b.disabled=true);
    try{await request({decision,person,note});finish(decision==='Approved'?'Artwork approved. Your decision has been recorded.':'Changes requested. Your feedback has been recorded.');}
    catch(e){error.textContent=e.message;buttons.forEach(b=>b.disabled=false);}
  };
})();
