"""Playwright plus an isolated PostgreSQL instance, no external writes."""
from pathlib import Path
import subprocess,fitz
exec(Path('tests/smart_import.py').read_text().split('with sync_playwright()')[0])
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
 for width in (1440,390):
    server=subprocess.Popen(['node','tests/magazine.mjs','--browser'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
    ids=json.loads(server.stdout.readline())
    def rpc(fn,args):
        if fn in ('ditto_home','dashboard_views'):return {'data':None}
        server.stdin.write(json.dumps([fn,args])+'\n');server.stdin.flush()
        r=json.loads(server.stdout.readline())
        if 'error' in r:print(r)
        return r
    p=browser.new_page(viewport={'width':width,'height':900})
    p.expose_function('rpc',rpc);p.route('**/*',serve);p.route('**/pdf-lib.min.js',lambda r:r.fulfill(path=Path('node_modules/pdf-lib/dist/pdf-lib.min.js'),content_type='application/javascript'));p.set_default_timeout(4500)
    errors=[]
    p.on('pageerror',lambda e:(print(e),errors.append(e)))
    p.goto('https://ditto.test/app.html');p.evaluate(mock,[])
    def switch(key):
        p.evaluate("""async ([id,pub])=>{
          state.organization={id,name:pub?'Publisher':'Client',organization_type:pub?'partner':'company',specialty:pub?'Magazine Publishing':''};
          sb.rpc=window.rpc;await studio.load();applyRoleView();show(pub?'projects':'home')
        }""",[ids[key],key=='pub'])
    def click(name):
        p.get_by_role('button',name=name,exact=True).first.click()
    def fill(name,v):
        p.locator('dialog [name='+name+']').fill(v)
    try:
        sample=fitz.open();sample.new_page().insert_text((30,45),'Roofing')
        blobs['vendor.pdf']=sample.tobytes()
        switch('pub');click('Demo Guide')
        cards=p.locator('.il-grid article')
        cards.nth(12).wait_for()
        assert cards.count()==13
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        p.screenshot(path=f'/tmp/layout-{width}.png',full_page=True)
        if width>600:cards.nth(2).drag_to(cards.nth(3))
        else:cards.nth(2).get_by_label('Move later').click()
        p.get_by_text('Saved',exact=True).first.wait_for()
        switch('pub');click('Demo Guide')
        cards.nth(12).wait_for()
        assert 'Northcoil' in cards.nth(2).inner_text()
        assert cards.nth(1).locator('em').first.inner_text()=='04'
        def mode(n,value):
            cards.nth(n).locator('.il-mode').select_option(value)
            cards.nth(n).locator('.il-'+value if value!='single' else 'button.il-page').wait_for()
        def place(source,target,slot):
            dest=cards.nth(target).locator('.il-slot').nth(slot)
            before=cards.count()
            if width>600:cards.nth(source).locator('.il-page').drag_to(dest)
            else:
                dest.click()
                p.locator('dialog [name=source]').select_option(label=p.locator('dialog option').filter(has_text=f'Page {source+1} ·').first.inner_text())
                click('Place ad')
            p.wait_for_function('(n)=>document.querySelectorAll(".il-grid article").length===n',arg=before-1)
        mode(2,'rows');place(3,2,1)
        assert cards.nth(1).locator('em').nth(0).inner_text()==cards.nth(1).locator('em').nth(1).inner_text()=='03'
        mode(2,'columns');mode(2,'quarters')
        place(3,2,2);place(3,2,3)
        assert cards.count()==10
        switch('pub');click('Demo Guide');cards.nth(9).wait_for()
        assert cards.nth(2).locator('.il-slot[draggable=true]').count()==4
        mode(3,'rows');place(4,3,1)
        mode(4,'columns');place(5,4,1)
        p.screenshot(path=f'/tmp/group-{width}.png',full_page=True)
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        click('Create flipbook')
        fill('publication','Demo & Co <Guide>')
        click('Preview flipbook')
        reader=p.frame_locator('iframe[title="Flipbook preview"]')
        reader.locator('#next').click()
        reader.locator('#prev').click()
        assert reader.locator('#prev').is_disabled()
        if reader.locator('#full').is_visible():
            reader.locator('#full').click()
            p.wait_for_function('!!document.fullscreenElement')
            reader.locator('#full').click()
            p.wait_for_function('!document.fullscreenElement')
        assert reader.locator('header b').inner_text()=='Demo & Co <Guide>'
        assert reader.locator('article').count()==cards.count()
        assert reader.locator('article.quarters section').count()==4
        assert reader.locator('article.columns section').count()==2
        assert reader.locator('article.rows section').count()==2
        click('Edit branding');click('Close')
        click('Preview page 3')
        assert p.locator('dialog .il-slot').count()==4
        click('Next');click('Close')
        cards.nth(2).locator('.il-slot').first.click();click('Move to a full page')
        cards.nth(8).wait_for()
        mode(2,'single');cards.nth(10).wait_for()
        p.once('dialog',lambda d:d.accept());click('Reset demo order');cards.nth(12).wait_for()
        assert cards.count()==13
        click('Add file');p.get_by_text('No approved ads yet.',exact=False).wait_for()
        assert 'Brand Library' not in p.locator('dialog').inner_text()
        click('Upload client ad')
        p.locator('dialog [name=owner]').select_option(ids['client'])
        def pickpdf():
            p.locator('dialog [type=file]').set_input_files(dict(name='vendor.pdf',mimeType='application/pdf',buffer=blobs['vendor.pdf']))
            p.locator('dialog .mag-preview').wait_for()
        pickpdf();fill('title','Roofing');fill('season','Spring')
        click('Create proof')
        def decide(decision):
            link=p.locator('dialog input[readonly]').input_value()
            token=link.split('#')[1]
            result=rpc('test_review',dict(workspace=ids['pub'],action=decision,args={'token':token}))
            assert result['data']['status']==decision
            click('Close')
        decide('Changes requested')
        p.evaluate("show('adlibrary')")
        p.locator('[data-rows]').get_by_text('Changes requested',exact=True).wait_for()
        click('Proof')
        p.locator('[data-st=revise]').click()
        pickpdf();click('Create proof');click('Record manual approval')
        fill('person','Client');p.locator('dialog [name=method]').select_option('Phone')
        p.locator('dialog [name=confirm]').check();click('Record approval')
        p.locator('.proof-focus').get_by_text('Manual approval · Phone',exact=False).wait_for()
        assert p.locator('[data-st=manual]').count()==0
        p.evaluate("show('publicationlibrary')")
        click('Upload magazine page');pickpdf();fill('title','Spring cover')
        p.locator('dialog [name=approved]').check();click('Save publication file')
        p.locator('[data-rows]').get_by_text('Spring cover').wait_for()
        switch('pub');click('Demo Guide');click('Add file')
        p.locator('.il-results').get_by_text('Roofing').wait_for()
        assert 'Spring cover' not in p.locator('.il-results').inner_text()
        p.locator('dialog [data-tab=pub]').click()
        p.locator('.il-results').get_by_text('Spring cover').wait_for()
        assert 'Roofing' not in p.locator('.il-results').inner_text()
        p.locator('dialog [data-tab=ads]').click()

        p.locator('.il-mini img').wait_for()
        assert 'Draft' not in p.locator('.il-results').inner_text()
        p.locator('dialog [type=search]').fill('vendor.pdf')
        click('Add page');cards.nth(13).wait_for()
        assert 'Roofing' in cards.nth(13).inner_text()
        click('Create flipbook');click('Preview flipbook')
        reader=p.frame_locator('iframe[title="Flipbook preview"]')
        reader.locator('#next').wait_for(timeout=12000)
        assert reader.locator('article').count()==14
        assert reader.locator('article').nth(13).locator('img').get_attribute('src').startswith('data:image/jpeg;base64,')
        click('Close')
        click('Preview page 14');p.once('dialog',lambda d:d.accept());click('Remove page')
        p.locator('dialog').wait_for(state='detached')
        assert cards.count()==13
        click('Add file');p.locator('dialog [data-tab=pub]').click()
        click('Upload magazine page');pickpdf();fill('title','House promotion')
        p.locator('dialog [name=approved]').check();click('Save publication file')
        cards.nth(13).wait_for()
        assert 'House promotion' in cards.nth(13).inner_text()
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
        switch('client');p.evaluate("show('adlibrary')")
        p.locator('[data-rows]').get_by_text('Roofing',exact=True).first.wait_for()
        assert 'Spring cover' not in p.locator('[data-rows]').inner_text()
        assert p.locator('[data-view=publicationlibrary]').is_hidden()
        switch('pub');click('New publication');fill('name','Monthly');click('Create publication')
        click('Settings');click('Add size')
        for k,v in dict(name='Back cover',width='4',height='5',bleed='0.125',capacity='2').items():fill(k,v)
        click('Save size');click('New issue');fill('name','January');fill('deadline','2027-01-05');click('Save')
        switch('pub')
        click('← Publications');click('All issues & folders')
        p.locator('[data-il-pos="0"] .il-controls [data-step="1"]').click()
        p.get_by_text('Saved',exact=True).first.wait_for()
        switch('pub');p.locator('[data-il-pos="0"]').wait_for()
        assert 'January' in p.locator('[data-il-pos="0"]').inner_text()
        click('← Publications');click('View issues')
        assert p.get_by_role('button',name='Demo Guide',exact=True).is_hidden()
        # Model an imported first edition with a subsequent approved revision.
        p.evaluate("""()=>{
          const issue=[...document.querySelectorAll('[data-st=folder]')].find(b=>b.textContent.trim()==='January').dataset.id;
          sb.rpc=async(fn,args)=>{
            const r=await window.rpc(fn,args);
            if(fn==='ditto_media'&&args.action==='list')
              for(const a of r.data.items)if(a.proof&&!a.latest)a.info.sourceIssue=issue;
            return r;
          };
        }""")
        click('January')
        click('Proofing');p.locator('[data-ad-list]').get_by_text('Approved',exact=True).wait_for()
        click('Advertisers')
        p.locator('[data-ad-list]').get_by_text('Approved',exact=True).wait_for()
        assert p.locator('[data-ad-list] .st-row').count()==1
        click('Open proof')
        p.locator('[data-current-art] img').wait_for()
        click('Back to issue')
        p.locator('[data-ad-list]').get_by_text('Approved',exact=True).wait_for()
        click('Overview');click('Issue settings');p.get_by_text('Print specifications',exact=True).click();fill('width','8.5');fill('height','11');click('Save settings')
        p.get_by_text('Page trim 8.5',exact=False).wait_for();click('Issue settings')
        click('Edit');fill('width','4.25');click('Save size')
        click('Advertisers');click('Assign client');click('Assign');p.locator('[data-placements]').get_by_text('Awaiting artwork',exact=True).wait_for()
        switch('client');click('Add artwork');click('Approve new ad')
        p.locator('[name=source]').select_option('design');fill('headline','Visit our shop');click('Preview design')
        p.locator('.mag-preview').wait_for();p.locator('dialog [name=confirm]').check();click('Approve and add')
        p.get_by_text('Ready to place',exact=False).first.wait_for()
        switch('pub');click('January');p.locator('[data-reservations]').filter(has_text='1 of 2 filled').wait_for(state='attached')
        click('Add file');click('Client approved ads');p.locator('dialog .st-row').filter(has_text='Advertisement.png').get_by_text('Use ad').click()
        p.locator('[data-reservations]').filter(has_text='2 of 2 filled').wait_for(state='attached')
        with p.expect_download() as download:click('Download')
        assert download.value.path().read_bytes().startswith(b'\x89PNG')
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        click('Replace');click('Close')
        switch('client');click('Replace');click('Approve new ad')
        def upload(low):
            doc=fitz.open();page=doc.new_page(width=324,height=378)
            page.set_trimbox(fitz.Rect(9,9,315,369))
            page.insert_text((30,45),'Print ad')
            if low:
                img=fitz.Pixmap(fitz.csRGB,fitz.IRect(0,0,80,80),False);img.clear_with(150)
                page.insert_image(fitz.Rect(20,80,92,152),stream=img.tobytes())
            p.locator('dialog [type=file]').set_input_files(dict(name='test.pdf',mimeType='application/pdf',buffer=doc.tobytes()))
        upload(True);p.locator('dialog').get_by_text('80 ppi minimum',exact=False).wait_for()
        upload(False);p.locator('dialog').get_by_text('Ready to place',exact=False).wait_for()
        click('Close')
        switch('pub');click('January')
        click('Add file');p.locator('dialog [data-tab=pub]').click()
        click('Upload magazine page');pickpdf();fill('title','Crossword')
        p.select_option('dialog [name=category]','Fill page')
        p.locator('dialog [name=approved]').check();click('Save publication file')
        p.locator('article.il-fill-card .il-fill-badge').wait_for(state='attached')
        click('Layout')
        assert p.locator('[data-page-count]').text_content()==str(cards.count())+' pages'
        assert p.locator('[data-gaps]').text_content()=='0 empty slots'
        assert 'layout slots filled' in p.locator('[data-layout-count]').text_content()
        before=cards.locator('.il-label').all_inner_texts()
        idx=int(p.locator('article.il-fill-card').get_attribute('data-il-pos'))
        p.locator('article.il-fill-card .il-page').click()
        click('Replace fill page');pickpdf();fill('title','New puzzle')
        p.locator('dialog [name=approved]').check();click('Replace fill page')
        p.locator('article.il-fill-card').filter(has_text='New puzzle').wait_for(state='attached')
        after=cards.locator('.il-label').all_inner_texts()
        assert len(before)==len(after) and 'New puzzle' in after[idx]
        assert all(a==b for n,(a,b) in enumerate(zip(before,after)) if n!=idx)
        switch('pub');click('New issue');fill('name','February')
        p.locator('[data-copy-ads]').click()
        checks=p.locator('dialog [data-row]')
        assert checks.count()==3 and all(c.is_checked() for c in checks.all())
        p.fill('[aria-label="Find ad"]','New puzzle')
        click('Clear 1 visible')
        assert sum(c.is_checked() for c in checks.all())==2
        p.fill('[aria-label="Find ad"]','')
        click('Select all')
        click('Clear all');click('Select all')
        click('Deselect fill pages')
        assert p.locator('[data-total]').inner_text()=='2 of 3 selected'
        click('Select all fill pages')
        p.locator('dialog label.st-row').filter(has_not_text='Fill page').first.locator('input').uncheck()
        assert p.locator('[data-total]').inner_text()=='2 of 3 selected'
        assert p.locator('dialog').evaluate('el=>el.scrollWidth<=el.clientWidth+1')
        click('Save')
        p.locator('[data-reservations]').filter(has_text='1 of 2 filled').wait_for(state='attached')
        p.locator('article.il-fill-card .il-fill-badge').wait_for(state='attached')
        assert p.locator('article.il-fill-card').count()==1
        switch('pub');click('New issue');fill('name','March')
        click('Start blank');click('Save')
        p.locator('[data-reservations]').filter(has_text='0 of 2 filled').wait_for(state='attached')
        # Add pending ads to this issue in the isolated test database.
        issue=p.evaluate("()=>document.querySelector('[data-st=rename]').dataset.id")
        for title in ['Alpha','Beta','Gamma']:
            ad=dict(client=ids['client'],name=title,filename='ad.pdf',thumb='data:image/jpeg;base64,QQ==',
                    preview='data:image/jpeg;base64,QQ==',bytes='QQ==',info=dict(sourceIssue=issue))
            assert 'data' in rpc('ditto_media',dict(workspace=ids['pub'],action='upload',args=ad))
        click('Proofing')
        all_pending=p.locator('[data-all-pending]')
        all_pending.check()
        click('Manually approve (3)');click('Close')
        search=p.get_by_label('Find advertiser')
        search.fill('Alpha')
        assert not all_pending.is_checked()
        all_pending.check();click('Manually approve (1)')
        assert 'Beta' not in p.locator('dialog').inner_text()
        click('Close');search.fill('')
        all_pending.check()
        p.locator('[data-ad-list] .st-row').filter(has_text='Gamma').locator('input').uncheck()
        click('Manually approve (2)')
        assert 'Gamma' not in p.locator('dialog').inner_text()
        fill('person','Print manager');p.locator('dialog [name=method]').select_option('Internal sign-off')
        p.locator('dialog [name=confirm]').check();click('Approve 2 ads')
        p.locator('[data-ad-list]').get_by_text('Approved',exact=True).nth(1).wait_for()
        assert p.locator('[data-pending]').count()==1
        assert 'Awaiting review' in p.locator('[data-ad-list] .st-row').filter(has_text='Gamma').inner_text()
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        click('Issue settings')
        assert p.locator('dialog [data-mag=delete-publication]').count()==0
        click('Delete issue');fill('confirmation','February')
        assert p.get_by_role('button',name='Permanently delete').is_disabled()
        click('Close');click('Issue settings');click('Delete issue')
        fill('confirmation','March');click('Permanently delete')
        p.get_by_role('button',name='February',exact=True).wait_for()
        assert not p.get_by_role('button',name='March',exact=True).count()
        click('← Publications');click('New publication')
        fill('name','Temporary guide');click('Create publication')
        click('Settings')
        click('Delete publication');fill('confirmation','Wrong')
        assert p.get_by_role('button',name='Permanently delete').is_disabled()
        click('Close');click('New issue');fill('name','Test edition');click('Save')
        switch('pub');click('Settings');click('Delete publication')
        p.locator('dialog').get_by_text('Test edition',exact=True).wait_for()
        fill('confirmation','Temporary guide');click('Permanently delete')
        p.locator('.pub-card').filter(has_text='Temporary guide').wait_for(state='detached')
        p.locator('.pub-card').filter(has_text='Monthly').wait_for()
        assert not errors
        print('Magazine workflow passed',width)
    except:
        print(p.locator('body').inner_text()[-800:]);raise
    finally:
        server.stdin.close();server.wait();p.close()
