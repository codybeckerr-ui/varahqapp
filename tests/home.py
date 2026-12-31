"""Role controls, neutral brand and employee Home. Local RPC fixtures only."""
from pathlib import Path
exec(Path('tests/smart_import.py').read_text().split('with sync_playwright()')[0])
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
 for width in (1440,390):
    p=b.new_page(viewport={'width':width,'height':900})
    p.route('**/*',serve)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.set_default_timeout(3200)
    p.goto('https://ditto.test/app.html')
    p.evaluate(mock,[])
    p.evaluate("""async()=>{
      state.organization={id:'test',name:'Demo',organization_type:'company',primary_color:'#A6B8C1',secondary_color:'#7A9B87',background_color:'#E8E7E1'};
      let layout=null;window.configs={};
      sb.rpc=async(name,args)=>{
        if(name==='dashboard_views'){
          if(args.config)configs[args.audience]=args.config;
          return {data:configs[args.audience]||null};
        }
        if(name==='ditto_home'){
          if(args.layout)layout=args.layout.order?args.layout:null;
          return {data:layout};
        }
        return {data:name==='ditto_workspace'?{proofs:true,projects:true}:[]};
      };
      applyOrganizationTheme();await studio.load();applyRoleView();show('settings');
    }""")
    p.get_by_text('Employee Home defaults',exact=True).click()
    p.locator('[data-card-id=templates] input').uncheck()
    p.locator('[data-card-id=actions] [data-move="-1"]').click()
    p.locator('[data-card-id=actions] [data-move="-1"]').click()
    p.locator('[data-card-id=actions] [data-move="-1"]').click()
    p.locator('[data-team-home] .save-home').click()
    p.get_by_text('Employee default saved.').wait_for()
    p.evaluate("toggleRolePreview()")
    assert p.locator('[data-view=settings]').is_hidden()
    assert p.locator('[data-view=proofs]').is_hidden()
    assert p.locator('.home-stack h3').all_text_contents()==['Quick actions','Recent files']
    assert p.locator('.desk-intro .btn').evaluate('''e=>{
      const rgb=getComputedStyle(e).backgroundColor.match(/\\d+/g).map(Number);
      const lum=rgb.reduce((a,v,i)=>a+[.2126,.7152,.0722][i]*Math.pow((v/255+.055)/1.055,2.4),0);
      return rgb[2]>rgb[1] && rgb[1]>rgb[0] && 1.05/(lum+.05)>=4.5;
    }''')
    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
    p.screenshot(path='/tmp/employee'+str(width)+'.png')
    p.get_by_text('Edit dashboard',exact=True).click()
    p.locator('[data-add=templates]').click()
    p.locator('[data-drag=templates] select').select_option('2')
    p.locator('[data-drag=templates]').drag_to(p.locator('[data-drag=actions]'))
    p.locator('.save-home').click()
    assert 'Ready for you' in p.locator('.home-stack h3').all_text_contents()
    assert p.evaluate('configs.employee.layouts[0].sizes.templates')==2
    assert p.locator('.home-stack h3').first.inner_text()=='Ready for you'
    p.locator('[data-edit-dash]').click()
    p.locator('[data-copy]').click()
    p.locator('[data-delete]').click()
    assert p.locator('[data-delete]').is_disabled()
    p.locator('[data-copy]').click()
    p.locator('[data-add=notes]').click()
    p.locator('dialog textarea').fill('Follow up')
    p.locator('.save-home').click()
    p.get_by_text('Follow up',exact=True).wait_for()
    p.locator('.dash-toolbar select').select_option('0')
    p.locator('.dash-notes').wait_for(state='detached')
    p.get_by_text('Edit dashboard',exact=True).click()
    p.locator('[data-home-reset]').click()
    assert 'Ready for you' not in p.locator('.home-stack h3').all_text_contents()
    p.evaluate("toggleRolePreview()")
    if p.locator("#menu").is_visible():p.locator("#menu").click()
    p.locator('.more-tools summary').click()
    assert p.locator('[data-view=team]').is_visible()
    assert not errors,errors
    print(width,'passed')
    p.close()
 b.close()
