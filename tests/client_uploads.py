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
      let issued=null,category='Client Uploads';
      sb.rpc=async(fn,a)=>{
        if(fn==='client_library_uploads'){
          if(a.client_id!=='c1'||a.relationship_id!=='r1')throw Error('Wrong client');
          if(a.category){category=a.category;return {data:{asset_id:'reviewed'}}}
          return {data:assets.length?[]:[{entry:'a',file_index:0,category,name:'art.pdf',created:new Date(),note:'<test>'}]};
        }
        if(fn!=='client_upload_box'&&fn!=='read_upload_part')return {data:{}};
        if((a.client_id||a.workspace)!=='c1'||a.relationship_id!=='r1')throw Error('Wrong client');
        if(a.action==='create')issued=token;
        if(fn==='read_upload_part')return {data:a.part===0?'YWI=':'Yw=='};
        if(a.action==='download')return {data:{name:'art.pdf',size:3,parts:2}};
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
    p.wait_for_selector('[data-review-row]')
    assert 'Pending Review' in p.inner_text('[data-review-row]')
    assert p.evaluate("state.brandAssets.length===0&&assets.length===0")
    p.click('[data-brand-filter="Client Uploads"]')
    p.fill('[data-review-row] input','Print')
    p.click('[data-review=save]')
    p.wait_for_selector('text=Category saved. Still pending review.')
    p.click('[data-upload-review] [data-refresh]')
    assert p.locator('[data-review-row] input').input_value()=='Print'
    assert p.locator('[data-review-row]').evaluate('e=>e.scrollWidth<=e.clientWidth')
    with p.expect_download() as dl:p.click('[data-review=download]')
    assert dl.value.path().read_bytes()==b'abc'
    p.on('dialog',lambda d:d.accept())
    p.evaluate('window.failOnce=true')
    p.click('[data-review=approve]')
    p.wait_for_selector('text=test failure')
    assert p.evaluate('assets.length===0')
    p.click('[data-review=approve]')
    p.wait_for_selector('#brand-success:has-text("approved in Print")')
    assert p.evaluate("assets.length===1&&assets[0].approved&&assets[0].organization_id==='c1'&&assets[0].library_category==='Print'&&storageMap.get(assets[0].file_path).size===3")
    p.evaluate("state.previewAsUser=true;show('brandkit')")
    assert p.locator('[data-upload-review]').count()==0
    p.evaluate("state.previewAsUser=false")
    p.evaluate("state.delegatedAccess.grant.can_manage_brand=false;applyRoleView();show('clienthome')")
    assert p.locator('[data-client-uploads]').count()==0
    packets=[];chunks=[];attempts=[]
    def rpc(route):
        headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}
        if route.request.method=='OPTIONS':return route.fulfill(headers=headers)
        method=route.request.url.split('/')[-1]
        args=route.request.post_data_json
        if method=='ditto_review':
            return route.fulfill(json={'company':'Agency','title':'Artwork','version':1,'images':['data:image/png;base64,iVBORw0KGgo='],'palette':{'primary':'#ffdf33','secondary':'#213F29'}},headers=headers)
        if method=='upload_part':
            attempts.append(args['transfer'])
            if len(attempts)==1:return route.fulfill(status=504,json={'code':'57014'},headers=headers)
            chunks.append(args)
            return route.fulfill(json='continue',headers=headers)
        if method in ('quick_submit','finish_upload'):
            packets.append(args)
            return route.fulfill(json='received',headers=headers)
        assert method=='upload_info'
        route.fulfill(json={'client':'Sample','agency':'Agency','palette':{'primary':'#213F29' if args['client_mode'] else '#006E9A','secondary':'#808184'}},headers=headers)
    p.route('**/rest/v1/rpc/*',rpc)
    p.goto(url)
    p.get_by_text('Upload files for Sample',exact=True).wait_for()
    assert not p.locator('[name=company]').count()
    assert p.locator('header').evaluate('e=>getComputedStyle(e).backgroundColor')=='rgb(33, 63, 41)'
    p.fill('[name=contact]','Taylor')
    p.fill('[name=email]','t@example.com')
    p.click('#send')
    assert not packets
    import base64
    pdf_bytes=b'%PDF-1.4'+os.urandom(10485760-8)
    p.set_input_files('input[type=file]',dict(name='mockups.pdf',mimeType='application/pdf',buffer=pdf_bytes))
    p.set_default_timeout(30000)
    p.click('#send')
    p.get_by_text('Submission received',exact=True).wait_for()
    assert packets[0]['link']==token and 'company' not in packets[0]['submission']
    assert len(chunks)==54 and len(set(attempts))==1
    assert b''.join(base64.b64decode(c['chunk']) for c in chunks)==pdf_bytes
    assert packets[0]['submission']['files']==[dict(name='mockups.pdf',size=len(pdf_bytes))]
    p.goto('https://ditto.test/upload.html#'+token)
    p.locator('[name=company]').wait_for()
    assert p.locator('header').evaluate('e=>getComputedStyle(e).backgroundColor')=='rgb(0, 110, 154)'
    p.fill('[name=company]','Example')
    p.fill('[name=contact]','Taylor')
    p.fill('[name=email]','t@example.com')
    p.click('#send')
    p.get_by_text('Submission received',exact=True).wait_for()
    assert packets[-1]['submission']['company']=='Example'
    p.goto('https://ditto.test/review.html#'+token)
    p.locator('#review').wait_for()
    assert p.locator('button.st-primary').evaluate('e=>getComputedStyle(e).color')=='rgb(0, 0, 0)'
    assert p.locator('header').evaluate('e=>getComputedStyle(e).backgroundColor')=='rgb(255, 223, 51)'
    assert not errors,errors
    print(width,'passed')
    p.close()
 b.close()
