const menu = document.getElementById('menu');
if (menu) {
  const close = () => menu.setAttribute('aria-expanded','false');
  menu.onclick = () => {
    const open = menu.getAttribute('aria-expanded') !== 'true';
    menu.setAttribute('aria-expanded',String(open));
    if(open)document.querySelector('#primary a').focus();
  };
  document.addEventListener('click',event=>{if(!menu.contains(event.target))close()});
  document.addEventListener('focusin',event=>{
    if (!menu.closest('header').contains(event.target)) close();
  });
  matchMedia('(max-width:960px)').addEventListener('change',close);
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape' && menu.getAttribute('aria-expanded')==='true'){close();menu.focus();}
  });
}
if (document.getElementById('loginForm')) {
  const focusLogin = () => {
    if(location.hash==='#signin'){
      document.getElementById('email').focus({preventScroll:true});
      window.scrollTo(0,0);
    }
  };
  window.addEventListener('hashchange',focusLogin);
  if(location.hash==='#signin')window.scrollTo(0,0);
  const reset = document.getElementById('resetSample');
  const fields = ['address','when'].map(id=>document.getElementById(id));
  const samples = ['addressPreview','timePreview'].map(id=>document.getElementById(id));
  function updateSample(){
    fields.forEach((input,i)=>samples[i].textContent=input.value.trim() || input.defaultValue);
    reset.hidden=fields.every(input=>input.value===input.defaultValue);
  }
  fields.forEach(input=>input.addEventListener('input',updateSample));
  reset.onclick=()=>{
    fields.forEach(input=>input.value=input.defaultValue);
    updateSample();
    fields[0].focus();
  };
  updateSample();
  const examples = [
    ['Morgan Lee','Real estate agent','morgan@example.com','612 555 0146'],
    ['Avery Park','Managing broker','avery@example.com','612 555 0152'],
    ['Jordan Ellis','Listing agent','jordan@example.com','612 555 0187']
  ];
  const switcher = document.getElementById('switchAgent');
  switcher.hidden = false;
  let agentIndex = 0;
  switcher.addEventListener('click', () => {
    agentIndex = (agentIndex + 1) % examples.length;
    const [name,role,email,phone] = examples[agentIndex];
    const card = document.querySelector('.front');
    card.querySelector('b').textContent = name;
    card.querySelector('span').textContent = role;
    card.querySelector('small').replaceChildren(email, document.createElement('br'), phone);
  });
}
