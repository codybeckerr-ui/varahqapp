// Public pages only. No forms, free text, filenames or account identifiers in events.
(() => {
  const id = 'G-9HBFP1HF6K';
  const page = location.pathname;
  const blocked = () => location.hash === '#signin' || /(?:access_token|refresh_token|id_token|code|token)=/i.test(location.search + location.hash);
  if (location.hostname !== 'dittosuite.com' || blocked() || navigator.globalPrivacyControl || navigator.doNotTrack === '1') return;
  const clean = info => blocked() ? null : {...info, url: location.origin + page};
  function load(src) {
    const script = document.createElement('script');
    script.async = true;
    script.referrerPolicy = 'no-referrer';
    script.src = src;
    document.head.append(script);
  }
  for (const [key,path] of [['va','insights'],['si','speed-insights']]) {
    window[key] ||= function(){(window[key+'q'] ||= []).push(arguments)};
    window[key]('beforeSend', clean);
    load('/_vercel/' + path + '/script.js');
  }

  const setting = 'ditto.analytics.v1';
  let active = false, loaded = false, choice;
  try { choice = localStorage.getItem(setting) } catch {}
  function tag(){ (window.dataLayer ||= []).push(arguments) }
  const consent = value => ({analytics_storage:value,ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'});
  function track(name, params={}) {
    if (active && !blocked()) tag('event', name, {send_to:id, ...params});
  }
  function start() {
    if (active || blocked()) return;
    active = true;
    window['ga-disable-'+id] = false;
    if (loaded) { tag('consent','update',consent('granted')); return }
    loaded = true;
    tag('consent','default',consent('granted'));
    tag('js',new Date());
    const config = {allow_google_signals:false, allow_ad_personalization_signals:false, send_page_view:false,
      page_location:location.origin + page, page_referrer: document.referrer ? new URL(document.referrer).origin : ''};
    for (const key of ['source','medium','campaign']) {
      const val = new URLSearchParams(location.search).get('utm_'+key);
      if (val && /^[a-z0-9_-]{1,60}$/i.test(val)) config['campaign_'+(key==='campaign'?'name':key)] = val;
    }
    tag('config',id,config);
    tag('event','page_view',{send_to:id});
    if (page === '/pricing.html') track('view_pricing');
    if (page === '/signup.html') track('view_signup');
    load('https://www.googletagmanager.com/gtag/js?id='+id);
  }
  const bar = document.createElement('aside');
  bar.setAttribute('aria-label','Analytics preferences');
  bar.className='ditto-preference';
  bar.innerHTML='<span>Allow Google Analytics cookies to help us understand how visitors use Ditto?</span><button type="button">Allow</button><button type="button">Decline</button>';
  const edit = document.createElement('button');
  edit.type='button';
  edit.className='ditto-edit';
  edit.textContent='Analytics preferences';
  const main = document.querySelector('main');
  main.before(bar);
  (document.querySelector('footer') || main).append(edit);
  bar.hidden = choice === 'yes' || choice === 'no';
  edit.onclick=()=>{bar.hidden=false;bar.querySelector('button').focus()};
  function choose(yes) {
    try {localStorage.setItem(setting,yes?'yes':'no')} catch {}
    bar.hidden=true;
    if (yes) start();
    else {
      active=false;
      if (loaded) tag('consent','update',consent('denied'));
      window['ga-disable-'+id]=true;
      for(const name of ['_ga','_ga_'+id.slice(2)]) {
        for(const domain of ['', '; Domain=dittosuite.com']) document.cookie=name+'=; Max-Age=0; Path=/'+domain;
      }
    }
  }
  bar.children[1].onclick=()=>choose(true);
  bar.children[2].onclick=()=>choose(false);
  if(choice==='yes') start();
  document.addEventListener('click',e=>{
    const a=e.target.closest('a[href]');
    if (!a || a.origin!==location.origin) return;
    if(a.pathname==='/demo.html') {
      const tour=new URL(a.href).searchParams.get('tour');
      track('demo_click',{tour:['agency','publisher'].includes(tour)?tour:'real_estate'});
    }
    if(a.pathname==='/signup.html') track('signup_click');
  },{passive:true});
  window.addEventListener('ditto:signup',()=>track('sign_up',{method:'email'}));
  window.addEventListener('ditto:confirmation',()=>track('signup_confirmation_requested'));
  const form=document.querySelector('#fix form');
  if (form) {
    const steps=form.querySelectorAll('section');
    new MutationObserver(changes=>{
      for (const change of changes) {
        if (change.target.hidden) continue;
        const idx=Array.from(steps).indexOf(change.target);
        if(idx>0)track(['','art_fix_start','art_fix_review','art_fix_demo_complete'][idx]);
      }
    }).observe(form,{subtree:true,attributes:true,attributeFilter:['hidden']});
  }
})();
