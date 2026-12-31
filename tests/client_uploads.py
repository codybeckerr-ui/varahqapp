"""Exercise public and managed upload screens without network writes."""
from pathlib import Path
exec(Path('tests/smart_import.py').read_text().split('with sync_playwright()')[0])
token='12345678-1234-4234-b234-123456789abc'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
 for width in (1440,390):
    p=b.new_page(viewport=dict(width=width,height=900))
    p.set_default_timeout(4000)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.route('**/*',serve)
    p.goto('https://ditto.test/app.html')
    p.evaluate(mock,[])
    p.evaluate("""async token=>{
      state.organization={id:'c1',name:'Sample',organization_type:'company'};
      state.delegatedAccess={partnerOrganizationId:'agency',relationshipId:'r1',grant:{can_view:true,can_manage_brand:true}};
      let issued=null;
      sb.rpc=async(fn,a)=>{
        if(fn!=='client_upload_box')return {data:{}};
        if(a.client_id!=='c1'||a.relationship_id!=='r1')throw Error('Wrong client');
        if(a.action==='create')issued=token;
        if(a.action==='download')return {data:{name:'art.pdf',data:'YWJj'}};
        return {data:{token:issued,items:[{id:'a',names:['art.pdf'],created:new Date(),contact:'Taylor',email:'t@example.com',note:'Test'}]}};
      };
      await studio.load();applyRoleView();show('clienthome');
    }""",token)
    p.click('[data-client-uploads]')
    p.click('[data-action=create]')
    url=p.locator('dialog input[readonly]').input_value()
    assert url=='https://ditto.test/upload.html#client-'+token
    assert p.locator('dialog').evaluate('e=>e.scrollWidth<=e.clientWidth')
    with p.expect_download() as dl:p.click('[data-action=download]')
    assert dl.value.path().read_bytes()==b'abc'
    p.click('dialog [aria-label=Close]')
    p.evaluate("show('brandkit')")
    p.click('[data-client-uploads]')
    assert p.locator('dialog input[readonly]').input_value()==url
    p.click('dialog [aria-label=Close]')
    p.evaluate("state.delegatedAccess.grant.can_manage_brand=false;applyRoleView();show('clienthome')")
    assert p.locator('[data-client-uploads]').count()==0
    packets=[]
    def rpc(route):
        headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}
        if route.request.method=='OPTIONS':return route.fulfill(headers=headers)
        client=route.request.url.endswith('/client_upload_submit')
        args=route.request.post_data_json
        if 'submission' in args:packets.append(args);return route.fulfill(json='received',headers=headers)
        route.fulfill(json={'client':'Sample','agency':'Agency'} if client else 'QQP',headers=headers)
    p.route('**/rest/v1/rpc/*',rpc)
    p.goto(url)
    p.get_by_text('Upload files for Sample',exact=True).wait_for()
    assert not p.locator('[name=company]').count()
    p.fill('[name=contact]','Taylor')
    p.fill('[name=email]','t@example.com')
    p.click('#send')
    assert not packets
    p.set_input_files('input[type=file]',dict(name='art.pdf',mimeType='application/pdf',buffer=b'%PDF-1.4'))
    p.click('#send')
    p.get_by_text('Submission received',exact=True).wait_for()
    assert packets[0]['link']==token and 'company' not in packets[0]['submission']
    p.goto('https://ditto.test/upload.html#'+token)
    p.locator('[name=company]').wait_for()
    assert not errors,errors
    print(width,'passed')
    p.close()
 b.close()
