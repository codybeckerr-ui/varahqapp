"""Run with a local ZIP and matching private metadata export. No credentials required."""
from pathlib import Path
import hashlib,os,sys,zipfile,json
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
rows=json.loads(Path(sys.argv[2]).read_text())
pdf=Path(os.getenv('PDFJS_DIR','node_modules/pdfjs-dist/build'))
with zipfile.ZipFile(sys.argv[1]) as z:
    raw={hashlib.md5(z.read(n)).hexdigest():z.read(n) for n in z.namelist() if not n.endswith('/')}
blobs={r['file_path']:raw[r['etag'].strip('"')] for r in rows}
def serve(r):
    u=urlsplit(r.request.url)
    if u.hostname=='cdn.jsdelivr.net':
        if 'pdfjs-dist' in u.path:
            return r.fulfill(path=pdf/Path(u.path).name,content_type='application/javascript',headers={'Access-Control-Allow-Origin':'*'})
        return r.fulfill(content_type='application/javascript',body='window.supabase={createClient:()=>({})}')
    if u.hostname!='ditto.test':return r.abort()
    if u.path=='/app.html':return r.fulfill(body=Path('app.html').read_text().replace('loadWorkspace().catch','Promise.resolve().catch'),content_type='text/html')
    if u.path.startswith('/mock/'):return r.fulfill(body=blobs[u.path[6:]])
    path=Path(u.path.lstrip('/'))
    if path.is_file() and '..' not in path.parts:return r.fulfill(path=path)
    return r.abort()
mock="""rows=>{
 const org={id:rows[0].id,name:rows[0].name,organization_type:'company'};
 const list=rows.map(r=>({...r,id:r.asset_id,name:r.title,organization_id:r.id,approved:true}));
 Object.assign(state,{actualIsAdmin:true,isAdmin:true,userId:'tester',membership:{role:'owner'},organization:org,profile:{full_name:'Tester'},counts:{members:1},allTemplates:[],allBrandAssets:list,brandAssets:list,personalItems:list.map(a=>({brand_asset_id:a.id})),recentGeneratedAssets:[],organizationAssetCount:0,userAssetCount:0});
 window.reads=0;
 sb.storage={from:()=>({download:async path=>{reads++;return {data:await (await fetch('/mock/'+path)).blob()}},createSignedUrl:async(path,ttl,opts)=>({data:{signedUrl:'/mock/'+path}})})};
 HTMLAnchorElement.prototype.click=async function(){window.downloaded=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await (await fetch(this.href)).arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('')};
 loading.style.display='none';shell.classList.remove('hidden');applyOrganizationTheme();applyRoleView();show('brandkit');
}"""
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
    for w,h in [(1440,900),(768,1024),(390,844)]:
        p=b.new_page(viewport=dict(width=w,height=h),has_touch=w<1000,is_mobile=w<1000)
        p.route('**/*',serve);p.set_default_timeout(9000)
        errors=[]
        p.on('pageerror',lambda e:(print('ERROR',e),errors.append(str(e))))
        p.goto('https://ditto.test/app.html')
        p.evaluate(mock,rows)
        assert not p.locator('#brand-upload').is_visible()
        p.screenshot(path=f'/tmp/header{w}.png')
        p.locator('[data-add-brand]').click()
        assert p.locator('#brandAssetName').is_visible()
        p.select_option('#brandAssetCategory','embroidery')
        assert p.input_value('#brandLibraryCategory')=='Embroidery'
        p.locator('[data-add-brand]').click()
        if any(r['category']=='embroidery' for r in rows):
            p.locator('[data-brand-filter="Embroidery"]').click()
            assert p.locator('.bp-open').count()==sum(r['category']=='embroidery' for r in rows)
            assert not p.locator('[data-brand-filter="Stitchout References"],[data-brand-filter="Embroidery Worksheets"]').count()
            p.locator('[data-brand-filter="All"]').click()
        def tiles():
            p.locator('.bp-open').last.scroll_into_view_if_needed()
            for card in p.locator('.bp-open').all():
                card.scroll_into_view_if_needed()
                card.locator('img').wait_for()
            p.locator('.asset-grid').first.evaluate('e=>e.scrollIntoView()')
        tiles()
        p.screenshot(path=f'/tmp/grid{w}.png')
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
        for i,r in enumerate(rows):
            el=p.locator('.bp-open').nth(i)
            if w<1000:el.tap()
            else:el.click()
            p.wait_for_selector('.bp-stage canvas')
            p.locator('[data-do=in]').click()
            assert p.locator('.bp-zoom span').inner_text()=='150%'
            p.locator('[data-do=fit]').click()
            if i==0:p.screenshot(path=f'/tmp/view{w}.png')
            assert p.evaluate("document.querySelector('.bp-dialog').scrollWidth<=document.querySelector('.bp-dialog').clientWidth")
            p.evaluate("window.downloaded=null")
            p.locator('[data-do=download]').click()
            p.wait_for_function("!!window.downloaded")
            assert p.evaluate("window.downloaded")==hashlib.sha256(blobs[r['file_path']]).hexdigest()
            p.keyboard.press('Escape')
        before=p.evaluate("reads")
        p.evaluate("show('mylibrary')")
        tiles()
        assert p.evaluate('reads')==before
        assert not errors,errors
        print(w,len(rows),'previews, viewer, zoom, downloads and favorites cache OK')
        p.unroute_all(behavior='wait');p.close()
    b.close()
