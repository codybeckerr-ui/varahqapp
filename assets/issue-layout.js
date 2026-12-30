const issueLayout=(()=>{
  const h=escapeHtml;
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
    if(i===1)return `<div class="il-print il-index"><b>THE DIRECTORY &nbsp; / &nbsp; SPRING</b><strong>Vendor index</strong>${samples.map(([name,trade],j)=>`<div><span>${trade}<br><b>${name}</b></span><em>${number(order.indexOf('demo:'+(j+2))+1)}</em></div>`).join('')}</div>`;
    if(!ad)return `<div class="il-print il-cover ${i?'il-back':''}"><b>PLANET MEDIA &nbsp; / &nbsp; SPRING 2026</b><strong>${i?'Until next<br>season.':'Multi-Family<br>Vendor Guide'}</strong><div class="il-sky">${[53,90,66,100,72].map((n,j)=>`<i style="height:${n}%;opacity:${1-j*.09}"></i>`).join('')}</div><b>${i?'PLANET MEDIA &nbsp; / &nbsp; DEMO EDITION':'TWIN CITIES &nbsp; / &nbsp; 10 LOCAL SERVICES'}</b></div>`;
    const [name,trade,line,copy,bg,ink,mark]=ad;
    return `<div class="il-print il-ad il-style${i%3}" style="background:${bg};color:${ink}"><b>${name} &nbsp; / &nbsp; ${trade}</b><strong>${line}</strong><div class="il-mark">${mark}</div><div>${copy}</div><b>${name.toLowerCase().replace(/[^a-z]/g,'')}.example</b></div>`;
  }
  async function mount({host,workspace,folder,board,modal,call,fail,btn,library}){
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
        return b&&{name:b.art?.name||'Awaiting artwork',client:by(board.clients,b.client)?.name,thumb:b.art?.thumb,ad:b.art&&!b.art.expired?b.ad:null,original_filename:b.art?.filename};
      }
      if(type==='ad'){const a=by(layout.shared,id);return a&&{...a,ad:a.id}}
      if(type==='file'){const a=by(state.brandAssets,id);return a&&{...a,client:state.organization.name}}
      return by(layout.assets,id);
    }
    function image(a){
      if(a?.demo!=null)return sample(a.demo,layout.sequence);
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
    const move=(from,to)=>{
      const seq=[...layout.sequence];
      if(from<0||to<0||to>=seq.length||from===to)return;
      seq.splice(to,0,...seq.splice(from,1));
      section.querySelector('[role=status]').textContent='Saving…';
      change('sort',{sequence:seq}).catch(e=>{section.querySelector('[role=status]').textContent=e.message});
    };
    function wire(row,i){
      row.draggable=true;row.dataset.ilPos=i;
      row.ondragstart=e=>{e.dataTransfer.setData('text/plain',String(i));e.dataTransfer.effectAllowed='move';section.dataset.source=i;row.classList.add('il-moving')};
      row.ondragover=e=>{if(section.dataset.source!=null){e.preventDefault();row.classList.add('il-target')}};
      row.ondragleave=e=>{if(!row.contains(e.relatedTarget))row.classList.remove('il-target')};
      row.ondragend=()=>{delete section.dataset.source;section.querySelectorAll('[data-il-pos]').forEach(n=>n.classList.remove('il-target','il-moving'))};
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
    const controls=i=>`<div class="il-controls"><span class="il-grip" title="Drag to move">⠿</span><button type="button" data-step="-1" aria-label="Move earlier" ${i?'':'disabled'}>←</button><button type="button" data-step="1" aria-label="Move later" ${i+1<layout.sequence.length?'':'disabled'}>→</button></div>`;
    function render(){
      const seq=layout.sequence;
      if(!folder){
        const rows=[...host.parentElement.querySelectorAll('[data-st=folder]')].filter(b=>b.dataset.id).map(b=>b.closest('.st-row'));
        section.innerHTML='<small>Drag issues to reorder them.</small> <small role="status"></small>';
        seq.forEach((key,i)=>{
          const row=rows.find(r=>r.querySelector('[data-st=folder]').dataset.id===key.slice(6));
          if(!row)return;
          const label=row.querySelector('small');
          if(label)label.textContent=layout.counts[key.slice(6)]+' pages';
          row.querySelector('.il-controls')?.remove();row.insertAdjacentHTML('beforeend',controls(i));section.append(row);wire(row,i);
        });
        return;
      }
      const summary=host.parentElement.querySelector('.st-bar .st-grow p');
      if(summary)summary.textContent=layout.demo?'Demo edition':seq.length+' pages';
      section.innerHTML=`<div class="st-bar"><div class="st-grow"><h3>Page order · ${seq.length}</h3><p>${layout.demo?'Demo issue · The index updates when you move pages.':'Drag pages or use the arrows to reorder.'}</p></div><small role="status" aria-live="polite"></small>${layout.demo?'<button type="button" data-reset>Reset demo order</button>':''}</div>
        <div class="il-grid">${seq.map((key,i)=>{
          const a=info(key);
          return `<article><button class="il-page" type="button" aria-label="Preview page ${i+1}">${image(a)}</button>
          <div class="il-label"><b>${number(i+1)}</b><div>${h(a?.name||'Unavailable')}<small>${h(a?.client||'')}</small></div></div>${controls(i)}</article>`;
        }).join('')}</div>${seq.length?'':'<p>Choose Add file to start with approved client artwork or a library file.</p>'}`;
      section.querySelectorAll('article').forEach((row,i)=>{
        wire(row,i);
        const face=row.querySelector('.il-page');face.onclick=()=>preview(i);paint(face,info(seq[i]));
      });
      const reset=section.querySelector('[data-reset]');
      if(reset)reset.onclick=()=>{if(confirm('Restore the original demo order?'))change('reset',{}).catch(fail)};
    }
    function preview(i){
      const key=layout.sequence[i],a=info(key);
      const form=modal('Page '+(i+1)+' · '+(a?.name||'Unavailable'),`<div class="il-page il-large">${image(a)}</div><div class="st-buttons">
        ${i?'<button type="button" data-prev>Previous</button>':''}${i+1<layout.sequence.length?'<button type="button" data-next>Next</button>':''}
        ${a?.file_path||a?.ad?'<button type="button" data-get>Download original</button>':''}
        ${/^(ad|asset):/.test(key)?'<button type="button" data-remove>Remove page</button>':''}</div>`);
      paint(form.querySelector('.il-page'),a);
      form.onclick=async e=>{
        const t=e.target.dataset;
        try{
          if('prev' in t)preview(i-1);
          if('next' in t)preview(i+1);
          if('remove' in t&&confirm('Remove this page? The original file will stay in the library.')){
            await change('remove',{key});form.closest('dialog').close();
          }
          if('get' in t){
            let blob;
            if(a.ad){const bytes=await call('download',{ad:a.ad});if(!bytes)throw Error('Ad unavailable');blob=new Blob([Uint8Array.from(atob(bytes),x=>x.charCodeAt(0))])}
            else blob=await brandPreviews.original(a);
            const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download=a.original_filename;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),60000);
          }
        }catch(e){fail(e)}
      };
    }
    async function browse(extra){
      const form=modal('Add file',`<h3>Approved client files</h3><div class="il-filters"><label>Client<select data-client><option value="">All clients</option></select></label><label>Search<input type="search" placeholder="File or client name"></label></div>
        <small data-count>Loading approved files…</small><div data-results class="il-results"></div>
        <div class="st-buttons">${btn('library','Link Brand Library file')}</div>${extra}`);
      form.closest('dialog').classList.add('il-picker');
      const results=form.querySelector('[data-results]'),count=form.querySelector('[data-count]'),input=form.querySelector('input'),filter=form.querySelector('select');
      let data;
      try{data=await api('catalog')}catch(e){count.textContent=e.message;return}
      if(!form.isConnected)return;
      const files=[...data.shared.map(a=>({...a,key:'ad:'+a.id})),...data.assets.map(a=>({...a,key:'asset:'+a.id}))];
      for(const client of [...new Set(files.map(a=>a.client))].sort())filter.add(new Option(client,client));
      function search(){
        const q=input.value.trim().toLowerCase();
        const list=files.filter(a=>(!filter.value||a.client===filter.value)&&[a.client,a.name,a.original_filename,a.category].join(' ').toLowerCase().includes(q));
        count.textContent=list.length+' approved files · '+(filter.value?1:filter.options.length-1)+' clients';
        let offset=0;
        form.observer?.disconnect();
        const observer=form.observer=new IntersectionObserver(entries=>{
          for(const entry of entries)if(entry.isIntersecting){
            const el=entry.target;
            observer.unobserve(el);
            paint(el,list[+el.dataset.thumb]);
          }
        },{root:results});
        results.replaceChildren();results.scrollTop=0;
        if(!list.length)results.textContent=files.length?'No matching files.':'No approved client files are accessible to your account.';
        function more(){
          results.querySelector('[data-more]')?.remove();
          for(const a of list.slice(offset,offset+30)){
            const row=document.createElement('div');row.className='st-row';
            const added=layout.sequence.includes(a.key);
            row.innerHTML=`<div class="st-grow"><strong>${h(a.name)}</strong><p>${h(a.client)} · ${h(a.original_filename)}</p></div><button type="button" ${added?'disabled':''}>${added?'In issue':'Add page'}</button>`;
            if(a.file_path&&/\.(png|jpe?g|webp|svg|pdf|ai|eps)$/i.test(a.original_filename)){
              const tile=document.createElement('div');tile.className='il-mini';
              tile.dataset.thumb=list.indexOf(a);row.prepend(tile);observer.observe(tile);
            }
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
      form.closest('dialog').addEventListener('close',()=>form.observer?.disconnect());
      filter.onchange=input.oninput=search;search();
    }
    render();
    return {browse};
  }
  return {mount};
})();
