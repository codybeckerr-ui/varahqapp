"""No real delivery. Exercise the settings UI, rendering, MIME, and stubbed provider."""
from pathlib import Path
from unittest.mock import patch
from email.parser import BytesParser
from email.policy import default
import sys,base64,io
from PIL import Image
sys.path.insert(0,str(Path.cwd()))
import api.approval.index as mail
exec(Path('tests/smart_import.py').read_text().split('with sync_playwright()')[0])
org='11111111-1111-1111-1111-111111111111'
v=dict(id='22222222-2222-2222-2222-222222222222',title='Postcard',version=1,status='Awaiting review',token='33333333-3333-3333-3333-333333333333',expires='2030-01-23T00:00:00Z')
sent=[]
def post(url,data,headers):
    if url.endswith('/ditto_email_branding'):
        assert data['op'] in ('preview','test')
        return {'email':'admin@example.org'}
    if url==mail.SUPABASE:return [v]
    assert url=='https://api.resend.com/emails'
    sent.append(data)
    return {'id':'accepted'}
def api(r):
    assert r.request.headers['authorization']=='Bearer test'
    r.fulfill(json=mail.process(r.request.post_data_json,'Bearer test'))
png=io.BytesIO();Image.new('RGB',(600,100),'blue').save(png,format='PNG')
with patch.dict(os.environ,{'RESEND_API_KEY':'fake','DITTO_FROM_EMAIL':'proofs@example.org','DITTO_MAIL_WORKSPACES':org,'DITTO_REMINDER_SECRET':'local'}),patch.object(mail,'post',side_effect=post),sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
 for width in [1440,390]:
    p=browser.new_page(viewport={'width':width,'height':900})
    p.route('**/*',serve);p.route('**/api/approval',api)
    p.set_default_timeout(5000)
    errors=[]
    p.on('pageerror',lambda err:errors.append(str(err)))
    p.on('dialog',lambda d:d.accept())
    p.goto('https://ditto.test/app.html')
    p.evaluate(mock,[])
    p.evaluate("""async id=>{
       state.organization.id=id;window.configs={};agencyWorkspace.loading=false;
       sb.auth={getSession:async()=>({data:{session:{access_token:'test'}}})};
       sb.rpc=async(fn,{action,op,target,settings})=>{
         if(fn==='ditto_email_branding'){
           if(op==='choices')return {data:{clients:[{id:'c',name:'Acme'}]}};
           if(op==='save')configs[target]=settings;
           return {data:{config:configs[target]||{},revision:null}};
         }
         if(fn==='ditto_proof_contacts')return {data:{relationship:'c',company:'Acme',contacts:[]}};
         if(fn==='ditto_workspace')return {data:{projects:true,proofs:true}};
         return {data:[]};
       };
       await studio.load();applyRoleView();show('settings')
    }""",org)
    p.get_by_text('Email Branding',exact=True).click()
    box=p.locator('.email-branding')
    for k,val in dict(sender='Studio Team',brand='Example',subject='Please review {project}',signature='Team <hello>',message='Check your files',reminder='Still waiting').items():
        box.locator('[name='+k+']').fill(val)
    box.locator('[data-file]').set_input_files(dict(name='brand.png',mimeType='image/png',buffer=png.getvalue()))
    p.wait_for_function("document.querySelector('[data-fields] iframe').srcdoc.includes('data:image/png')")
    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
    assert 'Please review 12345' in box.locator('[data-subject]').inner_text()
    box.locator('[data-kind]').select_option('reminder')
    p.wait_for_function("document.querySelector('[data-fields] iframe').srcdoc.includes('Still waiting')")
    box.locator('[data-test]').click()
    box.get_by_text('Test submitted',exact=False).wait_for()
    sample=sent[-1]
    assert sample['to']==['admin@example.org'] and 'Studio Team' in sample['from'] and sample['subject'].startswith('[TEST]')
    assert 'href=' not in sample['html'] and 'review.html' not in sample['text'] and 'cid:agency-logo' in sample['html']
    assert sample['attachments'][0]['content_id']=='agency-logo' and 'Team &lt;hello&gt;' in sample['html']
    box.get_by_text('Save email branding').click()
    box.get_by_text('Email branding saved.').wait_for()
    box.locator('[data-scope]').select_option('client:c')
    box.locator('[name=brand]').fill('Client override')
    box.get_by_text('Save email branding').click()
    box.get_by_text('Email branding saved.').wait_for()
    p.evaluate("show('home')")
    p.evaluate("v=>approvalMail.open(v)",{**v,'project_title':'JOB-42 · Flyers'})
    assert p.input_value('.proof-mail [name=brand]')=='Client override'
    assert p.input_value('.proof-mail [name=subject]')=='Please review JOB-42 · Flyers'
    assert p.input_value('.proof-mail [name=message]')=='Check your files'
    cfg=p.evaluate('configs.agency')
    req=dict(cfg,action='draft',proof=v['id'],workspace=org,version=1,to='demo@example.org')
    draft=mail.process(req,'Bearer test')
    parsed=BytesParser(policy=default).parsebytes(draft['eml'].encode())
    assert any(x.get_content_type()=='image/png' for x in parsed.walk())
    assert v['token'] in parsed.get_body(('html',)).get_content()
    try:mail.process(dict(req,action='brand-test'),'Bearer test')
    except ValueError:pass
    else:raise AssertionError('Test to another address allowed')
    assert not errors,errors
    print(width,'passed')
    p.close()
 assert len(sent)==2
