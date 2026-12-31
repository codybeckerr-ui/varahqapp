"""Agency filing, with local data only."""
from pathlib import Path
exec(Path('tests/smart_import.py').read_text().split('with sync_playwright()')[0])
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
 for width in (1440,390):
    p=b.new_page(viewport=dict(width=width,height=900))
    p.route('**/*',serve)
    p.on('pageerror',lambda err:print(err))
    p.set_default_timeout(3500)
    p.goto('https://ditto.test/app.html')
    p.evaluate(mock,[])
    p.evaluate("""async()=>{
      state.organization={id:'c1',name:'Sample',organization_type:'company'};
      state.delegatedAccess={partnerOrganizationId:'agency',relationshipId:'r1',grant:{can_view:true,can_manage_settings:true}};
      const items=['Approved','Awaiting review','Draft','Changes requested'].map((status,i)=>({
        id:'file'+i,name:'Ad '+i,filename:'Ad.pdf',issue:'January',status,thumb:'',version:1,proof:'p'
      }));
      sb.rpc=async(fn,args)=>{
        if(fn==='ditto_managed_ads'){
          if(args.workspace!=='agency'||args.relationship!=='r1'||args.client_id!=='c1')throw Error('Wrong account');
          return {data:args.download_id?'YWJj':{items,proofs:true}};
        }
        return {data:args.action==='options'?{}:null};
      };
      await studio.load();applyRoleView();show('clienthome');
    }""")
    assert not p.locator('.co-resources').count()
    assert not p.locator('.quick-action').filter(has_text='Ad Library').count()
    assert p.locator('.nav [data-view=adlibrary]').evaluate('n=>n.hidden')
    p.evaluate("show('adlibrary')")
    assert p.locator('.co-management').is_visible()
    p.evaluate("""()=>{
      state.delegatedAccess.agencyAds=true;
      Object.assign(state.delegatedAccess.grant,{can_manage_brand:true,can_manage_templates:true,can_manage_members:true});
      state.allBrandAssets=[{id:'a',name:'Company logo',organization_id:'c1',category:'logo',is_primary_logo:true,approved:true,file_path:'x.svg',original_filename:'x.svg',size_bytes:123}];
      state.allTemplates=[{id:'t',name:'Postcard',status:'published'}];
      sb.storage.from=()=>({download:async()=>({data:new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="60" height="32"><rect width="60" height="32" fill="#2266aa"/></svg>'],{type:'image/svg+xml'})})});
      applyRoleView();show('clienthome')
    }""")
    p.locator('.co-library .bp-open img').wait_for()
    p.screenshot(path=f'/tmp/clients{width}.png')
    left,right,mgmt=[p.locator('.co-'+name).bounding_box() for name in ('library','templates','management')]
    assert abs(left['width']-right['width'])<1 and mgmt['y']>=right['y']+right['height']
    assert left['x']<right['x'] if width>960 else left['y']<right['y']
    assert p.locator('.co-library [data-brand-download]').is_visible()
    assert p.locator('.co-templates [data-open-template]').is_visible()
    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
    p.locator('.co-library .btn').click()
    assert p.evaluate("state.currentView==='brandkit'")
    p.evaluate("show('clienthome')")
    p.locator('.co-templates .btn').click()
    assert p.evaluate("state.currentView==='templates'")
    p.evaluate("state.delegatedAccess.grant.can_manage_templates=false;applyRoleView();show('clienthome')")
    assert not p.locator('.co-templates').count() and p.locator('.co-library').is_visible()
    p.locator('.quick-action').filter(has_text='Ad Library').click()
    rows=p.locator('[data-rows] .st-row')
    rows.first.wait_for()
    assert rows.count()==4
    assert p.locator('.nav [data-view=adlibrary]').evaluate('n=>!n.hidden')
    assert p.locator('.nav [data-view=publicationlibrary]').evaluate('n=>n.hidden')
    p.click('[data-filter="1"]')
    assert rows.count()==1 and 'Approved' in rows.first.inner_text()
    p.click('[data-filter="2"]')
    assert rows.count()==3
    p.fill('[data-media-root] input','Ad 2')
    assert rows.count()==1 and 'Draft' in rows.first.inner_text()
    with p.expect_download() as dl:p.click('[data-media=get]')
    assert dl.value.path().read_bytes()==b'abc'
    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
    p.evaluate("state.delegatedAccess.grant.can_view=false;applyRoleView();")
    assert p.locator('.nav [data-view=adlibrary]').evaluate('n=>n.hidden')
    print(width,'passed')
    p.close()
 b.close()
