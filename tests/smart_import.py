"""Chromium smoke test. Optional ZIP and JSON metadata replay, with no external writes."""
from pathlib import Path
import sys,json,os,zipfile,hashlib,tempfile
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
root=Path(tempfile.mkdtemp())
pdf=Path(os.getenv('PDFJS_DIR','node_modules/pdfjs-dist/build'))
blobs={}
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
 Object.assign(state,{actualIsAdmin:true,userId:'tester',membership:{role:'owner'},organization:{id:'agency',name:'Agency',organization_type:'partner'},profile:{full_name:'Tester'},counts:{members:1},allTemplates:[],allBrandAssets:[],recentGeneratedAssets:[],organizationAssetCount:0,userAssetCount:0,isAdmin:true});
 loading.style.display='none';shell.classList.remove('hidden');applyOrganizationTheme();applyRoleView();
 window.clients=rows.length?[{...rows[0],industry:rows[0].industry||'Other'}]:[];window.assets=rows.map(r=>({...r,id:r.asset_id,organization_id:r.id}));window.writes=[];window.storageMap=new Map();
 loadAgencyData=async()=>{agencyWorkspace.clients=clients.map(o=>({client_organization_id:o.id,status:'active',organizations:o,access:{can_view:true,can_manage_brand:true,can_manage_settings:true}}))};
 sb.rpc=async(_,args)=>{if(_==='brand_guide')return {data:{level:'existing',editor:state.isAdmin}};writes.push(args);const id=crypto.randomUUID();clients.push({id,name:args.client_name});return {data:id}};
 sb.storage={from:()=>({
 download:async path=>({data:storageMap.get(path)||await (await fetch('/mock/'+path)).blob()}),
 upload:async(path,file)=>{if(window.failOnce){window.failOnce=false;return {error:Error('test failure')}}writes.push(path);storageMap.set(path,new Blob([await file.arrayBuffer()]));return {}},
 remove:async paths=>{paths.forEach(p=>storageMap.delete(p));return {}}
 })};
 sb.from=t=>{let rows=t==='organizations'?clients:assets,op,filters=[];
 const match=r=>filters.every(([k,v])=>r[k]===v);
 return {eq(k,v){filters.push([k,v]);return this},is(k,v){return this},order(){return this},range(a,b){return {data:rows.filter(match).slice(a,b+1)}},
 insert(r){op={is_primary_logo:false,...r,updated_at:1};assets.push(op);return this},
 update(r){op=r;return this},delete(){op='delete';return this},
 select(){if(op==='delete'){const data=rows.filter(match);window.assets=rows.filter(r=>!match(r));return {data}}return this},
 single(){if(t==='organizations'){writes.push(op);Object.assign(rows.find(match),op)}return {data:op}}
 }};
 loadAgencyData();show('clients');
}"""
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
    p=b.new_page();p.set_default_timeout(6500);p.route('**/*',serve)
    errors=[]
    p.on('pageerror',lambda e:(print('ERROR',e),errors.append(str(e))))
    p.on('dialog',lambda d:d.accept())
    def setup(rows):
        p.goto('https://ditto.test/app.html')
        p.evaluate(mock,rows)
    def button(a):p.locator('[data-action='+a+']').click()
    def start(path,bulk=False):
        p.locator('[data-smart-import]').first.click()
        if bulk:p.select_option('#si-mode','bulk')
        p.set_input_files('#si-zip' if path.is_file() else '#si-folder',path)
        if not bulk:button('review')
        try:p.wait_for_selector('[data-action=save]')
        except:
            print(p.locator('dialog').all_inner_texts());raise
    setup([])
    assert not p.locator('[data-quick-inbox]').count()
    p.evaluate("""()=>{
      state.organization.id='103bfc08-181f-421d-ad78-1be52342452a';state.organization.name='QQP';
      sb.rpc=async(name,{action})=>({data:name!=='quick_inbox'?[]:action==='files'?[{name:'artwork.jpg',data:'/9j/'}]:
      {token:crypto.randomUUID(),items:[{id:'1',company:'Example Ltd',contact:'Jordan',email:'example@example.org',note:'<img src=x>',names:['artwork.jpg']}] }});
      show('clients');
    }""")
    p.click('[data-quick-inbox]')
    p.wait_for_selector('[data-review]')
    assert not p.locator('.smart-import img').count()
    p.click('[data-review]')
    assert p.input_value('[data-dest]')==''
    p.select_option('[data-dest]','new')
    assert p.input_value('[data-name]')=='Example Ltd'
    button('review')
    p.wait_for_selector('[data-action=save]')
    assert not p.evaluate('writes.length')
    def submit(r):
        req=r.request.post_data_json
        if 'submission' in req:
            assert req['submission']['files'][0]['name']=='art.jpg'
        response='received' if 'submission' in req else ('continue' if 'chunk' in req else {'agency':'QQP','palette':{'primary':'#006E9A'}})
        r.fulfill(json=response,headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'apikey,content-type'})
    p.route('**/rpc/*',submit)
    for width in [390,1440]:
        p.set_viewport_size({'width':width,'height':850})
        p.goto('about:blank')
        p.goto('https://ditto.test/upload.html#aaaaaaaa-1111-2222-3333-bbbbbbbbbbbb')
        p.fill('[name=company]','Example Ltd')
        p.fill('[name=contact]','Jordan')
        p.fill('[name=email]','example@example.org')
        p.set_input_files('input[type=file]',{'name':'art.jpg','mimeType':'image/jpeg','buffer':b'example'})
        assert p.evaluate('document.body.scrollWidth<=innerWidth')
        p.click('#send')
        p.wait_for_selector('text=Submission received')
    print('Upload and inbox passed')
    if len(sys.argv)>2:
        path=Path(sys.argv[1])
        rows=json.loads(Path(sys.argv[2]).read_text())
        with zipfile.ZipFile(path) as z:
            raw={hashlib.md5(z.read(n)).hexdigest():z.read(n) for n in z.namelist() if not n.endswith('/')}
            for r in rows:blobs[r['file_path']]=raw[r['etag'].strip('"')]
        for w,h in [(1440,900),(768,1024),(390,844)]:
            p.set_viewport_size(dict(width=w,height=h));setup(rows)
            p.screenshot(path=f'/tmp/clients{w}.png')
            start(path)
            print(w,p.locator('.si-palette').all_inner_texts(),p.locator('dialog footer').inner_text())
            p.screenshot(path=f'/tmp/import{w}.png')
            assert p.locator('.si-file input:disabled').count()==len(rows)
            assert p.locator('input[type=color]').count()==2
            assert p.locator('[data-apply]').is_checked()
            p.locator('[data-apply]').uncheck()
            assert 'New client' not in p.locator('dialog').inner_text()
            assert p.evaluate("document.documentElement.scrollWidth<=innerWidth && document.querySelector('.si-body').scrollWidth<=document.querySelector('.si-body').clientWidth")
            button('save')
            assert p.evaluate('!writes.length && clients.length===1')
    if len(sys.argv)>3:
        for archive,expected in [(path,'Hokr - Full Color.ai'),(Path(sys.argv[3]),'Brew Park - Horizontal Black.svg')]:
            for w,h in [(1440,900),(768,1024),(390,844)]:
                p.set_viewport_size(dict(width=w,height=h));setup([])
                start(archive)
                assert p.locator('.si-logo small').inner_text()==expected,p.locator('.si-logo').all_inner_texts()
                assert p.locator('[data-use-logo]').is_checked()
                p.locator('.si-logo').scroll_into_view_if_needed()
                assert p.evaluate("document.querySelector('.si-body').scrollWidth<=document.querySelector('.si-body').clientWidth")
                p.screenshot(path=f'/tmp/pick{archive.name[:2]}{w}.png')
                p.locator('[data-logo-toggle]').click()
                chosen='Hokr - Dark Green and Gray.pdf' if archive==path else 'Brew Park - Play Connect Unwind.svg'
                option=p.get_by_role('button',name=chosen,exact=True)
                p.wait_for_function("!document.querySelector('.si-options').innerText.includes('Loading…')")
                option.scroll_into_view_if_needed()
                p.screenshot(path=f'/tmp/options{archive.name[:2]}{w}.png')
                assert p.evaluate("document.querySelector('.si-body').scrollWidth<=document.querySelector('.si-body').clientWidth")
                option.click()
                assert p.locator('.si-logo small').inner_text()==chosen
                p.locator('[data-logo-toggle]').click()
                p.get_by_role('button',name='Cancel',exact=True).click()
                assert p.locator('.si-logo small').inner_text()==chosen
                button('save')
                p.wait_for_selector('[data-action=undo]')
                assert p.evaluate('assets.filter(a=>a.is_primary_logo).map(a=>a.original_filename)')==[chosen]
                print(w,chosen,'selected')
                if w==390:
                    button('undo')
                    p.wait_for_selector('[data-action=undo]',state='detached')
                    assert p.evaluate('!assets.length')
                else:
                    button('close')
                    start(archive)
                    assert 'Current workspace logo will be kept' in p.locator('dialog').inner_text()
                    assert not p.locator('[data-use-logo]').count()
                    assert not p.locator('.si-file input:checked').count()
    # Same client across folders, same bytes across clients, different bytes at the same name.
    for w,h in [(1440,900),(768,1024),(390,844)]:
        p.set_viewport_size(dict(width=w,height=h));setup([])
        batch=root/f'batch{w}.zip'
        with zipfile.ZipFile(batch,'w') as z:
            for company in ['Acme North','ACME-North copy','Acme North (2)','Acme South']:
                z.writestr(f'Batch/{company}/base.jpg',b'shared')
            z.writestr('Batch/ACME-North copy/renamed.jpg',b'shared')
            z.writestr('Batch/Acme North (2)/unique.jpg',b'new')
            z.writestr('Batch/Acme North/unique.jpg',b'other')
        start(batch,True)
        assert p.locator('[data-group]').count()==2
        assert '3 duplicates skipped' in p.locator('dialog footer').inner_text()
        assert p.locator('.si-file input:disabled').count()==0
        assert p.locator('.si-file input:checked').count()==3
        assert p.locator('.si-conflicts summary').is_visible() and not p.locator('.si-conflicts input').is_visible()
        assert p.evaluate("document.querySelector('.si-body').scrollWidth<=document.querySelector('.si-body').clientWidth")
        p.screenshot(path=f'/tmp/bulk{w}.png')
        button('dest')
        assert p.locator('[data-dest]').count()==4
        button('review')
        p.locator('.si-conflicts summary').click()
        p.locator('.si-file input:enabled:not(:checked)').check()
        button('save')
        p.wait_for_selector('[data-action=undo]')
        assert p.evaluate('clients.length===2 && assets.length===4 && storageMap.size===4')
        assert p.evaluate('clients.map(c=>assets.filter(a=>a.organization_id===c.id).length).sort().join()==="1,3"')
        button('close')
        p.evaluate('writes.length=0')
        start(batch,True)
        assert not p.locator('[data-group],.si-file').count()
        assert 'Everything is up to date' in p.locator('dialog').inner_text()
        p.screenshot(path=f'/tmp/empty{w}.png')
        button('save')
        assert p.evaluate('clients.length===2 && assets.length===4 && !writes.length')
        with zipfile.ZipFile(batch,'a') as z:
            z.writestr('Batch/Acme North/fresh.jpg',b'fresh')
            z.writestr('Batch/Acme West/west.jpg',b'west')
        start(batch,True)
        assert p.locator('[data-group]').count()==2 and p.locator('.si-file').count()==2
        assert 'Acme South' not in p.locator('dialog').inner_text()
        assert '7 duplicates skipped' in p.locator('dialog footer').inner_text()
        assert p.evaluate("document.querySelector('.si-body').scrollWidth<=document.querySelector('.si-body').clientWidth")
        p.screenshot(path=f'/tmp/mixed{w}.png')
        button('save')
        p.wait_for_selector('[data-action=undo]')
        assert p.evaluate('clients.length===3 && assets.length===6')
        button('close')
        print(w,'bulk duplicate folders, conflicts, renamed files and reimport passed')
    setup([])
    folder=root/'Clients'
    for name in ['Test One Painting','Test Two Realty']:
        d=folder/name/'Logos';d.mkdir(parents=True)
        (d/'logo.svg').write_text('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="#064732"/></svg>')
        (d/'renamed.svg').write_bytes((d/'logo.svg').read_bytes())
    start(folder,True)
    assert p.locator('.si-file input:checked').count()==2
    p.locator('[data-apply]').first.check()
    p.evaluate('window.failOnce=true')
    button('save');button('save')
    p.wait_for_selector('[data-action=undo]')
    assert p.evaluate('assets.length===2 && clients.length===2 && clients[0].primary_color==="#064732"')
    assert p.evaluate('clients.some(c=>c.industry==="Construction & Trades" && c.specialty==="Painting Contractor") && clients.some(c=>c.industry==="Real Estate")')
    button('close')
    start(folder,True)
    assert p.locator('.si-file input:checked').count()==0
    button('save')
    assert p.evaluate('assets.length===2 && clients.length===2')
    (folder/'Test One Painting/Logos/logo.svg').write_text('<svg xmlns="http://www.w3.org/2000/svg"/>')
    start(folder/'Test One Painting')
    assert 'Same name' in p.locator('dialog').inner_text()
    p.locator('.si-file input:enabled').first.check()
    button('save');button('undo')
    p.wait_for_selector('[data-action=undo]',state='detached')
    assert p.evaluate('assets.length===2 && clients.length===2')
    button('close')
    p.evaluate("state.organization.organization_type='company';show('brandkit')")
    p.locator('[data-smart-import=library]').click()
    assert not p.locator('#si-mode').count()
    p.keyboard.press('Escape')
    p.evaluate("state.isAdmin=false;show('brandkit')")
    assert not p.locator('[data-smart-import]').count()
    p.unroute_all(behavior='wait')
    b.close()
    assert not errors,errors
    print('Import, retry, colors, repeat, conflict, undo and access checks passed')
