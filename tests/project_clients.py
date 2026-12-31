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
    p.evaluate("""async()=>{
      agencyWorkspace.loading=false;
      agencyWorkspace.clients=[{id:'r1',client_organization_id:'c1',organizations:{id:'c1',name:'ACME'},access:{can_view:true},status:'active'}];
      const folders=[{id:'old',parent:null,name:'Internal',files:[]}],links={};
      sb.rpc=async(fn,{action,args})=>{
        if(fn==='ditto_project_clients'){
          if(action==='list')return {data:{clients:{r1:'ACME',r2:'Second'},links:{...links}}};
          const id=args.folder||'new';
          if(action==='create')folders.push({id,parent:null,name:args.name,files:[]});
          if(args.client)links[id]=args.client;else delete links[id];
          return {data:id};
        }
        if(action==='create_folder'){folders.push({id:'art',parent:args.folder,name:args.name,files:[]});return {data:'art'}}
        return {data:action==='options'?{projects:true}:action==='folders'?folders:null};
      };
      await studio.load();applyRoleView();show('clients');
    }""")
    p.click('[data-st=client-projects]')
    assert p.input_value('[data-client-filter]')=='r1'
    assert not p.locator('[data-st=folder]').count()
    p.click('[data-st=new-folder]')
    assert p.input_value('dialog select')=='r1'
    p.fill('dialog input[name=name]','Postcards')
    p.click('dialog button.st-primary')
    p.wait_for_selector('strong:text("Client · ACME")')
    p.click('[data-st=new-folder]')
    assert not p.locator('dialog select').count()
    p.fill('dialog input[name=name]','Artwork')
    p.click('dialog button.st-primary')
    p.wait_for_selector('p:text("ACME / Postcards / Artwork")')
    p.click('[data-st=folder]')
    for value,name in [('r2','Second'),('','No client')]:
        p.click('[data-st=link-client]')
        p.select_option('dialog select',value)
        p.click('dialog button.st-primary')
        p.wait_for_selector('strong:text("Client · '+name+'")')
    p.click('[data-st=folder][data-id=""]')
    assert p.input_value('[data-client-filter]')=='none'
    p.click('[data-st=folder][data-id=old]')
    p.click('[data-st=link-client]')
    p.select_option('dialog select','r1')
    p.click('dialog button.st-primary')
    p.wait_for_selector('strong:text("Client · ACME")')
    p.click('[data-st=folder][data-id=""]')
    assert p.input_value('[data-client-filter]')=='r1'
    assert p.locator('[data-st=folder]').count()==1
    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
    print(width,'passed')
    p.close()
 b.close()
