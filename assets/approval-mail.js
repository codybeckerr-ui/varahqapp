const approvalMail=(()=>{
  const h=escapeHtml;
  async function open(v,issue=''){
    if(!v?.token)return;
    const workspace=state.organization.id;
    const el=document.createElement('dialog');
    el.className='studio st-dialog proof-mail';
    el.setAttribute('aria-label','Email proof');
    el.innerHTML=`<div class="st-bar"><h2 class="st-grow">Email proof</h2><button type="button" data-exit>Close</button></div>
      ${v.document_folder&&projectRules.internal(v.filename)?'<strong role="note">Internal document · Verify this file is intended for the recipient before sharing.</strong>':''}
      <p>${h(v.title)} · Version ${h(v.version)}</p><p role="alert"></p><div data-compose>Loading…</div>`;
    document.body.append(el);el.onclose=()=>el.remove();el.showModal();
    const q=s=>el.querySelector(s),error=q('[role=alert]');
    q('[data-exit]').onclick=()=>el.close();
    const active=()=>el.open&&workspace===state.organization.id;
    let client=null;
    async function contacts(op='list',details={}){
      const result=await sb.rpc('ditto_proof_contacts',{workspace,review:v.id,op,details});
      if(result.error)throw Error(result.error.message||'Could not load contacts.');
      return Array.isArray(result.data?.contacts)?result.data:null;
    }
    if(v.project_title||v.document_folder||v.media){
      try{client=await contacts();}
      catch{error.textContent='Could not load client contacts. Enter the recipient manually.';}
    }
    let projectDetails;
    if(v.document_folder&&studio.smartEnabled()){
      try{
        const project=await sb.rpc('ditto_smart_projects',{workspace,action:'get',args:{folder:v.document_folder}});
        projectDetails=project.data?.details;
      }catch{/* Manually entered proof details remain available. */}
    }
    let data={issues:[],preferences:{}};
    if(magazine.enabled()&&studio.on('projects')){
      try{
        const result=await sb.rpc('publication_desk',{workspace,issue:issue||null});
        if(result.error||!result.data?.issues)throw Error();
        data=result.data;
      }catch{error.textContent='Publication settings unavailable. Check the brand and deadline before continuing.'}
    }
    if(!active())return;
    let agency={},customer={};
    const branded=emailBranding.enabled();
    if(branded){
      try{
        agency=(await emailBranding.rpc(workspace,'read'))?.config||{};
        if(client?.relationship)customer=(await emailBranding.rpc(workspace,'read','client:'+client.relationship))?.config||{};
      }catch{error.textContent='Email branding unavailable. Check the preview before sending.'}
    }
    if(!active())return;
    q('[data-compose]').innerHTML=`<form class="st-stack">
      ${client?`<div><strong>${h(client.company)}</strong>
        <label style="min-width:0">Client contact<select data-recipient style="width:100%;max-width:100%"></select></label></div>`:''}
      <div class="mag-grid"><label>Recipient<input type="email" name="to" placeholder="name@example.com" maxlength="254"></label>
      <label>Email type<select name="kind"><option value="review">Approval request</option><option value="reminder">Reminder</option></select></label></div>
      ${client?`<details><summary>Manage proof contacts</summary><div class="st-stack">
        <small>Enter the recipient email above, then save it for future proofs for ${h(client.company)}.</small>
        <label>Contact name (optional)<input data-contact-name maxlength="100"></label>
        <div class="st-buttons"><button type="button" data-save-contact>Save contact</button>
        <button type="button" data-remove-contact hidden>Remove saved contact</button></div>
        <small data-contact-status aria-live="polite"></small></div></details>`:''}
      ${data.issues.length?`<label>Use branding from<select name="issue"><option value="">${h(state.organization.name)} · Workspace</option>${data.issues.map(i=>`<option value="${h(i.id)}" ${issue===i.id?'selected':''}>${h(i.title)} · ${h(i.name)}</option>`).join('')}</select></label>`:''}
      <div class="mag-grid"><label>Display name<input name="brand" required maxlength="120"></label><label>Artwork deadline<input type="date" name="deadline"></label></div>
      <small data-identity></small><small data-expiry></small>
      <label>Subject<input name="subject" required maxlength="200"></label>
      <label>Message<textarea name="message" required rows="4" maxlength="1800"></textarea></label>
      <button type="button" data-reset-wording>Reset wording</button><div data-auto hidden><label class="st-row"><input type="checkbox" name="schedule"> Automatically remind this recipient while approval is pending</label>
      <div data-rules hidden><label>Send at 9 AM Central<select name="lead">${[0,1,2,3,5,7,14].map(n=>`<option value="${n}">${n?n+' days before and on the deadline':'On the deadline only'}</option>`).join('')}</select></label>
      <label>Reminder message<textarea rows="3" maxlength="1200" name="followup"></textarea></label>
      <small>Only future dates before the link expires are included. Changing the issue deadline cancels this schedule.</small></div></div>
      <div data-jobs></div>
      <button class="st-primary" type="submit">Preview email</button></form>
      <section data-preview hidden><iframe sandbox title="Approval email preview"></iframe>
      <p data-info></p><div class="st-buttons">
      <button type="button" data-send class="st-primary" hidden>Send email</button>
      <button type="button" data-copy>Copy formatted email</button>
      <button type="button" data-draft>Download draft</button>
      <button type="button" data-app>Open plain text email</button></div>
      <p role="status" aria-live="polite"></p></section>`;
    const form=q('form'),f=form.elements,panel=q('[data-preview]'),info=q('[data-info]'),status=q('[role=status]');
    let cfg={},revision=0,preview,locked=false;
    const drafts=new Map();
    const message=()=>{
      const reminder=f.kind.value==='reminder';
      const project=projectRules.compact(v.project_title).replace(/[\r\n]+/g,' ').trim();
      const subject=emailBranding.subject(cfg.subject,project,v.title,f.brand.value)||(project?project+' · Proof for approval':f.brand.value+' · '+v.title);
      f.subject.value=((reminder?'Reminder · ':'')+subject).slice(0,200);
      f.message.value=reminder?(cfg.reminder||'A quick reminder to review your artwork before the deadline.'):(cfg.message||'Please review your artwork and approve it or request changes.');
      Object.assign(f.subject,{value:drafts.get(f.kind.value)?.subject??f.subject.value});
      f.message.value=drafts.get(f.kind.value)?.message??f.message.value;
    };
    q('[data-reset-wording]').onclick=()=>{
      drafts.delete(f.kind.value);message();revision++;preview=null;panel.hidden=true
    };
    function rules(){
      q('[data-auto]').hidden=!f.deadline.value||f.kind.value!=='review';
      q('[data-rules]').hidden=!f.schedule.checked;
    }
    async function jobs(cancel_id=null){
      const {data:jobs,error:problem}=await sb.rpc('ditto_followups',{workspace,review:v.id,edition:v.version,cancel_id});
      if(!active()||!Array.isArray(jobs)||problem)return;
      q('[data-jobs]').innerHTML=jobs.map(j=>`<div class="st-row"><small>${h(j.recipient)} · ${h(j.due)} · ${h(j.state)}</small>${['scheduled','queued'].includes(j.state)?`<button type="button" data-cancel-mail="${h(j.id)}">Cancel reminder</button>`:''}</div>`).join('');
    }
    q('[data-jobs]').onclick=e=>{
      const id=e.target.dataset.cancelMail;
      if(id&&confirm('Cancel this reminder?'))jobs(id).catch(()=>error.textContent='Refresh to check reminder status.');
    };
    jobs().catch(()=>{});
    f.schedule.onchange=rules;
    function showExpiry(){
      const date=f.deadline.valueAsDate;
      if(date&&f.kind.value==='review'){
        date.setUTCDate(date.getUTCDate()+7);
        q('[data-expiry]').textContent='Sending or downloading this request keeps the link valid through '+date.toLocaleDateString('en-US',{dateStyle:'medium',timeZone:'UTC'})+' at 11:59 PM Central.';
      }else q('[data-expiry]').textContent='Link expires '+new Date(v.expires).toLocaleString('en-US',{timeZone:'America/Chicago',dateStyle:'medium',timeStyle:'short'})+' Central.';
    }
    f.deadline.onchange=()=>{rules();showExpiry()};
    f.deadline.oninput=showExpiry;
    let selection=0;
    const defaults=async()=>{
      const id=++selection;
      revision++;preview=null;panel.hidden=true;form.inert=true;
      const i=data.issues.find(i=>i.id===f.issue?.value);
      let publication={};
      if(i&&branded){
        try{publication=(await emailBranding.rpc(workspace,'read','publication:'+i.publication))?.config||{}}
        catch{error.textContent='Check the publication branding before sending.'}
      }
      if(!active()||id!==selection)return;
      form.inert=false;
      cfg={sender:emailBranding.senderName(),...emailBranding.colors(),...agency,...customer,...(i?{brand:i.title,...data.preferences[i.publication],...publication,...data.preferences[i.id]}:{})};
      const identity=q('[data-identity]');
      identity.textContent='Sending as '+cfg.sender+' · Review button '+cfg.button;
      if(/^#[a-f0-9]{6}$/i.test(cfg.button))identity.style.cssText='border-left:14px solid '+cfg.button+';padding-left:8px';
      f.brand.value=cfg.brand||i?.title||state.organization.name;
      f.deadline.value=i?.deadline||projectDetails?.Deadline||'';
      f.lead.value=String(cfg.lead??3);
      f.followup.value=cfg.reminder||'A quick reminder to review your artwork before the deadline.';
      f.schedule.checked=studio.on('reminders')&&!!i?.deadline&&i.deadline>new Date().toLocaleDateString('sv-SE',{timeZone:'America/Chicago'});
      message();rules();showExpiry();
    };
    await defaults();
    if(!active())return;
    if(f.issue)f.issue.onchange=defaults;
    f.kind.onchange=()=>{message();rules();showExpiry()};
    form.oninput=e=>{
      if(e.target===f.subject||e.target===f.message){
        const key=f.kind.value;
        drafts.set(key,{...drafts.get(key),[e.target.name]:e.target.value});
      }
      revision++;preview=null;panel.hidden=true;status.textContent='';error.textContent=''};
    async function request(action){
      if(client){
        const latest=await contacts();
        if(!active()||latest?.relationship!==client.relationship)throw Error('Client changed. Close and reopen the proof.');
      }
      const {data:{session}}=await sb.auth.getSession();
      if(!session||!active())throw Error('Reopen this proof after signing in.');
      const res=await fetch('/api/approval',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},
        body:JSON.stringify({action,workspace,issue:f.issue?.value||'',schedule:f.schedule.checked&&!q('[data-auto]').hidden,
          lead:Number(f.lead.value),followup:f.followup.value,proof:v.id,version:v.version,brand:f.brand.value,sender:cfg.sender,signature:cfg.signature,logo:cfg.logo,button:cfg.button,accent:cfg.accent||cfg.button,deadline:f.deadline.value,
          to:f.to.value.trim(),subject:f.subject.value,message:f.message.value,reminder:f.kind.value==='reminder'})});
      const out=await res.json();
      if(!res.ok)throw Error(out.error||'Could not prepare this email.');
      return out;
    }
    const run=async work=>{
      if(locked||!active())return;
      locked=true;error.textContent='';status.textContent='';
      const nodes=el.querySelectorAll('input,textarea,button,select');nodes.forEach(n=>n.disabled=true);
      try{await work()}catch(e){error.textContent=e.message;error.scrollIntoView({block:'nearest'})}
      finally{nodes.forEach(n=>n.disabled=false);locked=false}
    };
    if(client){
      const picker=q('[data-recipient]'),name=q('[data-contact-name]'),remove=q('[data-remove-contact]');
      function sync(){
        const item=client.contacts.find(c=>c.email===f.to.value.trim().toLowerCase());
        picker.value=item?.email||'';
        name.value=item?.name||'';
        remove.hidden=!item?.saved;
      }
      function display(address){
        picker.replaceChildren(new Option(client.contacts.length?'Choose a contact or enter an email':'No saved contacts yet',''));
        for(const c of client.contacts)picker.add(new Option(c.name?c.name+' · '+c.email:c.email,c.email));
        picker.parentElement.hidden=!client.contacts.length;
        f.to.value=address;
        sync();
        f.to.dispatchEvent(new Event('input',{bubbles:true}));
      }
      picker.onchange=()=>{f.to.value=picker.value;f.to.dispatchEvent(new Event('input',{bubbles:true}))};
      f.to.addEventListener('input',sync);
      const contact=String(projectDetails?.Contact||'').trim().toLowerCase();
      const known=client.contacts.find(c=>c.email.trim().toLowerCase()===contact);
      f.to.placeholder=client.contacts.length?'Choose a contact or enter an email':'Enter a recipient email';
      display(known?.email||(!contact&&client.contacts.length===1?client.contacts[0].email:''));
      if(!f.to.value){
        const hint=document.createElement('small');
        hint.textContent=contact?'Project contact could not be matched. Verify the recipient.':client.contacts.length?'Choose the recipient for this proof.':'No saved proof contacts. Enter an email or save one below.';
        f.to.after(hint);
        f.to.addEventListener('input',()=>hint.hidden=!!f.to.value);
      }
      async function changeContact(op){
        const email=f.to.value.trim().toLowerCase();
        if(!email||!f.to.checkValidity()||!email.split('@')[1]?.includes('.')){
          error.textContent='Enter a valid recipient email first.';return;
        }
        if(op==='remove'&&!confirm('Remove '+email+' from saved proof contacts for '+client.company+'?'))return;
        await run(async()=>{
          const updated=await contacts(op,{relationship:client.relationship,email,name:name.value.trim()});
          if(!active())return;
          if(!updated)throw Error('Reopen the proof to refresh contacts.');
          client=updated;
          display(op==='save'?email:'');
          q('[data-contact-status]').textContent=op==='save'?'Contact saved.':'Saved contact removed.';
        });
      }
      q('[data-save-contact]').onclick=()=>changeContact('save');
      remove.onclick=()=>changeContact('remove');
    }
    form.onsubmit=e=>{
      e.preventDefault();
      run(async()=>{
        const rev=revision;
        const out=await request('preview');
        if(!active()||rev!==revision)return;
        preview=out;
        q('iframe').srcdoc=out.html;
        panel.hidden=false;
        q('[data-send]').hidden=!out.enabled;
        info.textContent=out.enabled?'From '+out.sender:'Draft mode · Copy into your email app or download an editable .eml file. No email has been sent.';
        if(out.enabled&&out.dates?.length)info.textContent+=' · Pending approval reminders at 9 AM Central on '+out.dates.join(' and ');
        panel.scrollIntoView({block:'start'});
      });
    };
    q('[data-copy]').onclick=()=>run(async()=>{
      const formatted=new Blob([preview.html],{type:'text/html'}),plain=new Blob([preview.text],{type:'text/plain'});
      try{await navigator.clipboard.write([new ClipboardItem({'text/html':formatted,'text/plain':plain})])}
      catch{throw Error('Formatted copying is unavailable. Download the draft instead.')}
      status.textContent='Email body copied. Paste it into a new email and add the subject and recipient.';
    });
    q('[data-draft]').onclick=()=>run(async()=>{
      const {eml}=await request('draft');
      if(!active())return;
      const a=document.createElement('a');
      a.href=URL.createObjectURL(new Blob([eml],{type:'message/rfc822'}));a.download='Proof-v'+v.version+'.eml';a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      status.textContent='Draft downloaded. Open it in a compatible mail app and check the recipient.';
    });
    q('[data-app]').onclick=()=>{location.href='mailto:'+encodeURIComponent(f.to.value)+'?subject='+encodeURIComponent(preview.subject)+'&body='+encodeURIComponent(preview.text)};
    q('[data-send]').onclick=()=>run(async()=>{
      if(!f.to.value.trim())throw Error('Enter the recipient, then preview again.');
      if(!preview?.enabled||!confirm('Send this private proof to '+f.to.value+'?'+(preview.dates?.length?' Pending approval reminders on '+preview.dates.join(' and ')+'.':'' )))return;
      const result=await request('send');
      if(result.accepted&&active())q('[data-compose]').textContent='Submitted for delivery to '+f.to.value+'. '+(result.warning?'Check reminder status before retrying. The request was sent.':result.scheduled?result.scheduled+' reminders scheduled. Reopen Email proof to manage them.':'');
    });
  }
  return {open};
})();
