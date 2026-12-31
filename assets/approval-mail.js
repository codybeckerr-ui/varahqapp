const approvalMail=(()=>{
  const h=escapeHtml;
  async function open(v,issue=''){
    if(!v?.token)return;
    const workspace=state.organization.id;
    const el=document.createElement('dialog');
    el.className='studio st-dialog proof-mail';
    el.setAttribute('aria-label','Email proof');
    el.innerHTML=`<div class="st-bar"><h2 class="st-grow">Email proof</h2><button type="button" data-exit>Close</button></div>
      <p>${h(v.title)} · Version ${h(v.version)}</p><p role="alert"></p><div data-compose>Loading…</div>`;
    document.body.append(el);el.onclose=()=>el.remove();el.showModal();
    const q=s=>el.querySelector(s),error=q('[role=alert]');
    q('[data-exit]').onclick=()=>el.close();
    const active=()=>el.open&&workspace===state.organization.id;
    let data={issues:[],preferences:{}};
    if(magazine.enabled()&&studio.on('projects')){
      try{
        const result=await sb.rpc('publication_desk',{workspace,issue:issue||null});
        if(result.error||!result.data?.issues)throw Error();
        data=result.data;
      }catch{error.textContent='Publication settings unavailable. Check the brand and deadline before continuing.'}
    }
    if(!active())return;
    q('[data-compose]').innerHTML=`<form class="st-stack">
      <div class="mag-grid"><label>Recipient<input type="email" name="to" placeholder="advertiser@example.com" maxlength="254"></label>
      <label>Email type<select name="kind"><option value="review">Approval request</option><option value="reminder">Reminder</option></select></label></div>
      ${data.issues.length?`<label>Use branding from<select name="issue"><option value="">${h(state.organization.name)} · Workspace</option>${data.issues.map(i=>`<option value="${h(i.id)}" ${issue===i.id?'selected':''}>${h(i.title)} · ${h(i.name)}</option>`).join('')}</select></label>`:''}
      <div class="mag-grid"><label>Display name<input name="brand" required maxlength="120"></label><label>Artwork deadline<input type="date" name="deadline"></label></div>
      <label>Subject<input name="subject" required maxlength="200"></label>
      <label>Message<textarea name="message" required rows="4" maxlength="1800"></textarea></label>
      <div data-auto hidden><label class="st-row"><input type="checkbox" name="schedule"> Automatically remind this recipient while approval is pending</label>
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
    const message=()=>{
      const reminder=f.kind.value==='reminder';
      const project=v.project_title?.replace(/[\r\n]+/g,' ').trim();
      const subject=cfg.subject||(project?project+' · Proof for approval':f.brand.value+' · '+v.title);
      f.subject.value=((reminder?'Reminder · ':'')+subject).slice(0,200);
      f.message.value=reminder?(cfg.reminder||'A quick reminder to review your artwork before the deadline.'):(cfg.message||'Please review your artwork and approve it or request changes.');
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
    f.deadline.onchange=rules;
    const defaults=()=>{
      const i=data.issues.find(i=>i.id===f.issue?.value);
      cfg=i?{...data.preferences[i.publication],...data.preferences[i.id]}:{};
      f.brand.value=cfg.brand||i?.title||state.organization.name;
      f.deadline.value=i?.deadline||'';
      f.lead.value=String(cfg.lead??3);
      f.followup.value=cfg.reminder||'A quick reminder to review your artwork before the deadline.';
      f.schedule.checked=!!i?.deadline&&i.deadline>new Date().toLocaleDateString('sv-SE',{timeZone:'America/Chicago'});
      message();rules();
    };
    defaults();
    if(f.issue)f.issue.onchange=defaults;
    f.kind.onchange=()=>{message();rules()};
    form.oninput=()=>{revision++;preview=null;panel.hidden=true;status.textContent='';error.textContent=''};
    async function request(action){
      const {data:{session}}=await sb.auth.getSession();
      if(!session||!active())throw Error('Reopen this proof after signing in.');
      const res=await fetch('/api/approval',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},
        body:JSON.stringify({action,workspace,issue:f.issue?.value||'',schedule:f.schedule.checked&&!q('[data-auto]').hidden,
          lead:Number(f.lead.value),followup:f.followup.value,proof:v.id,version:v.version,brand:f.brand.value,accent:cfg.accent||'#145848',deadline:f.deadline.value,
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
