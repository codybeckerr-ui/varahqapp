"""Use a real two-color SVG and simulated storage and organization saves."""
from pathlib import Path
exec(Path('tests/smart_import.py').read_text().split('with sync_playwright()')[0])
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
 for width in [1440,390]:
    p=browser.new_page(viewport={'width':width,'height':900})
    p.route('**/*',serve)
    p.set_default_timeout(3500)
    errors=[]
    p.on('pageerror',lambda err:errors.append(str(err)))
    p.goto('https://ditto.test/app.html')
    p.evaluate(mock,[])
    assert p.evaluate('''()=>{
      const parentPalette={primary:'#006E9A',secondary:'#FFAA22',background:'#E0EEF5'};
      const child={primary_color:'#0F2D24',secondary_color:'#7A9B87',background_color:'#E8E7E1',parentPalette};
      const base=workspaceColors.resolved(child);
      child.primary_color='#213F29';
      const custom=workspaceColors.resolved(child);
      child.theme_logo_secondary='manual';
      return base.join()==='#006E9A,#FFAA22'&&custom.join()==='#213F29,#FFAA22'&&
        workspaceColors.resolved(child)[1]==='#7A9B87'&&workspaceColors.background(child)==='#E0EEF5';
    }''')
    p.add_style_tag(content="*{transition:none!important}")
    p.evaluate("""()=>{
      const org=state.organization;
      Object.assign(org,{primary_color:'#0F2D24',secondary_color:'#7A9B87'});
      state.memberships=[{organizations:{...org}}];
      const logo={id:'blue',organization_id:org.id,original_filename:'primary.svg',approved:true,is_primary_logo:true,category:'logo',file_path:'one.svg'};
      state.brandAssets=[logo];
      window.svg=new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#006b95"/><rect width="55" height="100" fill="#f6bd22"/></svg>']);
      sb.storage.from=()=>({download:async()=>({data:svg})});
      window.autoWrites=[];
      sb.from=()=>({update(v){this.v=v;return this},eq(){return this},is(){return this},select(){return this},
        maybeSingle(){autoWrites.push(this.v);return {data:{id:org.id,...this.v}}},
        single(){window.saved=this.v;return {data:{...org,...saved}}}});
      show('home');
    }""")
    p.wait_for_function("autoWrites.length===1")
    assert p.evaluate("state.organization.primary_color==='#006B95' && state.memberships[0].organizations.secondary_color==='#F6BD22'")
    assert p.locator('.side').evaluate("e=>getComputedStyle(e).backgroundColor")=='rgb(0, 107, 149)'
    assert p.locator('.agency-page-heading button').first.evaluate("e=>getComputedStyle(e).backgroundColor")=='rgb(0, 107, 149)'
    assert p.locator('.agency-topbar').evaluate("e=>getComputedStyle(e).borderBottomColor")=='rgb(246, 189, 34)'
    p.evaluate("show('settings')")
    def wait(a,b):
        p.wait_for_function("""([a,b])=>{
          const f=document.getElementById('organizationSettingsForm').elements;
          return f.primaryColor.value===a&&f.secondaryColor.value===b
        }""",arg=[a,b])
    def change(name,value):
        p.locator('[name='+name+']').evaluate("""(e,v)=>{e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}))}""",value)
    def preview():
        return p.locator('.brand-preview').evaluate("e=>[e,e.querySelector('button')].map(a=>getComputedStyle(a).backgroundColor)")
    wait('#006b95','#f6bd22')
    assert preview()==['rgb(0, 107, 149)','rgb(246, 189, 34)'],preview()
    assert p.evaluate("typeof saved==='undefined'")
    p.evaluate("show('home');show('settings')")
    wait('#006b95','#f6bd22')
    change('primaryColor','#442266')
    assert preview()[0]=='rgb(68, 34, 102)'
    p.evaluate("show('home')")
    assert p.evaluate("document.documentElement.style.getPropertyValue('--g')")=='#006B95'
    p.evaluate("show('settings')")
    change('secondaryColor','#22bbbb')
    change('backgroundColor','#eeeeee')
    p.click('#organizationSettingsForm [type=submit]')
    p.get_by_text('Organization settings saved.',exact=True).wait_for()
    assert p.evaluate("saved.primary_color==='#006B95'&&saved.secondary_color==='#22BBBB'&&saved.background_color==='#EEEEEE'")
    assert p.evaluate("saved.theme_logo_secondary==='manual'")
    p.evaluate("show('home')")
    assert p.locator('.main').evaluate("e=>getComputedStyle(e).backgroundColor")=='rgb(238, 238, 238)'
    p.evaluate("""()=>{
      state.brandAssets[0].id='replacement';
      window.svg=new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="120" height="70"><rect width="120" height="70" fill="#aa1144"/></svg>']);
      show('home');
    }""")
    p.wait_for_function("state.organization.primary_color==='#AA1144'")
    assert p.evaluate("state.organization.secondary_color==='#22BBBB'&&autoWrites.length===2")
    p.evaluate("""()=>{
      state.organization={id:'next',organization_type:'partner',name:'Next'};
      state.brandAssets[0].organization_id='next';window.svg=new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#006b95"/><rect width="55" height="100" fill="#f6bd22"/></svg>']);
      sb.storage.from=()=>({download:()=>new Promise(resolve=>window.complete=()=>resolve({data:svg}))});
      show('settings');
    }""")
    change('primaryColor','#ab1144')
    p.evaluate('complete()')
    wait('#ab1144','#f6bd22')
    p.evaluate("""()=>{
      state.organization={id:'third',organization_type:'company',name:'Third',primary_color:'#123456',secondary_color:'#654321'};
      state.brandAssets=[];show('settings');
    }""")
    wait('#123456','#654321')
    assert not errors,errors
    print(width,'passed')
    p.close()
