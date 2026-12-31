"""Local browser coverage with no live workspaces created."""
from pathlib import Path
exec(Path('tests/smart_import.py').read_text().split('with sync_playwright()')[0])
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
 for w,h in [(1440,900),(768,1024),(390,844)]:
    p=b.new_page(viewport=dict(width=w,height=h),has_touch=w<1000,is_mobile=w<1000)
    p.route('**/*',serve);p.set_default_timeout(4000)
    errors=[]
    p.on('pageerror',lambda e:(print('ERROR',e),errors.append(str(e))))
    p.goto('https://ditto.test/app.html')
    p.evaluate(mock,[])
    p.evaluate("""async()=>{
      state.memberships=[{organization_id:'agency',organizations:{id:'agency',name:'Agency'}}];
      sb.rpc=async()=>({data:false});await workspaceSetup.check(state.userId);
      applyRoleView();renderWorkspaceSwitcher();show('settings')
    }""")
    assert p.locator('.ws-launch').count()==0
    p.evaluate("""async()=>{
      sb.rpc=async(fn,args)=>{if(fn==='ditto_can_create_workspace')return {data:true};
        window.sent=args;return {error:{message:'Test duplicate'}}};
      await workspaceSetup.check(state.userId);
      state.previewAsUser=true;applyRoleView()
    }""")
    assert p.locator('.organization .ws-launch').count()==0
    p.evaluate("state.previewAsUser=false;applyRoleView();show('settings')")
    assert p.locator('.ws-launch').count()==2
    if w<1000:p.locator('#menu').click()
    p.locator('.organization .ws-launch').scroll_into_view_if_needed()
    p.screenshot(path=f'/tmp/wsNav{w}.png')
    p.locator('.organization .ws-launch').click()
    d=p.locator('dialog.ws-setup')
    d.locator('[name=name]').fill('Demo Publishing')
    d.locator('[name=preset]').select_option('publisher')
    def snap(k):
        assert d.evaluate('e=>e.scrollWidth<=e.clientWidth && document.documentElement.scrollWidth<=innerWidth')
        p.screenshot(path=f'/tmp/ws{k}{w}.png')
    snap('Basics')
    d.get_by_text('Review settings',exact=True).click()
    snap('Review')
    assert d.locator('[name=ads]').is_checked()
    assert d.locator('[name=publishing]').is_checked() and not d.locator('[name=projects]').is_checked()
    assert d.locator('[name=proofs]').is_checked()
    assert not d.locator('[name=requests]').is_checked()
    d.locator('[name=reports]').check()
    d.locator('[data-back]').click()
    d.get_by_text('Review settings',exact=True).click()
    assert d.locator('[name=reports]').is_checked()
    d.get_by_text('Create and open',exact=True).click()
    d.get_by_text('Test duplicate').wait_for()
    assert p.evaluate("sent.details.kind==='partner' && sent.features.publishing && !sent.features.jobs && sent.features.projects && sent.features.reports && !sent.features.requests")
    d.locator('[data-back]').click()
    d.locator('[name=kind]').select_option('company')
    d.locator('[name=preset]').select_option('library')
    d.get_by_text('Review settings',exact=True).click()
    assert not d.locator('input:checked').count()
    d.get_by_text('Cancel',exact=True).click()
    p.evaluate("sb.rpc=async()=>({data:'created-id'})")
    p.locator('.organization .ws-launch').click()
    d.locator('[name=name]').fill('Test account')
    d.locator('[name=preset]').select_option('print')
    d.get_by_text('Review settings',exact=True).click()
    assert d.locator('[name=label]').input_value()=='Jobs'
    with p.expect_navigation():
        d.get_by_text('Create and open',exact=True).click()
    assert p.evaluate("localStorage.getItem('varahq.activeOrganization.tester')==='created-id'")
    assert not errors,errors
    print(w,'passed')
    p.close()
 b.close()
