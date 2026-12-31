// Standalone, in-memory sales demo. No authentication, API calls or persistent storage.
(() => {
  const $ = id => document.getElementById(id);
  const screen = $('screen');
  const members = ['Avery Park','Morgan Lee','Jordan Ellis','Taylor Quinn','Riley West','Casey Bell','Sam River','Skyler Hall','Alex Kim','Cameron Reed','Quinn Lake','Drew Patel','Jamie Woods','Rowan Shaw','Reese Cole'];
  const products = [
    ['Open house','Saturday · 1–3 PM','24 Linden Avenue',true],
    ['Just listed','New to the market','176 Willow Lane',false],
    ['Sold','Another happy homeowner','805 Market Street',false],
    ['Agent introduction','Meet your agent','Northline Realty',false]
  ];
  const saved=new Set();
  const assets=['Northline wordmark','Brand colors','Design guidelines'];
  const pages=['Dashboard','Templates','Brand library','Requests','Team','Downloads'];
  let admin=true, page, draft;
  const profile=i=>({name:members[i],email:members[i].split(' ')[0].toLowerCase()+'@example.com',phone:'612 555 '+(140+i).toString().padStart(4,'0')});
  const sample=(id,i)=>({id,...profile(i),headline:products[id][1],address:products[id][2],owner:i});
  const requests=[{file:sample(0,1),status:'Pending'}];
  const files=[sample(1,1),sample(2,0),sample(3,2)];
  const visible=list=>list.filter(f=>admin||(f.file||f).owner===1);
  const esc=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  const go=(to,label=to)=>`<button data-go="${to}">${label}</button>`;
  const group=(contents)=>`<section class="panel">${contents}</section>`;
  function draw(canvas,file){
    canvas.width=canvas.height=1080;
    const c=canvas.getContext('2d'), green='#0f382e',cream='#faf7ef',mint='#b4dfc9';
    const text=(value,font,x,y,color,max=928)=>{
      c.fillStyle=color;c.font=font;c.fillText(value,x,y,max);
    };
    c.fillStyle=green;c.fillRect(0,0,1080,1080);
    c.fillStyle=cream;c.fillRect(0,750,1080,330);
    c.strokeStyle='#3d7765';c.lineWidth=3;
    for(let n=0;n<24;n++){
      c.beginPath();c.moveTo(490+n*20,750);c.lineTo(490+n*20,340);c.lineTo(900+n*20,50);c.lineTo(1310+n*20,340);c.stroke();
    }
    text('Northline','bold 64px Georgia',72,107,cream);
    text('R  E  A  L  T  Y','bold 23px sans-serif',75,152,mint);
    text(products[file.id][0].toUpperCase(),'bold 36px sans-serif',72,385,mint);
    text(file.address,'bold 100px Georgia',68,525,cream);
    text(file.headline,'48px sans-serif',72,626,cream);
    text(file.name,'bold 66px Georgia',72,868,green);
    text(file.email,'36px sans-serif',74,964,green,520);
    text(file.phone,'36px sans-serif',662,964,green,340);
  }
  function download(file){
    const canvas=document.createElement('canvas');draw(canvas,file);
    const link=document.createElement('a');
    link.download='Northline-demo-'+products[file.id][0].replaceAll(' ','-')+'.png';
    link.href=canvas.toDataURL('image/png');link.click();
  }
  function row(id){
    return `<article class="desk-row"><i><canvas data-preview="${id}" aria-hidden="true"></canvas></i><div><strong>${products[id][0]}</strong><small>${products[id][3]?'Approval required':'Social post'} · PNG</small></div><button data-edit="${id}">Personalize →</button></article>`;
  }
  function home(){
    const recent=visible(files),pending=visible(requests).filter(r=>r.status==='Pending').length;
    const stats=[['Templates',products.length],['Brand library',assets.length],admin?['Team',members.length]:['Requests',pending],['Downloads',recent.length]];
    return `<div class="desk"><section class="desk-intro"><div><h2>Welcome back, ${admin?'Avery':'Morgan'}.</h2>
      <p>${admin?'Review your team’s work or switch to agent view to personalize a post.':'Pick a design and add your listing details.'}</p></div>
      <button class="btn" data-go="Templates">Browse templates</button></section>
      <section class="desk-stats">${stats.map(([key,count])=>go(key,`<strong>${count}</strong><span>${({'Brand library':'Brand resources',Requests:'Pending requests',Team:'Team members'})[key]||key}</span>`)).join('')}</section>
      <div class="desk-body"><section><div class="desk-heading"><h3>Approved templates</h3></div>${products.map((_,id)=>row(id)).join('')}</section>
      <aside><section><h3>Quick actions</h3><button class="desk-action" data-go="Requests">Requests <span class="pending">${pending} pending</span></button>
      <button class="desk-action" data-go="Brand library">Browse brand files →</button>
      <button class="desk-action" data-edit="1">Create a listing post →</button></section>
      <section><h3>Recent files</h3>${recent.slice(0,3).map(f=>`<div class="desk-file"><strong>${products[f.id][0]}</strong><small>${esc(f.name)} · PNG</small></div>`).join('')}
      <button class="desk-link" data-go="Downloads">View downloads →</button></section></aside></div></div>`;
  }
  function editor(){
    const fields={address:'Main heading',headline:'Supporting text',name:'Agent name',email:'Email',phone:'Phone'};
    return `<div class="editor">${group('<canvas id="art" aria-label="Personalized social post preview"></canvas>')}
      <form class="panel form" id="personalize"><h2>${products[draft.id][0]}</h2><small>1080 × 1080 px · Brand colors and logo locked</small>
      ${admin?`<label>Agent<select id="person">${members.map((name,i)=>`<option value="${i}" ${i===0&&draft.id===0?'disabled':''} ${i===draft.owner?'selected':''}>${name}</option>`).join('')}</select></label>`:''}
      ${Object.entries(fields).map(([key,label])=>`<label>${label}<input autocomplete="off" type="${key==='email'?'email':'text'}" name="${key}" required maxlength="42" value="${esc(draft[key])}"></label>`).join('')}
      <button class="btn">${products[draft.id][3]?'Submit for approval':'Download PNG'}</button>
      <button type="button" data-go="Templates">Back to templates</button></form></div>`;
  }
  function review(){
    return visible(requests).map(r=>{
      const i=requests.indexOf(r);
      const actions=r.status==='Approved'?`<button class="btn" data-approved="${i}">Download PNG</button>`:r.status==='Pending'&&admin&&r.file.owner!==0?
        `<button class="btn" data-approve="${i}">Approve</button><button data-reject="${i}">Decline</button>`:r.status==='Pending'?'<small>Switch to admin view to review this request.</small>':'';
      return group(`<div class="editor"><canvas data-proof="${i}" aria-label="Submitted design"></canvas><div><h2>${esc(r.file.address)}</h2>
        <p>${esc(r.file.name)} · ${products[r.file.id][0]}</p><p><strong>${r.status}</strong></p>
        <div class="buttons">${actions}</div></div></div>`);
    }).join('')||group('No requests yet.');
  }
  function view(){
    switch(page){
      case 'Dashboard':return home();
      case 'Personalize':return editor();
      case 'Templates':return '<div class="heading"><h2>Ready for you</h2><select id="filter" aria-label="Show designs"><option>All templates</option><option>Saved</option><option>Recently used</option></select></div><div class="tiles designs">'+products.map(([title,,,review],id)=>`<article class="tile"><canvas data-preview="${id}" aria-label="${title}"></canvas><h3>${title}</h3><small>${review?'Approval required':'Instant download'} · PNG</small><button class="btn" data-edit="${id}">Personalize</button><button data-favorite="${id}" aria-pressed="${saved.has(+admin+':'+id)}">${saved.has(+admin+':'+id)?'Saved':'Save'}</button></article>`).join('')+'</div>';
      case 'Requests':return review();
      case 'Team':return group('<h2>Northline Realty · 15 members</h2>'+members.map((name,i)=>`<div class="desk-file"><strong>${name} · ${i?'Agent':'Admin'}</strong><small>${profile(i).email}</small></div>`).join(''));
      case 'Brand library':return group('<div class="swatch"><div class="logo">Northline<small>REALTY</small></div></div><p>Approved wordmark · Dark background</p><button data-logo>Download SVG</button>')+group('<h2>Brand colors</h2><p>Evergreen #0F382E · Cream #FAF7EF · Mint #B4DFC9</p>')+group('<h2>Design guidelines</h2><p>Use the approved wordmark on evergreen. Keep agent contact information on cream. Open house announcements require review before download.</p>');
      case 'Downloads':return '<div class="tiles">'+visible(files).map(f=>`<article class="tile"><canvas data-file="${files.indexOf(f)}" aria-label="Saved post"></canvas><h3>${products[f.id][0]}</h3><small>${esc(f.name)} · ${esc(f.address)}</small><button data-download="${files.indexOf(f)}">Download PNG</button></article>`).join('')+'</div>';
    }
  }
  function show(next){
    page=next;
    $('heading').textContent=page;
    $('nav').innerHTML=pages.filter(k=>admin||k!=='Team').map(k=>go(k)).join('');
    $('nav').querySelector('[data-go="'+(page==='Personalize'?'Templates':page)+'"]').setAttribute('aria-current','page');
    screen.innerHTML=view();
    screen.querySelectorAll('canvas').forEach(c=>{
      const d=c.dataset;
      draw(c,c.id==='art'?draft:d.preview!==undefined?sample(+d.preview,admin?0:1):d.file!==undefined?files[d.file]:requests[d.proof].file);
    });
    $('heading').focus({preventScroll:true});window.scrollTo(0,0);
  }
  $('reset').onclick=()=>location.reload();
  $('role').onchange=e=>{admin=e.target.value==='admin';show(page==='Requests'?page:'Dashboard');};
  screen.oninput=e=>{
    if(e.target.id==='filter'){
      const key=e.target.value;
      const cards=[...screen.querySelectorAll('.designs article')];
      cards.forEach((a,i)=>a.hidden=key==='Saved'?!saved.has(+admin+':'+i):key==='Recently used'&&!visible(files).some(f=>f.id===i));
      screen.querySelector('[data-empty]')?.remove();
      if(cards.every(a=>a.hidden))screen.insertAdjacentHTML('beforeend','<p data-empty>No designs here yet. Choose All templates to get started.</p>');
      return;
    }
    if(!e.target.closest('#personalize'))return;
    if(e.target.id==='person'){
      draft.owner=Number(e.target.value);
      Object.assign(draft,profile(draft.owner));
      for(const key of ['name','phone','email'])$('personalize').elements[key].value=draft[key];
    }else draft[e.target.name]=e.target.value;
    draw($('art'),draft);
  };
  screen.onsubmit=e=>{
    e.preventDefault();
    if(products[draft.id][3]){
      requests.unshift({file:{...draft},status:'Pending'});show('Requests');
    }else{files.unshift({...draft});download(draft);show('Downloads');}
  };
  document.addEventListener('click',e=>{
    const d=e.target.closest('button')?.dataset;
    if(!d)return;
    if(d.favorite!==undefined){
      const key=+admin+':'+d.favorite;
      if(saved.has(key))saved.delete(key);else saved.add(key);
      e.target.textContent=saved.has(key)?'Saved':'Save';
      e.target.setAttribute('aria-pressed',String(saved.has(key)));
      $('filter').dispatchEvent(new Event('input',{bubbles:true}));
    }
    if(d.go)show(d.go);
    if(d.edit!==undefined){draft=sample(+d.edit,admin&&+d.edit!==0?0:1);show('Personalize');}
    if(d.download!==undefined)download(files[d.download]);
    if(d.approved!==undefined){const f=requests[d.approved].file;if(!files.includes(f))files.unshift(f);download(f);}
    if(d.approve!==undefined||d.reject!==undefined){
      const r=requests[d.approve??d.reject];
      if(r.status!=='Pending'||admin===(r.file.owner===0))return;
      r.status=d.approve!==undefined?'Approved':'Declined';show('Requests');
    }
    if(d.logo!==undefined){
      const a=document.createElement('a');a.download='Northline-demo.svg';
      a.href='data:image/svg+xml;charset=utf-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 440 170"><g fill="#faf7ef" text-anchor="middle"><text x="220" y="95" font-family="Georgia,serif" font-size="80" font-weight="bold">Northline</text><text x="220" y="141" font-size="23" letter-spacing="10" font-family="sans-serif">REALTY</text></g></svg>');a.click();
    }
  });
  const tour=new URLSearchParams(location.search).get('tour');
  if(['publisher','agency'].includes(tour)){
    const pub=tour==='publisher';
    document.querySelector('.heading label').hidden=true;
    document.querySelector('.rail .logo').textContent=pub?'Lakes Journal':'Field Studio';
    document.title=(pub?'Publisher':'Agency')+' · Ditto demo';
    const steps=pub?['Choose pages','Arrange','Confirm proofs','Final check']:['Client uploads','Prepare proof','Email preview','Client review'];
    const pages=['Cover','Open house ad','Local guide'];
    let approved=false,selected=true;
    function step(i){
      $('heading').textContent=steps[i];
      $('nav').innerHTML=steps.map((name,j)=>'<button data-stage="'+j+'" '+(i===j?'aria-current="page"':'')+'>'+name+'</button>').join('');
      const art='<canvas id="sample" aria-label="Sample client artwork" style="width:100%;max-width:320px"></canvas>';
      const next=(j,label)=>'<button class="btn" data-stage="'+j+'">'+label+'</button>';
      const approve='<button class="btn" data-decision>Approve sample</button>';
      const ad='Open house ad';
      const list=pages.filter(n=>selected||n!==ad);
      const body=pub?[
        '<p>June issue · Bring forward pages from May.</p><label><input type="checkbox" id="include" '+(selected?'checked':'')+'> Open house ad</label><p>Cover and local guide included.</p>'+next(1,'Arrange pages'),
        list.map((n,j)=>'<p>'+(j+1)+' · '+n+(j?' <button data-up="'+pages.indexOf(n)+'">Move earlier</button>':'')+'</p>').join('')+next(2,'Check proofs'),
        (selected?art+'<p>Open house ad · '+(approved?'Approved':'Awaiting review')+'</p>'+(!approved?approve:''):'<p>No ads selected.</p>')+next(3,'Final check'),
        '<p>'+list.length+' pages · '+(selected&&!approved?'1 unresolved proof':'No outstanding ad proofs')+'</p><p>Review trim and bleed before printing.</p>'+next(0,'Review selection')
      ]:[
        '<p>Northline Realty · Open house.png · Pending Review</p>'+art+'<p>Received through the client’s upload link.</p>'+next(1,'Prepare proof'),
        '<p>Northline Realty · Open house · Version 1</p>'+art+'<p>Recipient · Morgan Lee</p>'+next(2,'Preview email'),
        '<h2>Field Studio</h2><p>Hi Morgan, please check the address and date on your open house announcement.</p>'+next(3,'Review artwork'),
        art+'<p>'+(approved?'Approved · Version 1':'Check the details before releasing the artwork.')+'</p>'+(!approved?approve+' <button data-changes>Request changes</button>':'')
      ];
      screen.innerHTML=group('<small>Interactive example · No emails or files leave this page.</small><div>'+body[i]+'</div>');
      if($('sample'))draw($('sample'),sample(0,1));
      if($('include'))$('include').onchange=e=>selected=e.target.checked;
    }
    document.addEventListener('click',e=>{
      const d=e.target.closest('button')?.dataset;
      if(!d)return;
      if(d.stage!==undefined)step(+d.stage);
      if(d.up!==undefined){
        const i=+d.up,j=pages.slice(0,i).findLastIndex(n=>selected||n!=='Open house ad');
        if(j>=0)[pages[i],pages[j]]=[pages[j],pages[i]];
        step(1);
      }
      if(d.decision!==undefined){approved=true;step(pub?2:3)}
      if(d.changes!==undefined)screen.innerHTML=group('<h2>Changes requested</h2><p>Field Studio can now revise the artwork and send a new version.</p><button class="btn" data-stage="1">Return to the proof</button>');
    });
    step(0);
  }else{$('role').value='admin';show('Dashboard')}
})();
