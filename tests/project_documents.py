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
      const folders=['f1','f2','f3'].map(id=>({id,parent:null,name:id,files:[],documents:[]}));
      const proofs=[],storage=new Map();
      sb.storage.from=bucket=>{
        if(bucket!=='project-documents')throw Error('Wrong bucket');
        return {upload:async(path,file)=>{
          const [,folder,id,name]=path.split('/');
          folders.find(x=>x.id===folder).documents.push({id,file_path:path,original_filename:name,created_at:new Date()});
          storage.set(path,file);return {};
        },download:async path=>({data:storage.get(path)})}
      };
      const contacts=new Map();
      sb.rpc=async(fn,{action,args,op,details})=>{
        if(fn==='ditto_proof_contacts'){
          if(op==='save')contacts.set(details.email,{...details,saved:true});
          if(op==='remove')contacts.delete(details.email);
          return {data:{relationship:'r1',company:'ACME',contacts:[...contacts.values()]}};
        }
        if(fn==='ditto_project_clients')return {data:{clients:{r1:'ACME',r2:'Other'},links:{f1:'r1',f2:'r1',f3:'r2'}}};
        if(action==='publish'){
          if(args.asset||args.folder!=='f1'||!args.images[0].startsWith('data:image/jpeg'))throw Error('Wrong source');
          const file=folders[0].documents.find(x=>x.id===args.document);
          file.proof='proof';file.status='Awaiting review';file.version=1;
          proofs.push({project_title:'N # 204583 · Winnebago Postcards',id:'proof',document_folder:args.folder,version:1,token:crypto.randomUUID(),title:args.name,created:new Date(),expires:new Date(),filename:file.original_filename,status:file.status});
          window.preview=args.images;return {data:'proof'};
        }
        return {data:action==='options'?{projects:true,proofs:true}:action==='folders'?folders:action==='preview'?window.preview:action==='list'?proofs:[]};
      };
      await studio.load();applyRoleView();show('projects');
    }""")
    def click(action):p.click('[data-st="'+action+'"]')
    def submit():p.click('dialog button.st-primary')
    p.click('[data-st=folder][data-id=f1]')
    if p.locator('summary:has-text("Other file options")').count():p.click('summary:has-text("Other file options")')
    click('upload-doc')
    p.set_input_files('input[name=art]',dict(name='postcard.png',mimeType='image/png',buffer=p.screenshot(clip=dict(x=0,y=0,width=80,height=80))))
    submit()
    click('doc-proof')
    submit()
    p.wait_for_selector('.proof-mail input[name=to]')
    to=p.locator('.proof-mail input[name=to]')
    assert to.input_value()==''
    p.click('summary:text("Manage proof contacts")')
    to.fill('one@example.org')
    p.fill('[data-contact-name]','First')
    p.click('[data-save-contact]')
    p.wait_for_selector('[data-recipient] option[value="one@example.org"]',state='attached')
    p.click('.proof-mail [data-exit]')
    click('email')
    assert to.input_value()=='one@example.org'
    p.click('summary:text("Manage proof contacts")')
    to.fill('two@example.org')
    p.fill('[data-contact-name]','Second')
    p.click('[data-save-contact]')
    p.wait_for_selector('[data-recipient] option[value="two@example.org"]',state='attached')
    p.click('.proof-mail [data-exit]')
    click('email')
    assert to.input_value()==''
    p.select_option('[data-recipient]','two@example.org')
    assert to.input_value()=='two@example.org'
    assert p.locator('.proof-mail').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
    to.fill('manual@example.org')
    assert p.input_value('[data-recipient]')==''
    subject=p.locator('.proof-mail [name=subject]')
    expected='N # 204583 · Winnebago Postcards · Proof for approval'
    assert subject.input_value()==expected
    p.select_option('.proof-mail [name=kind]','reminder')
    assert subject.input_value()=='Reminder · '+expected
    subject.fill('Custom subject')
    p.fill('.proof-mail [name=message]','Keep my message')
    p.select_option('.proof-mail [name=kind]','review')
    assert subject.input_value()==expected
    p.select_option('.proof-mail [name=kind]','reminder')
    assert subject.input_value()=='Custom subject'
    assert p.input_value('.proof-mail [name=message]')=='Keep my message'
    p.select_option('[data-recipient]','two@example.org')
    p.click('summary:text("Manage proof contacts")')
    p.once('dialog',lambda d:d.accept())
    p.click('[data-remove-contact]')
    p.wait_for_selector('[data-recipient] option[value="two@example.org"]',state='detached')
    p.click('.proof-mail [data-exit]')
    click('email')
    assert subject.input_value()==expected
    p.click('.proof-mail [data-exit]')
    click('return-project')
    p.wait_for_selector('[data-st=doc-review]')
    assert 'Awaiting review' in p.inner_text('body')
    click('doc-review')
    p.wait_for_selector('[data-st=email]')
    click('return-project')
    p.wait_for_selector('[data-st=doc-review]')
    click('folder')
    p.click('[data-st=folder][data-id=f2]')
    click('reuse-doc')
    p.select_option('select[name=source]',index=1)
    submit()
    p.wait_for_selector('[data-st=doc-proof]')
    assert not p.locator('[data-st=doc-review]').count()
    click('folder')
    p.click('[data-st=folder][data-id=f3]')
    p.wait_for_selector('[data-st=upload-doc]',state='attached')
    assert not p.locator('[data-st=reuse-doc]').count()
    print(width,'passed')
    p.close()
 b.close()
