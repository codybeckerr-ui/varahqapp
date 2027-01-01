"""Local tests. Neither an agency nor a mail service is contacted."""
from pathlib import Path
import fitz
exec(Path('tests/smart_import.py').read_text().split('with sync_playwright()')[0])
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
 for width in (1440,390):
    p=b.new_page(viewport=dict(width=width,height=900))
    p.route('**/*',serve)
    errors=[]
    p.on('pageerror',lambda err:(errors.append(err),print(err)))
    p.set_default_timeout(4000)
    p.goto('https://ditto.test/app.html')
    p.evaluate(mock,[])
    p.evaluate("""async()=>{
      window.jobs=[];window.up=[];window.config={};window.folders=[];
      sb.storage.from=bucket=>{
        if(bucket!=='project-documents')throw Error('Wrong bucket');
        return {upload:async(path,file)=>{
          const [,folder,id,name]=path.split('/');
          folders.find(x=>x.id===folder).documents.push({id,file_path:path,original_filename:name,created_at:new Date()});
          up.push(path);window.pdfFile=file;return {}
        },download:async()=>({data:window.pdfFile})}
      };
      const clients={a:'Hokr Painting',b:'Sample Hotel'};
      sb.rpc=async(fn,{action,args})=>{
        if(fn==='ditto_smart_projects'){
          const job=jobs.find(j=>j.id===args.folder);
          if(action==='settings')config=args;
          if(action==='create'){
            const id=crypto.randomUUID();
            jobs.push({...args,id});folders.push({id,name:args.name,parent:null,files:[],documents:[]});return {data:id};
          }
          if(action==='get')return {data:job};
          if(action==='edit')job.details=args.details;
          if(action==='learn')job.sample=args.sample;
          if(action==='forget')jobs.forEach(j=>delete j.sample);
          return {data:{clients,config,label:'N #',projects:jobs}};
        }
        if(fn==='ditto_project_clients')return {data:{clients,links:Object.fromEntries(jobs.map(j=>[j.id,j.client])),numberLabel:'N #'}};
        if(fn==='ditto_magazine')return {data:{issues:[],publications:[],sizes:[],bookings:[],clients:[]}};
        if(fn==='ditto_layout')return {data:{sequence:[],panels:[],shared:[],assets:[]}};
        if(fn==='publication_desk')return {data:{issues:[],preferences:{}}};
        return {data:action==='options'?{projects:true,proofs:true,jobs:true}:action==='folders'?folders:[]};
      };
      await studio.load();applyRoleView();show('projects');
    }""")
    def click(name):p.get_by_role('button',name=name,exact=True).first.click()
    def choose(files):
        click('New project');click('Import multiple projects')
        p.locator('.sp-dialog[open] input[type=file]').first.set_input_files(files)
    def field(name):return p.locator('.sp-dialog [name="'+name+'"]')
    def txt(name):return dict(name=name,mimeType='text/plain',buffer=b'Qty: 500')
    try:
        doc=fitz.open();doc.new_page(width=432,height=288).insert_text((18,24),'Hokr Painting\nQuantity: 500\nDue: 02/15/2027\nStock: Gloss')
        choose([dict(name='N123456_Hokr_Painting_Postcards_front.pdf',mimeType='application/pdf',buffer=doc.tobytes()),txt('N123456_back.txt')])
        assert field('number').input_value()=='123456'
        assert field('client').input_value()=='a'
        assert field('field:Deadline').input_value()=='2027-02-15'
        assert field('field:Dimensions').input_value()=='6 × 4 in'
        assert field('field:Quantity').input_value()=='500'
        assert p.locator('.sp-dialog').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        field('field:Material').fill('Silk')
        click('Create project')
        p.locator('[data-sp=edit]').wait_for()
        assert p.evaluate('jobs.length===1 && up.length===2')
        click('Edit details');field('Status').select_option('In progress');click('Save details')
        p.locator('[data-smart-meta]').get_by_text('In progress',exact=False).wait_for()
        click('← Back');choose(txt('N123456_update.txt'))
        click('Add to project')
        p.locator('[data-sp=edit]').wait_for()
        assert p.evaluate('jobs.length===1 && up.length===3')
        click('← Back');choose(txt('N998877_Hokr_Painting_Postcards.txt'))
        assert field('field:Material').input_value()=='Silk'
        click('Close');click('New project');click('Import multiple projects');click('Preferences')
        field('mode').select_option('Automatic');p.locator('.sp-dialog summary').click();field('custom').fill('Paper code');click('Save preferences')
        p.get_by_text('Preferences saved',exact=True).wait_for()
        p.locator('.sp-dialog[open] input[type=file]').first.set_input_files(txt('N10029_Sample_Hotel_Flyers.txt'))
        p.locator('[data-sp=edit]').wait_for()
        assert p.evaluate('jobs.length===2 && up.length===4')
        click('← Back');choose([txt('N234_unknown.txt'),txt('N235_unknown.txt')])
        field('field:Paper code').wait_for()
        assert '2 groups' in p.locator('.sp-dialog').inner_text()
        click('Close')
        # One project stays together despite multiple numbers or automatic settings.
        click('New project')
        p.locator('.sp-dialog[open] input[type=file]').first.set_input_files(txt('N44221_Sample_Hotel_Postcards.txt'))
        assert field('number').input_value()=='44221'
        assert field('client').input_value()=='b'
        assert p.evaluate('jobs.length===2 && up.length===4')
        field('name').fill('Winter postcards')
        p.locator('.sp-dialog[open] input[type=file]').first.set_input_files([txt('PO1234.txt'),txt('Extras.txt')])
        p.get_by_text('3 files · One project').wait_for()
        assert field('name').input_value()=='Winter postcards' and field('number').input_value()==''
        assert p.locator('[data-split],[data-proof]').count()==0
        click('Remove Extras.txt')
        p.get_by_text('2 files · One project').wait_for()
        field('number').fill('44221')
        assert p.locator('.sp-dialog').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        click('Create project')
        p.locator('[data-sp=edit]').wait_for()
        assert p.evaluate('jobs.length===3 && up.length===6 && up[4].split("/")[1]===up[5].split("/")[1]')
        click('Add files')
        p.locator('.sp-dialog[open] input[type=file]').first.set_input_files(txt('N123456_reprint.txt'))
        assert field('target').is_disabled()
        p.locator('.sp-dialog input[type=checkbox][required]').check()
        click('Add to project')
        p.locator('[data-sp=edit]').wait_for()
        assert p.evaluate('jobs.length===3 && up.length===7 && up[6].split("/")[1]===jobs[2].id')
        click('← Back')
        click('New project')
        ticket=fitz.open()
        ticket.new_page().insert_text((18,35),'Work Order N987654\nSample Hotel\nQuantity: 100')
        p.locator('.sp-dialog[open] input[type=file]').first.set_input_files([txt('N987654_Postcards.txt')|{'buffer':b'Artwork'},dict(name='work-order.pdf',mimeType='application/pdf',buffer=ticket.tobytes())])
        assert field('number').input_value()=='987654'
        assert field('field:Quantity').input_value()=='100'
        assert not p.locator('dialog[open] [data-proof]').count()
        assert 'Internal documents excluded' in p.locator('dialog[open]').inner_text()
        assert field('client').input_value()=='b'
        assert p.evaluate('jobs.length===3 && up.length===7')
        click('Close')
        p.evaluate("""async()=>{state.organization.specialty='Magazine Publishing';await studio.load();applyRoleView();show('jobs')}""")
        choose(txt('Ticket_555.txt'))
        field('name').fill('Agency job');click('Create project')
        p.locator('[data-sp=edit]').wait_for()
        assert not p.locator('[data-magazine]').count()
        click('← Back')
        p.locator('[data-sp-zone]').first.evaluate('''el=>{
          const transfer=new DataTransfer();transfer.items.add(new File(['Qty: 24'],'N991_Drop.txt',{type:'text/plain'}));
          el.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer}));
        }''')
        assert field('number').input_value()=='991'
        click('Close')
        choose(dict(name='Proof.png',mimeType='image/png',buffer=p.screenshot(clip=dict(x=0,y=0,width=120,height=120))))
        click('Save & review proof')
        p.locator('dialog [data-images] img').first.wait_for()
        click('Close')
        assert not errors,errors
        print(width,'passed')
    except:
        print(p.locator('body').inner_text()[-1100:]);raise
    p.close()
 b.close()
