"""Independent tools, saved preferences and view switching using isolated fixtures."""
from pathlib import Path
exec(Path('tests/smart_import.py').read_text().split('with sync_playwright()')[0])
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
 for width in [1440,390]:
    p=browser.new_page(viewport={'width':width,'height':900})
    p.route('**/*',serve)
    p.set_default_timeout(3000)
    errors=[]
    p.on('pageerror',lambda err:errors.append(str(err)))
    p.goto('https://ditto.test/app.html')
    p.evaluate(mock,[])
    p.evaluate("""async()=>{
      state.organization.specialty='Design';agencyWorkspace.loading=false;
      window.config={projects:true,proofs:true};
      sb.rpc=async(fn,{action,args})=>{
        if(fn==='ditto_workspace'){
          if(action==='configure')config=args;
          return {data:action==='folders'?[{id:'a',name:'Postcards',files:[],issue:false,parent:null},
             {id:'b',name:'January',files:[],issue:true,parent:null}]:config};
        }
        if(fn==='ditto_project_clients')return {data:{clients:{},links:{},numbers:{}}};
        if(fn==='ditto_smart_projects')return {data:{clients:{},projects:[],config:{}}};
        if(fn==='ditto_magazine')return {data:{publications:[],issues:[],sizes:[],bookings:[]}};
        if(fn==='publication_desk')return {data:{issues:[],preferences:{}}};
        return {data:null}
      };
      await studio.load();applyRoleView();show('home');
    }""")
    def show(view):p.evaluate('v=>show(v)',view)
    def visible(view):return p.evaluate("v=>!document.querySelector('.nav [data-view='+v+']').hidden",view)
    def settings(**values):
        show('settings')
        form=p.locator('[data-st-form=configure]')
        form.locator('..').locator('summary').first.click()
        for k,v in values.items():form.locator('[name='+k+']').set_checked(v)
        form.locator('button').click()
        p.get_by_text('Features saved',exact=True).wait_for()
        assert p.evaluate('config.proofs===true')
    assert not visible('publicationlibrary')
    p.locator('.agency-page-heading [data-sp=quick]').click()
    p.click('[data-blank]')
    p.wait_for_selector('dialog [name=name]')
    p.keyboard.press('Escape')
    settings(publishing=True,clientNav=False,reminders=False)
    assert visible('publicationlibrary') and visible('jobs') and not visible('adlibrary')
    settings(ads=True)
    assert visible('adlibrary') and visible('publicationlibrary')
    assert p.evaluate("!!document.querySelector('.more-tools [data-view=clients]')")
    show('projects')
    p.wait_for_selector('[data-magazine]')
    assert not p.locator('[data-sp-zone],[data-st=folder][data-id=a]').count()
    show('jobs')
    p.wait_for_selector('[data-st=folder][data-id=a]')
    assert not p.locator('[data-magazine],[data-st=folder][data-id=b]').count()
    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
    settings(projects=False)
    assert p.evaluate('config.projects&&!config.jobs&&config.publishing')
    show('home')
    assert not p.locator('[data-sp-zone]').count()
    settings(publishing=False,ads=True)
    assert visible('adlibrary') and not visible('projects') and not visible('publicationlibrary')
    settings(projects=True,smart=False,ads=False)
    p.evaluate("async()=>{state.organization.specialty='Magazine Publishing';await studio.load();applyRoleView();show('projects')}")
    p.wait_for_selector('[data-st=new-folder]')
    assert not p.locator('[data-sp-zone],[data-magazine]').count()
    assert not visible('adlibrary')
    assert not errors,errors
    print(width,'passed')
    p.close()
