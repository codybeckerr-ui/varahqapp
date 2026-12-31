"""Offline integration: pass the logo ZIP and organization asset metadata to this test."""
from pathlib import Path
exec(Path('tests/brand_previews.py').read_text().split('with sync_playwright()')[0])
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
    for w,h in [(1440,900),(390,844)]:
        p=b.new_page(viewport=dict(width=w,height=h));p.route('**/*',serve)
        p.set_default_timeout(9500)
        p.on('pageerror',lambda e:print('ERROR',e))
        p.goto('https://ditto.test/app.html')
        p.evaluate(mock,rows)
        p.evaluate("""()=>{
          const org=state.organization;
          state.brandAssets.forEach(a=>{a.organization_id=org.id;a.is_primary_logo=a.original_filename.endsWith('.ai')});
          Object.assign(org,{primary_color:'#0F2D24',secondary_color:'#7A9B87'});
          state.delegatedAccess={grant:{can_manage_settings:true,can_manage_brand:true}};
          window.writes=[];
          sb.from=t=>({update(patch){this.patch=patch;return this},is(){return this},eq(){return this},select(){return this},maybeSingle(){writes.push(this.patch);return {data:{...org,...this.patch}}}});
          show('brandkit');applyOrganizationTheme();
        }""")
        p.wait_for_function("writes.length>0")
        print(w,p.evaluate('writes'))
        assert p.evaluate("writes[0].primary_color==='#213F29' && writes[0].secondary_color==='#808184'")
        p.evaluate("show('settings')")
        assert p.input_value('[name=primaryColor]').lower()=='#213f29'
        assert p.input_value('[name=secondaryColor]').lower()=='#808184'
        p.evaluate("""async()=>{
          const base=state.organization;
          state.organization={...base,theme_logo_primary:null,theme_logo_secondary:null,primary_color:'#aa0000',secondary_color:'#7A9B87'};
          await autoBrandColors();
          state.organization={...base,theme_logo_primary:null,theme_logo_secondary:null,primary_color:'#0F2D24',secondary_color:'#7A9B87'};
          state.delegatedAccess.grant.can_manage_settings=false;
          await autoBrandColors();
        }""".replace('const base=state.organization;', "show('brandkit');const base=state.organization;"))
        assert p.evaluate("writes.length===2 && !writes[1].primary_color && writes[1].secondary_color==='#808184'")
        p.unroute_all(behavior='wait');p.close()
    b.close()
