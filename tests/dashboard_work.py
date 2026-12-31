"""Agency filing, with local data only."""
from pathlib import Path
exec(Path('tests/smart_import.py').read_text().split('with sync_playwright()')[0])
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
 for width in (1440,390):
    p=b.new_page(viewport=dict(width=width,height=900))
    p.route('**/*',serve)
    p.on('pageerror',lambda err:print(err))
    p.set_default_timeout(3500)
    p.goto('https://ditto.test/app.html')
    p.evaluate(mock,[])
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.evaluate("""async()=>{
      state.organization.specialty='Magazine Publishing';
      agencyWorkspace.loading=false;
      window.saved={layouts:[{name:'Production',shown:['notes','issues'],order:['notes','issues'],notes:'Keep this'}]};
      const folders=[{id:'jan',name:'January',parent:null,files:[],documents:[{id:'doc',original_filename:'Postcard.pdf',created_at:'2027-01-01'}]}];
      const issues=[{id:'jan',name:'January',title:'Guide',publication:'pub',deadline:'2027-01-02',pages:2,counts:{'Changes requested':1,'Awaiting review':1,Approved:1},missing:1},
        {id:'feb',name:'February',title:'Local',publication:'other',pages:5}];
      const items=['Changes requested','Awaiting review','Approved'].map((status,i)=>({id:'ad'+i,client:'c',publisher:'agency',clientName:'Acme',publisherName:'Demo',name:'Client ad '+i,info:{sourceIssue:'jan'},date:'2026-12-31',latest:true,proof:'p'+i,canReview:true,status,filename:'ad.png',version:1}));
      sb.rpc=async(fn,args)=>{
        if(fn==='dashboard_views'){if(args.config)saved=args.config;return {data:saved}}
        if(fn==='publication_desk')return {data:{issues,preferences:{jan:{print:'2027-01-05'}}}};
        if(fn==='ditto_project_clients')return {data:{clients:{r:'Client'},links:{jan:'r'},numbers:{jan:'120'},numberLabel:'N #'}};
        if(fn==='ditto_magazine')return {data:args.action==='board'?{issues:[{folder:'jan',publication:'pub'}],publications:[{id:'pub',name:'Guide'}],sizes:[],clients:[{id:'c',name:'Test client'}],bookings:[{id:'b',client:'c',size:{name:'Half'}}]}:[]};
        if(fn==='ditto_layout')return {data:{sequence:[],panels:[],shared:[],assets:[]}};
        if(fn==='ditto_media')return {data:{items,clients:[],publishers:[]}};
        if(fn==='ditto_workspace')return {data:args.action==='folders'?folders:args.action==='options'?{projects:true,proofs:true}:args.action==='list'?[{id:'p',version:1,title:'Sample',status:'Awaiting review',filename:'sample.pdf',created:'2027-01-01'}]:[]};
        return {data:null};
      };
      await studio.load();applyRoleView();show('home');
    }""")
    def home():p.evaluate("show('home')")
    def widget(k):return p.locator('[data-widget="'+k+'"]')
    assert p.locator('.dash-notes').inner_text()=='Keep this'
    p.click('[data-edit-dash]')
    p.fill('[data-find-widget]','print')
    p.click('[data-add=printDates]')
    p.fill('[data-find-widget]','')
    for k in ['reviews','changes','ready','layouts','missing','recentAds']:p.click('[data-add='+k+']')
    p.click('[data-drag=issues] [data-top]')
    p.select_option('[data-drag=issues] [data-limit-picker]','3')
    p.select_option('[data-scope-picker=issues]','pub')
    p.click('.save-home')
    assert p.evaluate('saved.layouts[0].order[0]')=='issues'
    assert p.evaluate('saved.layouts[0].limits.issues')==3
    assert widget('issues').locator('.dash-jump').count()==1
    assert 'February' not in widget('issues').inner_text()
    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
    for key,status in [('changes','Changes requested'),('reviews','Awaiting review'),('ready','Approved')]:
        widget(key).locator('.dash-jump').click()
        assert p.input_value('[aria-label="Approval status"]')==status
        assert p.locator('[data-ad-list] .st-row').count()==1
        home()
    widget('issues').locator('[data-task=missing]').click()
    p.get_by_text('Show all placements',exact=True).wait_for()
    home()
    widget('layouts').locator('.dash-jump').first.click()
    p.wait_for_selector('.issue-switch button[aria-pressed=true]:text("Layout")')
    home()
    widget('recentAds').locator('.dash-jump').first.click()
    p.wait_for_selector('.dash-focus')
    p.evaluate("""async()=>{
      state.organization.specialty='Printing';
      saved={layouts:[{name:'Jobs',shown:['jobs','jobFiles','reviews']}]};
      await studio.load();applyRoleView();show('home')
    }""")
    assert 'N # 120' in widget('jobs').inner_text()
    widget('jobFiles').locator('.dash-jump').click()
    p.wait_for_selector('.dash-focus [data-st=get-doc]')
    home()
    widget('reviews').locator('.dash-jump').click()
    p.wait_for_selector('[data-current-art]')
    assert not errors,errors
    print(width,'passed')
    p.close()
 b.close()
