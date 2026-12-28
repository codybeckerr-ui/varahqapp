"""Run from repository root with Playwright Chromium. No network or account writes."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright

def serve(route):
    url=route.request.url
    path=url.split('/',3)[-1].split('?')[0]
    if path=='app.html':
        return route.fulfill(content_type='text/html',body=Path(path).read_text().replace('loadWorkspace().catch','Promise.resolve().catch'))
    if 'cdn.jsdelivr' in url:
        return route.fulfill(content_type='text/javascript',body='window.supabase={createClient:()=>({})}')
    if path.startswith('assets/') and '..' not in path and Path(path).is_file():
        return route.fulfill(path=path)
    route.abort()

setup="""()=>{
 loading.classList.add('hidden'); shell.classList.remove('hidden');
 const sample={id:'a',name:'Business card',status:'published',revision:2,library_category:'Stationery'};
 Object.assign(state,{userId:'me',profile:{full_name:'Jordan Kim',email:'jordan@example.org'},organization:{name:'Excelsior',id:'org',organization_type:'company'},membership:{role:'owner'},actualIsAdmin:true,
 counts:{members:15},allTemplates:['Business card','Open house postcard','Just listed','Letterhead','Buyer guide','Thank you','Flyer','Private draft'].map((name,i)=>({...sample,id:String(i),name,status:i===7?'draft':'published'}))});
 sb.from=table=>{
  const data=({ditto_requests:[{id:'one',status:'pending',revision:2,templates:sample,profiles:{full_name:'Morgan Lee'},created_at:'2026-01-01'}],organization_members:[{user_id:'other',role:'user',profiles:{full_name:'Morgan Lee',email:'morgan@example.org'}}]})[table]||[];
  const q={data,select:()=>q,eq:()=>q,neq:()=>q,order:()=>q,limit:()=>q};return q;
 };
 const c=document.createElement('canvas');c.width=560;c.height=320;
 const ctx=c.getContext('2d');ctx.fillStyle='#173753';ctx.fillRect(0,0,560,320);
 ctx.fillStyle='white';ctx.font='40px Georgia';ctx.fillText('Excelsior',34,72);
 ctx.font='24px sans-serif';ctx.fillText('Morgan Lee',34,230);
 for (const [x,y,color] of [[570,274,'#e1aa72'],[525,315,'#73bfb7']]){
 ctx.strokeStyle=color;ctx.lineWidth=18;ctx.beginPath();ctx.arc(x,y,214,0,Math.PI*2);ctx.stroke();}
 const preview=c.toDataURL().split(',')[1];
 templateRequest=async(action,extra)=>({template:{...sample,id:extra?.template_id||'0'},preview,file:preview,fields:[{variable_name:'NAME',label:'Full name',user_editable:true,required:true}],values:{NAME:'Morgan Lee'}});
 document.getElementById('sidebarOrganization').textContent=state.organization.name;
 document.getElementById('organizationLogoFallback').textContent=state.organization.name;
 state.personalItems=[{template_id:'0'}];
 agencyWorkspace.clients=[{id:'c',status:'active',organizations:{name:'Northline Realty',industry:'Real estate'},access:{can_view:true}}];
 applyRoleView(); show('home');
}"""

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
    p=b.new_page(has_touch=True)
    p.route('**/*',serve)
    p.set_default_timeout(3000)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    def check(view):
        p.wait_for_timeout(15)
        result=p.evaluate("""()=>[document.documentElement.scrollWidth,...[...document.querySelectorAll('#shell button')].filter(b=>b.clientWidth&&b.scrollWidth>b.clientWidth+3).map(b=>b.textContent.trim().slice(0,35))]""")
        if result!=[w]:errors.append((w,role,view,result))
        if os.getenv('SHOTS') and w in (1440,375) and (view in ('home','personalize','templates') or role=='admin' and view=='settings'):
            p.screenshot(path=f"{os.environ['SHOTS']}/{role}-{view}-{w}.png",full_page=True)
    for w in [320,375,1440,1024,851,768]:
        p.set_viewport_size({'width':w,'height':900})
        p.goto('https://workspace.test/app.html')
        p.evaluate(setup)
        if w<=850:
            p.click('#menu')
            assert p.is_visible('#sidebar')
            p.keyboard.press('Escape')
            assert not p.is_visible('#sidebar')
        for role in ('admin','member','agency','delegated'):
            p.evaluate("""role=>{
              state.organization.organization_type=role==='agency'?'partner':'company';
              state.actualIsAdmin=role!=='member';state.membership.role=role==='member'?'user':'admin';
              state.delegatedAccess=role==='delegated'?{grant:{can_manage_templates:true,can_manage_members:false,can_manage_settings:false,can_manage_brand:true}}:null;
              applyRoleView();show('home')
            }""",role)
            nav=p.evaluate("[...document.querySelectorAll('.nav button:not([hidden])')].map(b=>b.dataset.view)")
            if role in ('member','delegated'):assert 'settings' not in nav and 'team' not in nav
            if role=='member':assert 'builder' not in nav
            if role=='admin':
                p.click('[data-new-template]')
                assert p.is_visible('#templateFile')
                p.click('#rolePreviewToggle')
                assert not p.locator('#templateFile').count()
                p.click('#exitUserPreview')
                assert p.locator('#templateFile').count()
            for view in nav:
                p.evaluate('v=>show(v)',view)
                check(view)
                if view=='home' and role=='admin':
                    p.locator('.design-art').first.scroll_into_view_if_needed()
                    p.wait_for_selector('.design-art img',state='attached')
                    p.click('[data-review-id]')
                    p.wait_for_selector('.request-item:focus')
                if view=='templates':
                    assert p.locator('.design-card').count()==6
                    p.click('[data-batch="2"]')
                    assert p.locator('.design-card').count()==(1 if role=='member' else 2)
                    p.fill('#designQuery','business')
                    assert p.locator('.design-card').count()==1
                    if role=='admin':
                        p.click('[data-new-template]')
                        assert p.is_visible('#templateFile')
                        p.locator('#templateUploadForm > details').evaluate("e=>e.open=true")
                        check('upload')
                    if role=='member':
                        assert not p.locator('#templateFile').count()
                        p.click('[data-personalize-template]')
                        p.wait_for_selector('#personalizedPreview')
                        check('personalize')
                        p.click('[data-scale="1"]')
                        assert p.inner_text('.proof-scale output')=='125%'
                        p.fill('#value-NAME','Avery')
                        p.click('[data-workflow=preview]')
                        p.wait_for_selector('#workflowMessage.success')
        print('checked',w,flush=True)
    b.close()
    assert not errors,errors
