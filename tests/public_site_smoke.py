"""Run from the project root with Playwright Chromium. Auth is simulated, all network requests intercepted."""
import json,os
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

origin='https://ditto.test'
pages=['/','/signup.html','/signup.html?workspace=agency','/#signin','/real-estate.html','/franchises.html','/agencies.html','/pricing.html','/pricing.html?workspace=agency']
auth="""window.supabase={createClient:()=>({auth:{
 getSession:async()=>({data:{session:sessionStorage.getItem('signed')}}),
 signUp:async req=>{window.payload=req;return {data:{session:window.immediate}}},
 signInWithPassword:async req=>{window.payload=req;return {error:window.reject?{message:'Check details'}:null}}
}})}"""
def serve(r):
    u=urlsplit(r.request.url)
    if u.hostname=='cdn.jsdelivr.net':
        return r.fulfill(content_type='application/javascript',body=auth)
    if u.hostname!='ditto.test':return r.abort()
    if u.path=='/app.html':return r.fulfill(body='workspace destination',content_type='text/html')
    path=Path(u.path.lstrip('/') or 'index.html')
    if path.is_file() and '..' not in path.parts:return r.fulfill(path=path)
    r.fulfill(status=404,body='missing')

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
    p=b.new_page()
    p.route('**/*',serve)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.on('response',lambda r:errors.append(r.url) if r.status>=400 else None)
    p.set_default_timeout(4000)
    for w in (1440,1024,961,768,390,375,320):
        p.set_viewport_size(dict(width=w,height=844))
        for i,url in enumerate(pages):
            p.goto(origin+url)
            p.evaluate('document.fonts.ready')
            assert p.locator('h1:visible').count()==1,url
            assert p.locator('link[rel=canonical]').count()==1
            for item in p.locator('script[type="application/ld+json"]').all_text_contents():json.loads(item)
            issues=p.evaluate("""()=>{
             let a=[...document.querySelectorAll('button,.btn,a')].filter(x=>x.offsetWidth&&x.scrollWidth>x.clientWidth+2).map(x=>x.textContent)
             if(document.documentElement.scrollWidth>innerWidth)a.push('page')
             return a
            }""")
            if issues:errors.append((w,url,issues))
            if os.getenv('SHOTS') and w in (1440,390):
                p.screenshot(path=f"{os.environ['SHOTS']}/{w}-{i}.png",full_page=True)
        print('Layouts',w,flush=True)
    for w in (1440,375):
        p.set_viewport_size(dict(width=w,height=850))
        p.goto(origin+'/')
        if w<900:
            p.click('#menu')
            p.click('#primary a[href="/#how"]')
            assert not p.is_visible('#primary')
        p.fill('#address','42 Forest Drive')
        p.fill('#when','Friday at noon')
        assert p.inner_text('#addressPreview')=='42 Forest Drive' and p.inner_text('#timePreview')=='Friday at noon'
        p.click('#resetSample')
        assert p.inner_text('#addressPreview')=='24 Linden Avenue'
        p.click('.agent-demo summary')
        p.click('#switchAgent')
        assert p.inner_text('.front b')=='Avery Park'
        p.click('#faq summary')
        assert p.locator('#faq details[open]').count()==1
        p.click('header a[href="/#signin"]')
        p.fill('#email','test@example.org')
        p.fill('#password','sample-only')
        p.evaluate('window.reject=true')
        p.click('#loginForm button')
        assert 'failed' in p.inner_text('#authMsg')
        p.evaluate('window.reject=false')
        p.click('#loginForm button')
        p.wait_for_url('**/app.html')
        for kind in ['company','agency']:
            p.goto(origin+'/signup.html?workspace='+kind)
            assert p.locator('[name=workspaceType]:checked').input_value()==kind
            p.fill('#email','test@example.org')
            p.fill('#fullName','Test Owner')
            p.fill('#organizationName','Demo Company')
            p.fill('#password','sample-only')
            p.click('.extra summary')
            p.fill('#website','https://example.org')
            p.select_option('#industry','Real Estate')
            p.select_option('#teamSize','11-50')
            p.click('#submitButton')
            obj=p.evaluate('payload.options')
            assert obj['data']==dict(full_name='Test Owner',organization_name='Demo Company',ditto_workspace=kind,website='https://example.org',industry='Real Estate',team_size='11-50')
            assert obj['emailRedirectTo']==origin+'/app.html'
            assert 'confirmation link' in p.inner_text('#signupMessage')
        p.goto(origin+'/')
        p.click('.hero .play')
        p.wait_for_selector('#role')
        p.select_option('#role','agent')
        p.click('[data-go="Templates"]')
        p.wait_for_selector('canvas')
        print('Interactions',w,flush=True)
        p.goto(origin+'/pricing.html')
        assert p.locator('.tier:visible strong').all_text_contents()==['$49','$99','$199']
        p.click('[data-period=annual]')
        assert p.locator('.tier:visible strong').all_text_contents()==['$490','$990','$1,990']
        p.click('.featured:visible a')
        assert p.input_value('#plan')=='business' and p.input_value('#cycle')=='annual'
        assert p.input_value('#package')=='self'
        p.select_option('#package','complete')
        assert '$990/yr + $599 once' in p.inner_text('#estimate')
        p.check('#agencyType')
        assert p.is_hidden('#companyPricing') and p.evaluate('dittoPreferences()')=={}
        p.check('#workspaceType')
        p.fill('#email','test@example.org')
        p.fill('#fullName','Test Owner')
        p.fill('#organizationName','Demo Company')
        p.fill('#password','sample-only')
        p.click('#submitButton')
        prefs=p.evaluate('payload.options.data')
        assert (prefs['requested_plan'],prefs['requested_billing'],prefs['requested_setup'])==('business','annual','complete')
        assert 'confirmation link' in p.inner_text('#signupMessage')
        assert '$990/yr + $599 once' in p.inner_text('#signupMessage')
        p.goto(origin+'/pricing.html')
        p.click('a[href*="setup=essentials"]')
        p.wait_for_load_state("load")
        assert p.input_value('#package')=='essentials'
        assert p.evaluate('dittoPreferences()')==dict(requested_setup='essentials')
        p.select_option('#plan','starter')
        assert '$49/mo + $299 once' in p.inner_text('#estimate')
        # Agency pricing
        p.goto(origin+'/pricing.html')
        p.click('[data-workspace=agency]')
        assert p.locator('.tier:visible strong').all_text_contents()==['$149','$299','$499']
        p.click('[data-period=annual]')
        assert p.locator('.tier:visible strong').all_text_contents()==['$1,490','$2,990','$4,990']
        p.click('[data-workspace=company]')
        assert p.locator('.featured:visible strong').inner_text()=='$990'
        p.click('[data-workspace=agency]')
        p.reload()
        p.click('.featured:visible a')
        assert p.is_checked('#agencyType') and p.input_value('#agencyPlan')=='agency-pro'
        assert p.input_value('#agencyCycle')=='annual'
        p.select_option('#agencyPackage','agency-complete')
        p.fill('#extraSetup','2')
        assert '$2,990/yr + $1,897 once' in p.inner_text('#agencyEstimate')
        p.check('#workspaceType')
        assert p.evaluate('dittoPreferences()')=={} and p.is_disabled('#extraSetup')
        p.check('#agencyType')
        p.fill('#email','test@example.org')
        p.fill('#fullName','Agency Owner')
        p.fill('#organizationName','Demo Agency')
        p.fill('#password','sample-only')
        p.click('#submitButton')
        prefs=p.evaluate('payload.options.data')
        assert prefs['ditto_workspace']=='agency'
        assert prefs['requested_plan']=='agency-pro' and prefs['requested_billing']=='annual'
        assert prefs['requested_setup']=='agency-complete' and prefs['requested_extra_client_setups']==2
        assert '$2,990/yr + $1,897 once' in p.inner_text('#signupMessage')
        p.goto(origin+'/agencies.html')
        p.click('footer a[href*="pricing"]')
        p.click('a[href*="setup=agency-onboarding"]')
        p.wait_for_selector('#agencyPackage')
        assert p.evaluate('dittoPreferences()')==dict(requested_setup='agency-onboarding')
        p.goto(origin+'/signup.html?workspace=agency&plan=business&setup=complete')
        assert p.evaluate('dittoPreferences()')=={}
        p.goto(origin+'/signup.html?plan=unknown&setup=other&billing=bad')
        assert p.evaluate('dittoPreferences()')=={}
    p.evaluate("sessionStorage.setItem('signed','1')")
    for route in ['/','/signup.html']:
        p.goto(origin+route,wait_until='commit')
        p.wait_for_url('**/app.html')
    assert not errors,errors
    print('PASS')
    b.close()
