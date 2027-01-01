const issueLayout=(()=>{
  const h=escapeHtml;
  let replaced=null;
  const samples=[
    ['Moss & Main','Landscaping','Greener grounds.','Seasonal planting and weekly grounds care.','#153e32','#cdf38a','M'],
    ['Northcoil','Heating & cooling','Comfort on every floor.','HVAC service for occupied buildings.','#173c83','#e1f2fc','N'],
    ['Rollerbird','Painting','A fresh start.','Unit turns, hallways and common spaces.','#fece74','#46252b','R'],
    ['Latchline','Access control','A better way in.','Keyless entry for residents and guests.','#301c41','#efc6ff','L'],
    ['Swell Pipe Co.','Plumbing','Keep it flowing.','Drain cleaning and water line repairs.','#c1ecf4','#11365f','S'],
    ['Glowstead','Lighting','Light the way.','LED upgrades for lobbies and parking lots.','#262729','#ffdc57','G'],
    ['Pile & Plank','Flooring','Built for foot traffic.','Flooring installation between leases.','#f3e3cf','#79371e','P'],
    ['Skyseam','Roofing','Ready for rain.','Inspections, flashing and roof repairs.','#992e23','#fff0da','S'],
    ['Neatnest','Cleaning','Keys in. Dust out.','Move-out cleaning for apartment homes.','#c8eadc','#134d4a','N'],
    ['Fleetwood Lift','Elevators','Going up?','Preventive maintenance for passenger lifts.','#1c2844','#f6aa79','F']
  ];
  const names=['Front cover','Vendor index',...samples.map(s=>s[0]),'Back cover'];
  const number=n=>String(n).padStart(2,'0');
  function sample(i,order){
    const ad=samples[i-2];
    if(i===1)return `<div class="il-print il-index"><b>THE DIRECTORY &nbsp; / &nbsp; SPRING</b><strong>Vendor index</strong>${samples.map(([name,trade],j)=>`<div><span>${trade}<br><b>${name}</b></span><em>${number(order.findIndex(p=>p.slots.includes('demo:'+(j+2)))+1)}</em></div>`).join('')}</div>`;
    if(!ad)return `<div class="il-print il-cover ${i?'il-back':''}"><b>PLANET MEDIA &nbsp; / &nbsp; SPRING 2026</b><strong>${i?'Until next<br>season.':'Multi-Family<br>Vendor Guide'}</strong><div class="il-sky">${[53,90,66,100,72].map((n,j)=>`<i style="height:${n}%;opacity:${1-j*.09}"></i>`).join('')}</div><b>${i?'PLANET MEDIA &nbsp; / &nbsp; DEMO EDITION':'TWIN CITIES &nbsp; / &nbsp; 10 LOCAL SERVICES'}</b></div>`;
    const [name,trade,line,copy,bg,ink,mark]=ad;
    return `<div class="il-print il-ad il-style${i%3}" style="background:${bg};color:${ink}"><b>${name} &nbsp; / &nbsp; ${trade}</b><strong>${line}</strong><div class="il-mark">${mark}</div><div>${copy}</div><b>${name.toLowerCase().replace(/[^a-z]/g,'')}.example</b></div>`;
  }
  async function mount({host,workspace,folder,board,modal,call,fail,btn}){
    const api=async(action,more={})=>{
      if(workspace!==state.organization.id)throw Error('Workspace changed.');
      const {data,error}=await sb.rpc('ditto_layout',{workspace,action,args:{folder:folder||null,...more}});
      if(error||workspace!==state.organization.id)throw Error(error?.message||'Workspace changed.');
      return data;
    };
    let layout=await api('read'),busy=false;
    if(!host.isConnected)return;
    const section=document.createElement('section');section.className='il-section';
    if(folder)host.prepend(section);else host.append(section);
    const by=(list,id)=>list.find(a=>a.id===id);
    function info(key){
      const [type,id]=key.split(':');
      if(type==='demo')return {name:names[+id],client:samples[id-2]?.[1]||'Editorial',demo:+id};
      if(type==='booking'){
        const b=by(board.bookings,id);
        if(b?.draft&&!b.art)return {name:b.draft.name,client:by(board.clients,b.client)?.name,thumb:b.draft.thumb,draft:b.draft};
        return b&&{category:b.art?.category,name:b.art?.name||'Awaiting artwork',client:by(board.clients,b.client)?.name,thumb:b.art?.thumb,ad:b.art&&!b.art.expired?b.ad:null,original_filename:b.art?.filename};
      }
      if(type==='ad'){const a=by(layout.shared,id);return a&&{...a,ad:a.id}}
      if(type==='file'){const a=by(state.brandAssets,id);return a&&{...a,client:state.organization.name}}
      return by(layout.assets,id);
    }
    const isFill=a=>a?.category==='Fill page'||/^fill page\b/i.test(a?.name||'');
    const fillBadge='<span class="il-fill-badge">Fill page</span>';
    const fillTitle=a=>isFill(a)?a.name.replace(/^fill page\s*[-·:–—]\s*/i,''):a?.name;
    function image(a){
      if(a?.demo!=null)return sample(a.demo,pages);
      if(a?.thumb)return `<img alt="" src="${h(a.thumb)}">`;
      return `<span>${a?.file_path?'Loading…':a?'Awaiting ad':'Unavailable'}</span>`;
    }
    async function paint(el,a){
      if(!a?.file_path||!el.isConnected)return;
      try{
        const tile=await brandPreviews.request(a);
        if(el.isConnected){const img=new Image();img.src=tile.src;img.alt='';el.replaceChildren(img)}
      }catch{el.textContent=a.original_filename.split('.').pop().toUpperCase()}
    }
    async function change(action,args){
      if(busy)return;
      busy=true;
      try{
        layout=await api(action,{...args,revision:layout.revision});
        if(!host.isConnected)return;
        render();section.querySelector('[role=status]').textContent='Saved';
      }finally{busy=false}
    }
    const modes={single:'Full page',rows:'Stacked halves',columns:'Vertical halves',quarters:'Four quarters'};
    const single=key=>({mode:'single',slots:[key]});
    const editorial=k=>['demo:0','demo:1','demo:12'].includes(k);
    let pages=[],drag=null;
    function readPages(){
      const lookup=new Map(),seen=new Set(),list=[];
      for(const p of layout.panels||[])for(const k of p.slots)if(k)lookup.set(k,p);
      for(const k of layout.sequence){
        const p=lookup.get(k)||single(k);
        if(!seen.has(p)){list.push(p);seen.add(p)}
      }
      return list;
    }
    function savePages(list){
      if(busy)return;
      const sequence=list.flatMap(p=>p.slots.filter(Boolean));
      const panels=list.filter(p=>p.mode!=='single'&&p.slots.some(Boolean));
      section.querySelector('[role=status]').textContent='Saving…';
      change('sort',folder?{sequence,panels}:{sequence}).catch(e=>{
        render();section.querySelector('[role=status]').textContent=e.message;
      });
    }
    function resize(i,mode){
      const list=structuredClone(pages),p=list[i];
      const length=mode==='single'?1:mode==='quarters'?4:2;
      const keys=p.slots.filter(Boolean);
      const slots=Array.from({length},(_,j)=>keys[j]||null);
      list.splice(i,1,{mode,slots},...keys.slice(length).map(single));
      savePages(list);
    }
    function place(from,pos,to,slot){
      const list=structuredClone(pages),a=list[from],b=list[to];
      if(!a||!b||!a.slots[pos]||editorial(a.slots[pos])||editorial(b.slots[slot]))return;
      if(from===to&&slot===pos)return;
      [a.slots[pos],b.slots[slot]]=[b.slots[slot],a.slots[pos]];
      savePages(list);
    }
    function extract(i,j){
      const list=structuredClone(pages),p=list[i],key=p.slots[j];
      p.slots[j]=null;list.splice(i+1,0,single(key));savePages(list);
    }
    function replaceFill(i,j){
      if(busy||!host.isConnected||workspace!==state.organization.id)return;
      const key=pages[i].slots[j],item=info(key);
      if(!isFill(item))return;
      const previous=key.startsWith('booking:')?by(board.bookings,key.slice(8))?.ad:null;
      return mediaLibrary.upload({publication:true,replace:{key,folder,previous:previous||null,revision:layout.revision,page:i+1,title:fillTitle(item)},after:()=>{
        if(!host.isConnected||workspace!==state.organization.id)return;
        replaced={workspace,folder,i};studio.openIssue(folder);
      }});
    }
    function choose(i,j){
      const key=pages[i].slots[j],choices=[];
      pages.forEach((p,n)=>p.slots.forEach((k,s)=>{
        if(k&&k!==key&&!editorial(k)&&(key||n!==i))choices.push({n,s,label:'Page '+(n+1)+' · '+(info(k)?.name||'Unavailable')});
      }));
      const form=modal(key?'Move or swap ad':'Fill empty slot',
        (key&&isFill(info(key))?'<button type="button" data-fill-swap class="st-primary">Replace fill page</button>':'')+
        (key?'<button type="button" data-extract>Move to a full page</button>':'')+
        (choices.length?`<label>${key?'Swap with':'Choose an ad in this issue'}<select name="source">${choices.map((c,n)=>`<option value="${n}">${h(c.label)}</option>`).join('')}</select></label>
        <button type="button" data-place class="st-primary">${key?'Swap ads':'Place ad'}</button>`:'<p>Use Add file to bring another ad into this issue.</p>'));
      form.querySelector('[data-fill-swap]')?.addEventListener('click',()=>replaceFill(i,j).catch(fail));
      form.querySelector('[data-extract]')?.addEventListener('click',()=>{form.closest('dialog').close();extract(i,j)});
      form.querySelector('[data-place]')?.addEventListener('click',()=>{
        const c=choices[+form.elements.source.value];form.closest('dialog').close();place(c.n,c.s,i,j);
      });
    }
    function panelMarkup(p,i,large=false){
      return `<div class="il-page il-panels il-${p.mode}${large?' il-large':''}">${p.slots.map((k,j)=>{
        const a=k&&info(k);
        const label=k?(a?.name||'Unavailable'):'Add ad';
        return `<button type="button" class="il-slot" data-slot="${j}" aria-label="Page ${i+1}, slot ${j+1}, ${h(label)}" title="${h(label)}" draggable="${!!k&&!large}">${k?image(a):'<span>＋ Add ad</span>'}</button>`;
      }).join('')}</div>`;
    }
    function wireSlots(root,i,large=false){
      const p=pages[i];
      root.querySelectorAll('[data-slot]').forEach((el,j)=>{
        const key=p.slots[j];
        if(key)paint(el,info(key));
        el.onclick=()=>choose(i,j);
        if(large)return;
        el.ondragstart=e=>{
          if(!key){e.preventDefault();return}
          e.stopPropagation();drag={i,j};e.dataTransfer.setData('text/plain',key);e.dataTransfer.effectAllowed='move';el.classList.add('il-moving');
        };
        el.ondragend=()=>{drag=null;el.classList.remove('il-moving');clearTargets()};
        el.ondragover=e=>{
          if(!drag)return;
          e.preventDefault();e.stopPropagation();el.classList.add('il-target');
        };
        el.ondragleave=()=>el.classList.remove('il-target');
        el.ondrop=e=>{
          if(!drag)return;
          e.preventDefault();e.stopPropagation();
          const src=drag;drag=null;clearTargets();place(src.i,src.j,i,j);
        };
      });
    }
    function clearTargets(){
      delete section.dataset.source;
      section.querySelectorAll('.il-target,.il-moving').forEach(el=>el.classList.remove('il-target','il-moving'));
    }
    const move=(from,to)=>{
      if(from<0||to<0||to>=pages.length||from===to)return;
      const list=[...pages];list.splice(to,0,...list.splice(from,1));savePages(list);
    };
    function wire(row,i){
      row.draggable=true;row.dataset.ilPos=i;
      row.ondragstart=e=>{
        drag=folder&&pages[i].mode==='single'&&!editorial(pages[i].slots[0])?{i,j:0}:null;
        e.dataTransfer.setData('text/plain',String(i));e.dataTransfer.effectAllowed='move';section.dataset.source=i;row.classList.add('il-moving')};
      row.ondragover=e=>{if(section.dataset.source!=null){e.preventDefault();row.classList.add('il-target')}};
      row.ondragleave=e=>{if(!row.contains(e.relatedTarget))row.classList.remove('il-target')};
      row.ondragend=()=>{drag=null;clearTargets()};
      row.ondrop=e=>{e.preventDefault();const from=Number(section.dataset.source);row.ondragend();if(Number.isInteger(from))move(from,i)};
      const handle=row.querySelector('.il-grip');
      handle.onpointerdown=e=>{
        if(e.pointerType==='mouse')return;
        handle.setPointerCapture(e.pointerId);let to=i;
        handle.onpointermove=ev=>{
          const hit=document.elementFromPoint(ev.clientX,ev.clientY)?.closest('[data-il-pos]');
          if(hit&&section.contains(hit)){section.querySelector('.il-target')?.classList.remove('il-target');hit.classList.add('il-target');to=+hit.dataset.ilPos}
          if(ev.clientY<65||ev.clientY>innerHeight-65)window.scrollBy(0,ev.clientY<65?-22:22);
        };
        handle.onpointerup=()=>{handle.onpointermove=null;row.ondragend();move(i,to)};
        handle.onpointercancel=()=>{handle.onpointermove=null;row.ondragend()};
      };
      row.querySelectorAll('[data-step]').forEach(b=>b.onclick=()=>move(i,i+Number(b.dataset.step)));
    }
    const controls=i=>`<div class="il-controls"><span class="il-grip" title="Drag to move">⠿</span><button type="button" data-step="-1" aria-label="Move earlier" ${i?'':'disabled'}>←</button><button type="button" data-step="1" aria-label="Move later" ${i+1<pages.length?'':'disabled'}>→</button></div>`;
    function render(){
      const seq=layout.sequence;pages=readPages();
      if(!folder){
        const rows=[...host.parentElement.querySelectorAll('[data-st=folder]')].filter(b=>b.dataset.id).map(b=>b.closest('.st-row'));
        section.innerHTML='<small>Drag issues to reorder them.</small> <small role="status"></small>';
        seq.forEach((key,i)=>{
          const row=rows.find(r=>r.querySelector('[data-st=folder]').dataset.id===key.slice(6));
          if(!row)return;
          const label=row.querySelector('small');
          if(label)label.textContent=(label.dataset.issueLabel?label.dataset.issueLabel+' · ':'')+layout.counts[key.slice(6)]+' pages';
          row.querySelector('.il-controls')?.remove();row.insertAdjacentHTML('beforeend',controls(i));section.append(row);wire(row,i);
        });
        return;
      }
      const summary=host.parentElement.querySelector('.st-bar .st-grow p');
      if(summary)summary.textContent=layout.demo?'Demo edition':pages.length+' pages';
      const slots=pages.flatMap(p=>p.slots),empty=slots.filter(k=>!k).length;
      const stat=host.querySelector('[data-layout-count]');
      if(stat)stat.textContent=pages.length?(slots.length-empty)+' of '+slots.length+' layout slots filled':'No pages yet';
      const pageTotal=host.querySelector('[data-page-count]');
      if(pageTotal)pageTotal.textContent=pages.length+(pages.length===1?' page':' pages');
      const gapTotal=host.querySelector('[data-gaps]');
      if(gapTotal)gapTotal.textContent=empty+(empty===1?' empty slot':' empty slots');
      const fillCount=pages.filter(p=>p.slots.some(k=>k&&isFill(info(k)))).length;
      section.innerHTML=`<div class="st-bar"><div class="st-grow"><h3>Page order · ${pages.length}</h3>${fillCount?`<p class="il-fill-note">${fillCount} ${fillCount===1?'fill page':'fill pages'} · Check dates and seasonal content before publishing.</p>`:''}<p>Choose a layout under an ad, then drag another ad into a slot or tap + Add ad. Drag the handle to move a whole page.</p></div><small role="status" aria-live="polite"></small>${layout.demo?'<button type="button" data-reset>Reset demo order</button>':''}</div>
        <div class="il-grid">${pages.map((p,i)=>{
          const key=p.slots[0],a=key&&info(key),split=p.mode!=='single';
          const title=split?p.slots.filter(Boolean).length+' of '+p.slots.length+' ads':fillTitle(a)||'Unavailable';
          const fill=p.slots.some(k=>k&&isFill(info(k)));
          return `<article class="${fill?'il-fill-card':''}">${split?panelMarkup(p,i):`<button class="il-page" type="button" aria-label="Preview page ${i+1}">${image(a)}</button>`}
          <div class="il-label"><b>${number(i+1)}</b><div>${fill?fillBadge:''}${h(title)}<small>${split?p.slots.filter(Boolean).map(k=>h(info(k)?.name||'Unavailable')).join(' · '):h(a?.client||'')}</small></div></div>
          ${editorial(key)?'':`<select class="il-mode" aria-label="Layout for page ${i+1}">${Object.entries(modes).map(([id,label])=>`<option value="${id}" ${id===p.mode?'selected':''}>${label}</option>`).join('')}</select>`}
          ${split?`<button type="button" class="il-open" aria-label="Preview page ${i+1}">Preview page</button>`:''}${controls(i)}</article>`;
        }).join('')}</div>${pages.length?'':'<p>Choose Add file to place an approved client ad or a publication file.</p>'}`;
      if(pages.length&&typeof flipbook!=='undefined'){
        const create=document.createElement('button');
        create.type='button';create.className='st-primary';create.textContent='Create flipbook';
        section.querySelector('.st-bar').append(create);
        create.onclick=()=>{
          if(busy)return;
          const revision=layout.revision;
          flipbook.open({pages,info,sample,workspace,folder,board,call,modal,
            issueName:host.parentElement.querySelector('.st-bar h2')?.textContent||board.bookings[0]?.issue,
            verify:async()=>{
              const latest=await api('read');
              if(!host.isConnected||latest.revision!==revision||JSON.stringify(latest.sequence)!==JSON.stringify(layout.sequence))
                throw Error('The layout changed. Reopen the issue to use the latest page order.');
            }});
        };
      }
      section.querySelectorAll('article').forEach((row,i)=>{
        wire(row,i);
        const mode=row.querySelector('.il-mode');
        if(mode)mode.onchange=()=>resize(i,mode.value);
        if(pages[i].mode==='single'){
          const face=row.querySelector('.il-page');face.onclick=()=>preview(i);paint(face,info(pages[i].slots[0]));
        }else{
          row.querySelector('.il-open').onclick=()=>preview(i);wireSlots(row,i);
        }
      });
      const reset=section.querySelector('[data-reset]');
      if(reset)reset.onclick=()=>{if(confirm('Restore the original demo order?'))change('reset',{}).catch(fail)};
    }
    function preview(i){
      const p=pages[i],split=p.mode!=='single',key=p.slots[0],a=key&&info(key);
      const form=modal('Page '+(i+1)+' · '+(split?modes[p.mode]:fillTitle(a)||'Unavailable'),
        (!split&&isFill(a)?fillBadge:'')+
        (split?panelMarkup(p,i,true):`<div class="il-page il-large">${image(a)}</div>`)+
        (split?'<p>Layout preview only. Originals retain their dimensions. Check trim and bleed before printing.</p>':'')+
        p.slots.map((k,j)=>{
          if(!k)return '';
          const ad=info(k);
          return `<div class="st-buttons">${split&&isFill(ad)?fillBadge:''}${split?`<strong>${j+1} · ${h(ad?.name||'Unavailable')}</strong>`:''}
            ${ad?.draft?`<p>Draft · ${h(ad.client)} · Proof p. ${h(ad.draft.source)}<br>${h(ad.draft.contact)}</p>`:''}
            ${isFill(ad)?`<button type="button" class="st-primary" data-replace-fill="${j}">Replace fill page</button>`:''}
            ${ad?.file_path||ad?.ad?`<button type="button" data-get="${j}">Download original</button>`:''}
            ${/^(ad|asset):/.test(k)?`<button type="button" data-remove="${j}">${split?'Remove ad':'Remove page'}</button>`:''}</div>`;
        }).join('')+`<div class="st-buttons">${i?'<button type="button" data-prev>Previous</button>':''}${i+1<pages.length?'<button type="button" data-next>Next</button>':''}</div>`);
      if(split)wireSlots(form,i,true);else paint(form.querySelector('.il-page'),a);
      form.onclick=async e=>{
        const t=e.target.dataset;
        try{
          if('replaceFill' in t)await replaceFill(i,+t.replaceFill);
          if('prev' in t)preview(i-1);
          if('next' in t)preview(i+1);
          if('remove' in t&&confirm('Remove this item from the issue? The original will stay in the library.')){
            const key=p.slots[+t.remove];
            await change('remove',{key});form.closest('dialog').close();
          }
          if('get' in t){
            const a=info(p.slots[+t.get]);
            let blob;
            if(a.ad){const bytes=await call('download',{ad:a.ad});if(!bytes)throw Error('Ad unavailable');blob=new Blob([Uint8Array.from(atob(bytes),x=>x.charCodeAt(0))])}
            else blob=await brandPreviews.original(a);
            const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download=a.original_filename;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),60000);
          }
        }catch(e){fail(e)}
      };
    }
    async function browse(extra){
      const form=modal('Add file',`<div class="library-choice">
        <button type="button" class="st-primary" data-tab="ads"><strong>Client ads</strong><span>Approved artwork from advertisers</span></button>
        <button type="button" data-tab="pub"><strong>Publication pages</strong><span>Covers, indexes, puzzles &amp; fill pages</span></button>
        </div><div class="st-bar"><p class="st-grow" data-source></p><button type="button" data-upload-file disabled>Upload</button></div>
        <div class="il-filters"><label><span data-filter-name>Client</span><select data-client></select></label>
        <label>Search<input type="search" placeholder="Name, campaign or file"></label></div>
        <small data-count>Loading approved artwork…</small><div data-results class="il-results"></div>${extra}`);
      form.closest('dialog').classList.add('il-picker');
      const results=form.querySelector('[data-results]'),count=form.querySelector('[data-count]'),input=form.querySelector('input'),filter=form.querySelector('select');
      let data,publication=false;
      form.querySelector('[data-upload-file]').onclick=async()=>{
        try{
          await mediaLibrary.upload({publication,after:async result=>{
            if(!result.proof){
              try{await change('add',{key:'ad:'+result.id})}
              catch(e){fail(Error('Saved to the library. Reopen Add file to place it. '+e.message))}
            }
          }});
        }catch(e){count.textContent=e.message}
      };
      try{data=await api('catalog')}catch(e){count.textContent=e.message;return}
      if(!form.isConnected)return;
      const files=data.shared.map(a=>({...a,key:'ad:'+a.id}));
      function tab(pub){
        publication=pub;
        for(const b of form.querySelectorAll('[data-tab]')){
          const active=(b.dataset.tab==='pub')===pub;b.classList.toggle('st-primary',active);b.setAttribute('aria-pressed',active);
        }
        form.querySelector('[data-filter-name]').textContent=pub?'File type':'Client';
        form.querySelector('[data-source]').textContent=pub?'Publication pages · Covers, contents, editorial, fill pages and house ads.':'Client ads · Choose approved advertiser artwork from the Ad Library.';
        form.querySelector('[data-upload-file]').disabled=false;
        form.querySelector('[data-upload-file]').textContent=pub?'Upload magazine page':'Upload client ad';
        filter.replaceChildren(new Option(pub?'All file types':'All clients',''));
        const groups=files.filter(a=>(a.owner===workspace)===pub).map(a=>pub?a.category:a.client);
        for(const name of [...new Set(groups)].sort())filter.add(new Option(name,name));
        input.value='';search();
      }
      function search(){
        const q=input.value.trim().toLowerCase();
        const list=files.filter(a=>(a.owner===workspace)===publication&&(!filter.value||(publication?a.category:a.client)===filter.value)&&[a.client,a.name,a.original_filename,a.category,a.season].join(' ').toLowerCase().includes(q));
        count.textContent=list.length+(publication?' publication files':' approved ads');
        results.replaceChildren();results.scrollTop=0;
        if(!list.length)results.textContent=q||filter.value?'No matching files.':publication?'Upload a cover, index, editorial page or house ad.':'No approved ads yet. Upload a client ad to start a proof.';
        let offset=0;
        function more(){
          results.querySelector('[data-more]')?.remove();
          for(const a of list.slice(offset,offset+30)){
            const row=document.createElement('div');row.className='st-row';
            const added=layout.sequence.includes(a.key);
            row.innerHTML=`<div class="il-mini"><img src="${h(a.thumb)}" alt=""></div>
              <div class="st-grow"><strong>${h(a.name)}</strong><p>${h(publication?a.category:a.client)} · ${h(a.original_filename)} · v${a.version}</p>
              <p>${h(a.info.w)} × ${h(a.info.h)} ${a.info.pdf?'in':'px'}${a.season?' · '+h(a.season):''}</p></div>
              <button type="button" ${added?'disabled':''}>${added?'In issue':'Add page'}</button>`;
            row.querySelector('button').onclick=async e=>{
              if(busy)return;
              const button=e.currentTarget;button.disabled=true;
              try{await change('add',{key:a.key});form.closest('dialog').close()}
              catch(err){button.disabled=false;fail(err)}
            };
            results.append(row);
          }
          offset+=30;
          if(offset<list.length){results.insertAdjacentHTML('beforeend','<button type="button" data-more>Show more</button>');results.lastChild.onclick=more}
        }
        more();
      }
      form.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>tab(b.dataset.tab==='pub'));
      filter.onchange=input.oninput=search;tab(false);
    }
    render();
    if(replaced&&replaced.workspace===workspace&&replaced.folder===folder){
      const {i}=replaced;replaced=null;
      section.querySelector('[role=status]').textContent='Fill page '+(i+1)+' replaced';
      requestAnimationFrame(()=>section.querySelector('[data-il-pos="'+i+'"]')?.scrollIntoView({block:'center'}));
    }
    return {browse,pageCount:()=>readPages().length,sequence:()=>layout.sequence.slice(),vacancies:()=>readPages().reduce((n,p)=>n+p.slots.filter(k=>!k).length,0)};
  }
  return {mount};
})();
