"""Offline dashboard and recipient browser checks against local artwork."""
from pathlib import Path
exec(Path('tests/brand_previews.py').read_text().split('with sync_playwright()')[0])
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
 for w,h in [(1440,900),(768,1024),(390,844)]:
    p=b.new_page(viewport=dict(width=w,height=h),has_touch=w<1000,is_mobile=w<1000)
    errors=[]
    p.on('pageerror',lambda e:(print('ERROR',e),errors.append(str(e))))
    p.route('**/*',serve);p.set_default_timeout(5500)
    p.goto('https://ditto.test/app.html')
    p.evaluate(mock,rows)
    p.evaluate("""()=>{
      let folders=[],opts={},proofs=[];
      window.pages=[];
      sb.rpc=async(fn,{action,args})=>{
        if(action==='configure')opts=args;
        if(action==='create_folder')folders.push({name:args.name,id:'f1',parent:null,files:[]});
        if(action==='attach')folders[0].files.push(args.asset);
        if(action==='publish'){window.pages=args.images;proofs.unshift({id:'p1',title:args.name,filename:state.brandAssets.find(a=>a.id===args.asset).original_filename,version:proofs.length+1,created:new Date(),expires:new Date(),token:crypto.randomUUID(),status:'Awaiting review'})}
        return {data:({configure:opts,options:opts,folders,create_folder:'f1',list:proofs,publish:'p1',preview:window.pages})[action]||{}}
      };
      show('settings')
    }""")
    def snap(key):
        p.screenshot(path=f'/tmp/st{key}{w}.png')
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth'),key
    def click(key):p.locator('[data-st="'+key+'"]').first.click()
    def submit():p.locator('dialog.st-dialog button.st-primary').click()
    p.locator('.studio summary').click()
    for k in ['projects','proofs','requests']:p.locator('.studio input[name='+k+']').click()
    p.locator('.studio input[name=label]').fill('Issues')
    p.locator('.studio button.st-primary').click()
    p.get_by_text('Features saved').wait_for()
    assert p.locator('[data-view=requests]').is_hidden()
    p.evaluate('scrollTo(0,0)');snap('settings')
    p.evaluate("show('projects')")
    click('new-folder');p.locator('dialog input[name=name]').fill('January issue');submit()
    click('add-file');p.locator('dialog select').select_option(index=1);submit()
    p.locator('[data-st=detach]').wait_for();snap('projects')
    p.evaluate("show('brandkit')")
    p.locator('[data-st=new-proof]').first.click()
    p.locator('dialog select').select_option(next(r['asset_id'] for r in rows if r['original_filename'].endswith('.pdf')))
    p.locator('dialog .st-paper img').wait_for()
    assert p.locator('dialog input[name=name]').input_value()==next(r['title'] for r in rows if r['original_filename'].endswith('.pdf'))
    snap('create');submit()
    link=p.locator('[data-link]').input_value();snap('detail')
    images=p.evaluate('window.pages')
    click('proof');p.locator('[data-st=new-proof]').wait_for();snap('list')
    p.on('dialog',lambda d:d.accept())
    approved=False
    def rpc(route):
        data=route.request.post_data_json
        if 'decision' in data:
            if data['decision']=='Approved':assert approved
            else:assert data['decision']=='Changes requested' and data['note']=='Update the logo'
            return route.fulfill(json={'status':data['decision']})
        route.fulfill(json={'title':'January issue','version':1,'company':'Hokr Painting','images':images})
    p.route('**/rpc/ditto_review',rpc)
    p.goto(link)
    p.locator('#art img').wait_for();snap('public')
    p.locator('[name=person]').fill('Reviewer')
    p.get_by_text('Approve artwork',exact=True).click()
    p.get_by_text('Confirm that this artwork is ready for production.').wait_for()
    p.get_by_text('Request changes',exact=True).click()
    p.get_by_text('Describe what needs to change.').wait_for()
    p.locator('textarea').fill('Update the logo')
    p.get_by_text('Request changes',exact=True).click()
    p.get_by_text('Changes requested.',exact=False).wait_for()
    approved=True
    p.goto(link)
    p.reload()
    p.locator('[name=person]').fill('Reviewer')
    p.locator('[name=release]').check()
    p.get_by_text('Approve artwork',exact=True).click()
    p.get_by_text('Artwork approved.',exact=False).wait_for()
    assert not errors,errors
    print(w,'passed');p.close()
 b.close()
