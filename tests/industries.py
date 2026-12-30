"""Offline workspace round trip, detection, filters and manual override."""
from pathlib import Path
exec(Path('tests/smart_import.py').read_text().split('with sync_playwright()')[0])
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
    for w,h in [(1440,900),(768,1024),(390,844)]:
        p=b.new_page(viewport=dict(width=w,height=h));p.set_default_timeout(4500)
        errors=[]
        p.on('pageerror',lambda e:(print(e),errors.append(str(e))))
        p.route('**/*',serve)
        p.goto('https://ditto.test/app.html')
        p.evaluate(mock,[dict(id='one',name='Hokr Painting',industry='Construction & Trades',specialty='Painting Contractor')])
        p.evaluate("""()=>{
          state.organization.name='VaraHQ';
          state.memberships=[{role:'owner',organization_id:'agency',organizations:[state.organization]},{role:'admin',organization_id:'two',organizations:{name:'Northline Realty',id:'two'}}];
          state.membership=state.memberships[0];
          clients.push({id:'three',name:'Brew Park',industry:'Food & Beverage'},{id:'four',name:'MCMC',industry:'Property Management'});
          loadAgencyData();loadTemplates=loadLibraryState=loadProducts=async()=>{};
          sb.from=t=>({eq(){return this},order(){return this},limit(){return {data:[]}},select(){return this},update(v){this.v=v;return this},single(){return {data:{...state.organization,...this.v}}}});
          applyRoleView();renderWorkspaceSwitcher();show('settings');
        }""")
        p.fill('#organizationName','QQP')
        p.locator('#organizationSettingsForm button[type=submit]').click()
        p.get_by_text('Organization settings saved.').wait_for()
        p.evaluate('window.scrollTo(0,0)');p.screenshot(path=f'/tmp/org{w}.png')
        def verify():
            assert p.evaluate("""()=>['sidebarOrganization','agencyOrganizationName','organizationEyebrow'].every(id=>document.getElementById(id).textContent==='QQP')&&document.getElementById('workspaceSelect').selectedOptions[0].textContent==='QQP'""")
            assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        verify()
        p.evaluate("async()=>{await activateManagedClient(agencyWorkspace.clients[0]);await returnToAgencyWorkspace()}")
        verify()
        p.evaluate('window.scrollTo(0,0)');p.screenshot(path=f'/tmp/clientsind{w}.png')
        p.select_option('[data-industry-filter]',label='Real Estate')
        assert p.locator('.agency-client-table tbody').inner_text().count('MCMC')==1
        assert 'Hokr' not in p.locator('.agency-client-table tbody').inner_text()
        p.select_option('[data-industry-filter]',label='All industries')
        p.locator('[data-open-add-client]').first.click()
        p.fill('#clientName','Hokr Painting')
        assert p.input_value('[data-industry]')=='Construction & Trades'
        assert p.input_value('[name=specialty]')=='Painting Contractor'
        p.locator('.industry-fields summary').click()
        p.fill('[data-find-industry]','estate')
        p.locator('[data-pick-industry]').click()
        p.fill('#clientName','Acme Insurance')
        assert p.input_value('[data-industry]')=='Real Estate'
        assert p.evaluate("!industries.detect('MCMC').industry && !industries.detect('ACME','',[{name:'painting.pdf'}]).auto")
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        assert not errors
        print(w,'name, switcher, delegated return, aliases, manual override OK')
        p.unroute_all(behavior='wait');p.close()
    b.close()
