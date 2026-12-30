"""Offline test with two private ZIP + metadata pairs and simulated logo saves."""
from pathlib import Path
exec(Path('tests/brand_previews.py').read_text().split('with sync_playwright()')[0])
more=json.loads(Path(sys.argv[4]).read_text())
with zipfile.ZipFile(sys.argv[3]) as z:
    raw={hashlib.md5(z.read(n)).hexdigest():z.read(n) for n in z.namelist() if not n.endswith('/')}
blobs.update({r['file_path']:raw[r['etag'].strip('"')] for r in more})
formats=['ai','pdf','jpg','svg']
items=[next(a for a in rows+more if a['category']=='logo' and a['original_filename'].lower().endswith('.'+ext)) for ext in formats]
items[2]['category']='other'
items[3]['id']=items[0]['id']
items.append(dict(items[0],asset_id='bad',file_path='bad.ai',original_filename='bad.ai',title='Unreadable'))
blobs['bad.ai']=b'no artwork'
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
    for w,h in [(1440,900),(768,1024),(390,844)]:
        p=b.new_page(viewport=dict(width=w,height=h));p.route('**/*',serve)
        p.set_default_timeout(9000)
        errors=[]
        p.on('pageerror',lambda e:(print(e),errors.append(str(e))))
        p.goto('https://ditto.test/app.html')
        p.evaluate(mock,items)
        p.evaluate("""()=>{
          Object.assign(state.organization,{primary_color:'#213F29',secondary_color:'#808184'});
          window.saved=[];
          sb.rpc=async(name,{p_asset_id})=>{saved.push(p_asset_id);state.brandAssets.forEach(a=>a.is_primary_logo=a.id===p_asset_id);return {}};
          loadLibraryState=async()=>applyOrganizationBranding();
        }""")
        for i,ext in enumerate(formats):
            view='brandkit' if i%2==0 else 'settings'
            p.evaluate('v=>show(v)',view)
            key='data-primary-logo' if view=='brandkit' else 'data-settings-logo'
            p.locator(f'[{key}="{items[i]["asset_id"]}"]').click()
            p.get_by_text('Workspace logo updated.').wait_for()
            p.wait_for_function("""()=>['organizationLogo','mobileOrganizationLogo'].every(id=>{
              const img=document.getElementById(id);
              return img.naturalWidth>0&&!img.classList.contains('hidden')&&img.src.startsWith('data:image/');
            })""")
            assert p.evaluate('saved.at(-1)')==items[i]['asset_id']
            p.evaluate("window.scrollTo(0,0)")
            p.screenshot(path=f'/tmp/logo{ext}{w}.png')
            assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
        p.locator('[data-settings-logo=bad]').click()
        p.get_by_text('Save the Illustrator file',exact=False).wait_for()
        assert p.evaluate('saved.length===4')
        p.evaluate("""async()=>{state.brandAssets=[];await applyOrganizationBranding()}""")
        assert p.evaluate("document.querySelector('#organizationLogo').classList.contains('hidden')")
        assert not errors,errors
        print(w,'AI, PDF, JPG, SVG, invalid AI and workspace reset passed')
        p.unroute_all(behavior='wait');p.close()
    b.close()
