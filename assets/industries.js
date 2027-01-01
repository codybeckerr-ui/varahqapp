// Standard classifications. Existing custom values remain valid for their owner only.
const industries=(()=>{
  const list=['Agriculture','Automotive','Construction & Trades','Education','Events & Entertainment','Financial Services','Fitness & Recreation','Food & Beverage','Government','Healthcare','Hospitality & Tourism','Insurance','Legal Services','Manufacturing','Marketing & Advertising','Nonprofit','Professional Services','Real Estate','Retail & E-Commerce','Sports & Athletics','Technology','Transportation & Logistics','Other'];
  const rules=[
    ['Agriculture',/agriculture|farms?|agronomy/],
    ['Automotive',/automotive|auto repair|auto sales|motorsports|collision repair/],
    ['Construction & Trades',/painting|painters?/,'Painting Contractor'],
    ['Construction & Trades',/building maintenance|property maintenance/,'Property Maintenance'],
    ['Construction & Trades',/construction|contractors?|builders|plumbing|electricians?|roofing|landscaping|hvac|carpentry/],
    ['Education',/school|schools|university|college|school district/],
    ['Events & Entertainment',/festivals?|concerts?|entertainment|event planning/],
    ['Financial Services',/bank|banking|credit union|financial|wealth management/],
    ['Fitness & Recreation',/fitness|gym|yoga|recreation|dog park/],
    ['Food & Beverage',/brew park|brewery|brewing|brewpub|restaurants?|cafe|coffee|pizza|bakery|catering|distillery/],
    ['Government',/city of|township|county government|municipal/],
    ['Healthcare',/healthcare|medical|hospital|dental|dentistry|orthodontics|clinic|pharmacy/],
    ['Hospitality & Tourism',/hotels?|resort|inn|tourism|lodging/],
    ['Insurance',/insurance/],
    ['Legal Services',/attorneys?|law firm|law offices|legal services/],
    ['Manufacturing',/manufacturing|fabrication|machine shop/],
    ['Marketing & Advertising',/marketing|advertising|creative agency/],
    ['Nonprofit',/nonprofit|charity|foundation/],
    ['Professional Services',/consulting|accounting|architects|engineering/],
    ['Real Estate',/realty|real estate|realtors?|property management|brokerage/],
    ['Retail & E-Commerce',/retail|e commerce|boutique|supermarket/],
    ['Sports & Athletics',/hockey|baseball|athletics|soccer|basketball|football/],
    ['Technology',/software|technologies|technology|cybersecurity/],
    ['Transportation & Logistics',/transportation|trucking|logistics|freight|courier/]
  ];
  function detect(name='',website='',files=[]){
    const scores=new Map();
    function scan(value,points){
      const text=String(value||'').replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase().replace(/[^a-z0-9]+/g,' ');
      const found=new Set();
      for(const [industry,pattern,specialty] of rules){
        if(found.has(industry)||!new RegExp('(?:^| )(?:'+pattern.source+')(?: |$)').test(text))continue;
        found.add(industry);
        const item=scores.get(industry)||{industry,score:0,specialty:''};
        item.score+=points;
        if(specialty)item.specialty=specialty;
        scores.set(industry,item);
      }
    }
    scan(name,10);
    try{scan(new URL(website).hostname.replace(/(realty|painting|insurance|construction|bank|marketing|brewing|dental)\./i,' $1.'),4);}catch{}
    const filenames=new Set(files.map(f=>f.name||f.original_filename).filter(Boolean));
    scan([...filenames].join(' / '),2);
    const [top,next]=[...scores.values()].sort((a,b)=>b.score-a.score);
    if(!top||top.score===next?.score)return {};
    return {...top,auto:top.score>=10&&(!next||next.score<10)};
  }
  function fields(org={},hint={}){
    const value=org.industry||'';
    const options=value&&!list.includes(value)?[value,...list]:list;
    return '<div class="industry-fields"><label>Industry<select name="industry" data-industry>'+['',...options].map(v=>'<option value="'+html(v)+'" '+(value===v?'selected':'')+'>'+html(v||'Unassigned')+'</option>').join('')+'</select></label>'+
      '<details><summary>Search industries</summary><input type="search" aria-label="Search industries" placeholder="Find an industry" data-find-industry><div class="industry-results"></div></details>'+
      '<label>Specialty (optional)<input name="specialty" maxlength="80" value="'+html(org.specialty||'')+'" placeholder="e.g. Painting Contractor"></label>'+
      '<small role="status" data-industry-hint>'+message(hint)+'</small></div>';
  }
  function message(hint){
    if(!hint.industry)return '';
    return hint.auto?'Auto-selected from company details.':'Suggested for review · '+html(hint.industry);
  }
  function filter(){
    const extras=agencyWorkspace.clients.map(r=>agencyClientOrganization(r)?.industry).filter(Boolean);
    const choices=[...new Set([...list,...extras])].sort();
    return '<select aria-label="Filter by industry" data-industry-filter>'+['','Unassigned',...choices].map(v=>'<option '+(v===agencyWorkspace.industry?'selected ':'')+'value="'+html(v)+'">'+html(v||'All industries')+'</option>').join('')+'</select>';
  }
  function clientMatch(name,term){
    const value=String(name||'').toLowerCase();
    if(value.includes(term))return true;
    // Permit one extra typed letter in a name, without fuzzy matching job numbers or email addresses.
    if(!/^[a-z]{5,36}$/.test(term))return false;
    return value.split(/[^a-z]+/).some(word=>word.length===term.length-1&&
      [...term].some((_,i)=>term.slice(0,i)+term.slice(i+1)===word));
  }
  function matches(r){
    const client=agencyClientOrganization(r)||{},value=client.industry||'Unassigned';
    const group=({'Marketing':'Marketing & Advertising','Property Management':'Real Estate'})[value]||value;
    return (!agencyWorkspace.industry||[group,value].includes(agencyWorkspace.industry))&&
      (clientMatch(client.name,agencyWorkspace.query.trim().toLowerCase())||[client.name,value,group,client.specialty].join(' ').toLowerCase().includes(agencyWorkspace.query.trim().toLowerCase()));
  }
  document.addEventListener('input',e=>{
    const el=e.target;
    if(el.matches('[data-find-industry]')){
      const options=list.filter(v=>v.toLowerCase().includes(el.value.trim().toLowerCase()));
      el.nextElementSibling.innerHTML=options.map(v=>'<button type="button" data-pick-industry>'+html(v)+'</button>').join('')||'No matching industries';
      return;
    }
    if(el.name==='specialty')el.dataset.manual='true';
    if(!['clientName','clientWebsite'].includes(el.id))return;
    const f=el.form.elements;
    if(f.industry.dataset.manual)return;
    const hint=detect(f.name.value,f.website.value);
    f.industry.value=hint.auto?hint.industry:'';
    if(!f.specialty.dataset.manual)f.specialty.value=hint.auto?hint.specialty:'';
    el.form.querySelector('[data-industry-hint]').innerHTML=message(hint);
  });
  document.addEventListener('click',e=>{
    const pick=e.target.closest('[data-pick-industry]');
    if(!pick)return;
    const select=pick.closest('.industry-fields').querySelector('select');
    pick.closest('details').open=false;
    select.value=pick.textContent;
    select.dispatchEvent(new Event('change',{bubbles:true}));
    select.focus();
  });
  document.addEventListener('keydown',e=>{
    if(e.target.matches('[data-find-industry]')&&e.key==='Enter'){
      e.preventDefault();e.target.nextElementSibling.querySelector('button')?.click();
    }
  });
  document.addEventListener('change',e=>{
    const el=e.target;
    if(el.matches('[data-industry-filter]')){
      agencyWorkspace.industry=el.value;show(state.currentView);
      document.querySelector('[data-industry-filter]')?.focus();
    }
    if(el.matches('[data-industry]')){
      el.dataset.manual='true';
      const box=el.closest('.industry-fields');
      box.querySelector('[data-industry-hint]').textContent='';
      const specialty=box.querySelector('[name=specialty]');
      if(!specialty.dataset.manual&&el.closest('#agencyClientForm'))specialty.value='';
    }
  });
  return {detect,fields,filter,matches,clientMatch};
})();
