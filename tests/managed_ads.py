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
      state.delegatedAccess={partnerOrganizationId:'agency',relationshipId:'r1',grant:{can_view:true}};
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
