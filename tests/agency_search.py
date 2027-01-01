"""Exercise the real search UI with isolated workspace data, never live accounts."""
from pathlib import Path
exec(Path('tests/smart_import.py').read_text().split('with sync_playwright()')[0])
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
 for width in (1440,390):
    p=browser.new_page(viewport=dict(width=width,height=900))
    p.route('**/*',serve)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.set_default_timeout(3000)
    p.goto('https://ditto.test/app.html')
    p.evaluate(mock,[])
    p.evaluate("""async()=>{
      window.calls=[];window.dest=[];
      agencyWorkspace.clients=['Hokr Painting','Northline','Hokr Private'].map((name,i)=>({
        id:'r'+i,status:'active',client_organization_id:'c'+i,organizations:{id:'c'+i,name,industry:'Marketing'},
        access:{can_view:i!==2,can_manage_brand:true}}));
      agencyWorkspace.brandAssets=[0,2].map(i=>({organization_id:'c'+i,id:'a'+i,name:'Logo',original_filename:'Logo.pdf'}));
      sb.rpc=async(fn,{action})=>{
        calls.push(fn+':'+action);
        if(fn==='ditto_project_clients')return {data:{clients:{r0:'Hokr Painting'},links:{j:'r0',x:null},numbers:{j:'N12345'},numberLabel:'Job'}};
        if(fn==='ditto_workspace'&&action==='folders')return {data:[{id:'j',name:'Cards',documents:[{id:'d',original_filename:'Artwork.pdf'}]},{id:'x',name:'Hokr private'},{id:'i',name:'Hokr issue',issue:true}]};
        if(fn==='ditto_workspace'&&action==='options')return {data:{projects:true,jobs:true}};
        return {data:[]};
      };
      await studio.load();applyRoleView();show('clients');
      studio.openJob=(...a)=>dest.push(a);
      openAgencyClient=b=>dest.push(b.dataset.clientDetails);
      openIncomingFile=b=>b&&dest.push(b.dataset.openArt);
    }""")
    field=p.locator('[data-agency-client-search]')
    field.click()
    for letter in 'Hoker':
        p.keyboard.type(letter)
        p.wait_for_timeout(190)
    assert field.input_value()=='Hoker'
    assert field.evaluate('e=>document.activeElement===e&&e.selectionStart===5')
    assert 'Hokr Painting' in p.inner_text('tbody')
    field.press('ArrowLeft');field.press('Backspace');p.wait_for_timeout(220)
    assert field.input_value()=='Hokr' and field.evaluate('e=>e.selectionStart')==3
    field.fill('');p.evaluate("show('home')")
    p.wait_for_timeout(150)
    q=p.locator('#agencyGlobalSearch')
    menu=p.locator('#agencyScope')
    results=p.locator('#agencyMatches')
    assert menu.input_value()=='Clients'
    p.evaluate('agencyFind.reset();calls.length=0')
    q.fill('Hoker')
    assert results.locator('button').count()==1 and 'Hokr Painting' in results.inner_text()
    assert p.evaluate('calls')==[]
    assert results.locator('button').evaluate("e=>getComputedStyle(e).textAlign")=='left'
    assert q.evaluate("e=>getComputedStyle(e).textAlign")=='left'
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    q.press('Enter')
    menu.select_option('Projects')
    results.locator('button').click()
    q.fill('N12345')
    assert 'Cards' in results.inner_text()
    q.fill('Hoker')
    menu.select_option('Files')
    assert results.locator('button').count()==2
    results.get_by_text('Artwork.pdf').click()
    q.fill('Logo')
    results.get_by_text('Logo.pdf').click()
    assert p.evaluate('dest')==['r0',['j',''],['j','d'],'a0']
    assert sorted(p.evaluate('calls'))==['ditto_project_clients:list','ditto_workspace:folders']
    q.fill('missing');q.press('Escape')
    assert results.is_hidden()
    p.evaluate("""()=>{sb.rpc=()=>new Promise(resolve=>window.finish=resolve);agencyFind.reset()}""")
    menu.select_option('Projects');q.fill('Hokr');menu.select_option('Clients')
    p.evaluate("finish({data:[]})")
    assert 'Hokr Painting' in results.inner_text()
    assert not errors,errors
    print(width,'caret, filters, routes, access, request budget and stale results passed')
    p.close()
 browser.close()
