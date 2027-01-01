"""Local approval email checks. No network, credentials or outgoing mail."""
from pathlib import Path
from unittest.mock import patch
from email.parser import BytesParser
from email.policy import default
import sys
sys.path.insert(0,str(Path.cwd()))
import api.approval.index as mail
exec(Path('tests/smart_import.py').read_text().split('with sync_playwright()')[0])
org='11111111-1111-1111-1111-111111111111'
v=dict(id='22222222-2222-2222-2222-222222222222',title='Sample ad <one>',version=2,status='Awaiting review',token='33333333-3333-3333-3333-333333333333',expires='2027-01-23T00:00:00Z')
auth='Bearer test'
req=dict(workspace=org,proof=v['id'],version=2,to='test@example.org',subject='Review',brand='Sample',message='Test',action='send')
def reject(data):
    try:mail.process(data,auth)
    except ValueError:return
    raise AssertionError('Invalid mail accepted')
with patch.dict(os.environ,{'RESEND_API_KEY':'','DITTO_FROM_EMAIL':'','DITTO_MAIL_WORKSPACES':''}),patch.object(mail,'post',return_value=[v]) as post:
    reject(req)
    reject(dict(req,version=1))
    reject(dict(req,to='two@example.org,one@example.org'))
    reject(dict(req,subject='Hi\r\nBcc: test@example.org'))
    assert all(c.args[0]==mail.SUPABASE for c in post.call_args_list)
    with patch.dict(os.environ,dict(DITTO_FROM_EMAIL='proofs@example.org',RESEND_API_KEY='test',DITTO_MAIL_WORKSPACES=org)):
        post.side_effect=[[v],{'id':'accepted'}]
        assert mail.process(req,auth)['accepted']
        assert post.call_args.args[1]['to']==['test@example.org']
        assert post.call_args.args[2]['Idempotency-Key']
        post.side_effect=None
    def api(r):
        assert r.request.headers['authorization']==auth
        result=mail.process(r.request.post_data_json,auth)
        return r.fulfill(json=result)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
        for width in (1440,390):
            p=browser.new_page(viewport={'width':width,'height':900})
            errors=[]
            p.on('pageerror',lambda e:errors.append(str(e)))
            p.set_default_timeout(4000)
            p.route('**/*',serve)
            p.route('**/api/approval',api)
            p.goto('https://ditto.test/app.html');p.evaluate(mock,[])
            p.evaluate("""async ([id,v])=>{
              state.organization={id,name:'Publisher',organization_type:'partner',specialty:'Magazine Publishing'};
              sb.auth={getSession:async()=>({data:{session:{access_token:'test'}}})};
              sb.rpc=async(fn,{action})=>({data:fn==='publication_desk'?{issues:[{id:'test',publication:'sample',name:'January',title:'Guide',deadline:'2027-01-14'}],preferences:{sample:{brand:'Vendor Guide',reminder:'Please check this ad.'}}}:fn==='ditto_workspace'?(action==='options'?{projects:true,proofs:true}:action==='list'?[v]:[]):fn==='ditto_media'?{clients:[],items:[]}:[]});
              await studio.load();applyRoleView();show('adlibrary');
            }""",[org,v])
            p.locator('[data-library-view=publicationlibrary]').click()
            p.get_by_role('button',name='Upload magazine page').wait_for()
            p.locator('[data-library-view=adlibrary]').click()
            p.get_by_role('button',name='Upload client ad').wait_for()
            p.evaluate("show('proofs')")
            p.get_by_role('button',name='Open',exact=True).click()
            p.get_by_role('button',name='Email proof').click()
            p.select_option('[name=issue]','test')
            p.select_option('[name=kind]','reminder')
            p.fill('[name=to]','test@example.org')
            p.get_by_text('Preview email',exact=True).click()
            p.get_by_text('Draft mode',exact=False).wait_for()
            assert p.locator('[data-send]').is_hidden()
            assert p.locator('.proof-mail').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
            p.screenshot(path='/tmp/mail'+str(width)+'.png')
            with p.expect_download() as dl:p.locator('[data-draft]').click()
            parsed=BytesParser(policy=default).parsebytes(dl.value.path().read_bytes())
            assert parsed['X-Unsent']=='1' and parsed['To']=='test@example.org'
            body=parsed.get_body(('html',)).get_content()
            assert all(x in body for x in ['Vendor Guide','Please check this ad.',mail.REVIEW+v['token'],'2027-01-14','&lt;one&gt;'])
            assert not errors,errors
            print(width,'passed')
            p.close()
        browser.close()
