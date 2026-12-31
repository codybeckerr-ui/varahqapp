const emailBranding=(()=>{
  const h=escapeHtml;
  const enabled=()=>state.isAdmin&&!state.delegatedAccess&&state.organization?.organization_type==='partner';
  const base={sender:'',accent:'#64748B',button:'#334155',message:'Please review your artwork and approve it or request changes.',
    reminder:'A quick reminder to review your artwork before the deadline.'};
  function clientColors(id){
    if(!id)return {};
    const rel=agencyWorkspace.clients?.find(c=>c.id===id&&c.status==='active'&&c.access?.can_view);
    const org=rel&&agencyClientOrganization(rel);
    const button=workspaceColors.override(org,0),accent=workspaceColors.override(org,1);
    return {...(button?{button}:{}),...(accent?{accent}:{})};
  }
  function senderName(){
    return (state.organization.name||'').replace(/[<>\x00-\x1f\x7f]/g,' ').trim().slice(0,120);
  }
  function colors(){
    const org=state.organization;
    const entry=[0,1].some(i=>workspaceColors.automatic(org,i))?workspaceColors.scan(org):null;
    const [primary,secondary]=workspaceColors.resolved(org,entry?.palette);
    return {button:primary,accent:secondary};
  }
  const subject=(template,project,title,brand)=>(template||'').replace(/\{(project|proof|brand)\}/g,(_,k)=>({project:project||title,proof:title,brand})[k]);
  async function rpc(workspace,op,target='agency',extra={}){
    const result=await sb.rpc('ditto_email_branding',{workspace,op,target,...extra});
    if(result.error||workspace!==state.organization.id||!enabled())throw Error(result.error?.message||'Reopen the agency to continue.');
    return result.data;
  }
  async function logoData(source){
    const canvas=document.createElement('canvas');
    for(const size of [540,360,240,160]){
      const ratio=Math.min(1,size/source.width,size*.45/source.height);
      canvas.width=Math.max(1,Math.round(source.width*ratio));
      canvas.height=Math.max(1,Math.round(source.height*ratio));
      canvas.getContext('2d').drawImage(source,0,0,canvas.width,canvas.height);
      const url=canvas.toDataURL('image/png');
      if(url.length<=135000)return url;
    }
    throw Error('Choose a smaller logo.');
  }
  function mount(){
    if(!enabled())return;
    const ws=state.organization.id;
    const panel=document.createElement('details');
    panel.className='studio st-panel email-branding';
    panel.innerHTML='<summary>Email Branding</summary><div data-editor>Loading…</div>';
    content.querySelector('[data-st-form=configure]').closest('.st-panel').after(panel);
    const root=panel.querySelector('[data-editor]');
    const active=()=>panel.isConnected&&state.organization.id===ws&&enabled();
    let started=false;
    panel.ontoggle=async()=>{
      if(!panel.open||started)return;
      started=true;
      try{
        const choices=await rpc(ws,'choices');
        if(!active())return;
        const group=(type,label,list)=>list?.length?`<optgroup label="${label}">${list.map(x=>`<option value="${type}:${h(x.id)}">${h(x.name)}</option>`).join('')}</optgroup>`:'';
        root.innerHTML=`<p>Set defaults for new proof emails. Individual issues can override these settings. Existing reminders keep their original message.</p>
          <label>Customize<select data-scope><option value="agency">Agency defaults</option>${group('client','Clients',choices.clients)}${studio.publishing()?group('publication','Publications',choices.publications):''}</select></label>
          <div data-fields></div>`;
        const picker=root.querySelector('[data-scope]'),fields=root.querySelector('[data-fields]');
        let previous='agency',dirty=false,sequence=0;
        async function load(){
          if(dirty&&!confirm('Discard unsaved email changes?')){picker.value=previous;return}
          const target=previous=picker.value,own=target==='agency',seq=++sequence;
          dirty=false;picker.disabled=true;fields.textContent='Loading…';
          try{
            const [saved,parent]=await Promise.all([rpc(ws,'read',target),own?null:rpc(ws,'read')]);
            if(!active())return;
            const valid=()=>active()&&seq===sequence;
            const clientTheme={};
            const inherited={...base,...colors(),sender:senderName(),brand:state.organization.name,...parent?.config,...clientTheme,...saved.publication};
            for(const key of ['brand','message','reminder','accent'])if(!inherited[key])inherited[key]=base[key]||state.organization.name;
            if(!saved.publication?.brand&&target.startsWith('publication:'))inherited.brand=picker.selectedOptions[0].textContent;
            let logo=saved.config.logo||'',revision=saved.revision,timer,serial=0,last=null,busy=false;
            const input=(k,label,max=120,rows=0)=>`<label>${label}${rows?`<textarea name="${k}" maxlength="${max}" rows="${rows}" placeholder="${h(inherited[k]||'')}">${h(saved.config[k]||'')}</textarea>`:`<input name="${k}" maxlength="${max}" value="${h(saved.config[k]||'')}" placeholder="${h(inherited[k]||'')}">`}</label>`;
            const color=(k,label)=>`<label>${label}<input style="height:46px;padding:4px" type="color" name="${k}" value="${h(saved.config[k]||inherited[k])}" data-custom="${saved.config[k]?'yes':'no'}"></label>`;
            fields.innerHTML=`<div class="eb-columns">
              <form class="st-stack">
                <small>${own?'Leave fields blank to keep the original defaults.':'Blank fields inherit defaults. Issue settings take priority.'}</small>
                ${input('sender','Sender display name')}${input('brand','Email heading')}
                <label>Logo · PNG or JPEG<input type="file" accept="image/png,image/jpeg" data-file></label>
                <div class="st-buttons"><button type="button" data-use>Use workspace logo</button><button type="button" data-clear>${own?'Remove logo':'Inherit logo'}</button></div>
                <div class="mag-grid">${color('accent','Accent color')}${color('button','Button color')}</div>
                <button type="button" data-colors>Use inherited colors</button>${target.startsWith('client:')?'<button type="button" data-client-palette>Use client colors</button>':''}
                ${input('subject','Approval subject')}<small>Use {project} for the project number and name, {proof} for the proof title, or {brand} for the heading. A blank subject keeps automatic project subjects.</small>
                ${input('message','Approval message',1200,3)}${input('reminder','Reminder message',1200,3)}${input('signature','Email signature',500,3)}
                <div class="st-buttons"><button class="st-primary">Save email branding</button><button type="button" data-reset>${own?'Reset to defaults':'Clear overrides'}</button></div>
                <span role="status" data-saved></span>
              </form>
              <section class="st-stack eb-preview"><h3>Live preview</h3>
                <label>Email type<select data-kind><option value="request">Approval request</option><option value="reminder">Reminder</option></select></label>
                <small data-from></small><strong data-subject></strong>
                <iframe sandbox title="Sample proof email" style="width:100%;height:560px;border:1px solid #dce5e0;border-radius:10px"></iframe>
                <small data-address></small><button type="button" disabled data-test>Send test email</button>
                <small role="status" data-status></small></section></div><p role="alert"></p>`;
            const q=s=>fields.querySelector(s),form=q('form'),f=form.elements,test=q('[data-test]'),error=q('[role=alert]'),status=q('[data-status]');
            const file=q('[data-file]'),kind=q('[data-kind]');
            const currentLogo=state.brandAssets?.find(a=>a.organization_id===ws&&a.is_primary_logo&&canBeWorkspaceLogo(a));
            q('[data-use]').hidden=!currentLogo;
            function config(){
              const c={};
              for(const k of ['sender','brand','subject','message','reminder','signature'])if(f[k].value.trim())c[k]=f[k].value.trim();
              for(const k of ['accent','button'])if(f[k].dataset.custom==='yes')c[k]=f[k].value;
              if(logo)c.logo=logo;
              return c;
            }
            async function request(action,to=''){
              const cfg={...inherited,...config()},reminder=kind.value==='reminder';
              const {data:{session}}=await sb.auth.getSession();
              if(!valid()||!session)throw Error('Reopen the settings after signing in.');
              const title=subject(cfg.subject,'12345 · Postcards','Sample postcard',cfg.brand)||'12345 · Postcards · Proof for approval';
              const res=await fetch('/api/approval',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},
                body:JSON.stringify({action,workspace:ws,to,reminder,subject:((reminder?'Reminder · ':'')+title).slice(0,200),brand:cfg.brand,
                  sender:cfg.sender,logo:cfg.logo,accent:cfg.accent,button:cfg.button,signature:cfg.signature,message:reminder?cfg.reminder:cfg.message})});
              const out=await res.json();
              if(!res.ok)throw Error(out.error||'Email preview unavailable.');
              return out;
            }
            function preview(){
              clearTimeout(timer);const n=++serial;last=null;test.disabled=true;status.textContent='Updating preview…';
              timer=setTimeout(async()=>{
                if(!valid())return;
                try{
                  const out=await request('brand-preview');
                  if(!valid()||n!==serial)return;
                  last=out;q('[data-from]').textContent='From '+out.sender;q('[data-subject]').textContent=out.subject;
                  q('iframe').srcdoc=out.html;
                  q('[data-address]').textContent=out.enabled?'Test only to '+out.recipient+'. No live proof link or reminders.':'Test delivery needs a verified sign-in email and configured sender.';
                  test.disabled=busy||!out.enabled;status.textContent='';
                }catch(e){if(valid()&&n===serial){q('iframe').srcdoc='';status.textContent=e.message}}
              },300);
            }
            function changed(){dirty=true;q('[data-saved]').textContent='Unsaved changes';preview()}
            panel.addEventListener('ditto-theme',event=>{
              if(!valid()||ws!==event.detail.workspace)return;
              let update=false;
              for(const [k,v] of [['accent',event.detail.secondary],['button',event.detail.primary]]){
                if(clientTheme[k]||parent?.config?.[k]||saved.publication?.[k]||inherited[k]===v)continue;
                inherited[k]=v;
                if(f[k].dataset.custom==='no'){f[k].value=v;update=true}
              }
              if(update)preview();
            });
            form.oninput=e=>{
              if(e.target===file)return;
              if(e.target.type==='color')e.target.dataset.custom='yes';
              changed();
            };
            kind.onchange=preview;
            async function run(fn){
              if(busy||!valid())return;
              busy=true;error.textContent='';form.inert=true;picker.disabled=kind.disabled=test.disabled=true;
              try{await fn()}catch(e){error.textContent=e.message;error.scrollIntoView({block:'nearest'})}
              finally{busy=false;form.inert=false;picker.disabled=kind.disabled=false;test.disabled=!last?.enabled}
            }
            file.onchange=()=>run(async()=>{
              const img=file.files[0];if(!img)return;
              file.value='';
              if(!['image/png','image/jpeg'].includes(img.type)||img.size>10000000)throw Error('Choose a PNG or JPEG under 10 MB.');
              const bmp=await createImageBitmap(img);
              try{logo=await logoData(bmp);changed()}finally{bmp.close()}
            });
            q('[data-use]').onclick=()=>run(async()=>{
              const src=await brandPreviews.openSource(currentLogo,await brandPreviews.original(currentLogo));
              try{logo=await logoData(await src.page(1,540));changed()}finally{await src.close?.()}
            });
            q('[data-clear]').onclick=()=>{logo='';changed()};
            if(q('[data-client-palette]'))q('[data-client-palette]').onclick=()=>{
              const palette=clientColors(target.slice(7));
              if(!Object.keys(palette).length){status.textContent='No client colors available. Choose colors above.';return}
              for(const [k,v] of Object.entries(palette)){f[k].value=v;f[k].dataset.custom='yes'}
              changed();
            };
            q('[data-colors]').onclick=()=>{for(const k of ['accent','button']){f[k].value=inherited[k];f[k].dataset.custom='no'}changed()};
            q('[data-reset]').onclick=()=>{
              if(!confirm('Clear these customizations? Save to apply the reset.'))return;
              for(const k of ['sender','brand','subject','message','reminder','signature'])f[k].value='';
              logo='';q('[data-colors]').click();
            };
            form.onsubmit=e=>{e.preventDefault();run(async()=>{
              const result=await rpc(ws,'save',target,{settings:config(),prior:revision});
              revision=result.revision;dirty=false;q('[data-saved]').textContent='Email branding saved.';
            })};
            test.onclick=()=>run(async()=>{
              if(!last?.enabled||!confirm('Send this sample only to '+last.recipient+'?'))return;
              const out=await request('brand-test',last.recipient);
              status.textContent=out.accepted?'Test submitted for delivery to '+last.recipient+'.':'Check delivery before retrying.';
            });
            preview();
          }catch(e){fields.textContent=e.message;started=false}
          finally{picker.disabled=false}
        }
        picker.onchange=load;await load();
      }catch(e){root.textContent=e.message;started=false}
    };
  }
  return {mount,enabled,rpc,subject,colors,clientColors,senderName};
})();
