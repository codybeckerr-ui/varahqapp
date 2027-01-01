"""Local two-page sign, isolated storage and member workflow."""
from pathlib import Path
import fitz
exec(Path('tests/smart_import.py').read_text().split('with sync_playwright()')[0])
doc=fitz.open()
for text in ['SOLD','SOLD • reverse']:
 page=doc.new_page(width=1728,height=432)
 page.insert_text((90,300),text,fontsize=150)
pdf_bytes=doc.tobytes()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
 for width in (1440,390):
    p=b.new_page(viewport=dict(width=width,height=890),accept_downloads=True)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.route('**/*',serve);p.set_default_timeout(6500)
    p.goto('https://ditto.test/app.html')
    p.evaluate(mock,[])
    p.evaluate("""()=>{
      window.rows=[];window.files=new Map();window.actions=[];
      sb.storage={from:name=>({
        upload:async(path,file)=>{files.set(path,file);return {}},
        download:async path=>({data:files.get(path)})
      })};
      sb.from=()=>({insert:async t=>{rows.push({...t,revision:1});return {}},
        select(fields){this.columns=fields.split(',');return this},
        eq(){return this},async order(){
          return {data:rows.map(row=>Object.fromEntries(this.columns.map(key=>[key,row[key]])))}
        }});
      sb.rpc=async(fn,args)=>{
        actions.push(fn);
        if(fn==='set_download_template'){
         const t=rows.find(r=>r.id===args.p_id);t.status=args.p_publish?'published':'draft';t.download_only=args.p_publish;t.revision++;
        }
        return {data:[]}
      };
      templateRequest=async action=>{throw Error('Unexpected renderer request '+action)};
      show('templates')
    }""")
    assert p.input_value('#templateMode')=='editable'
    p.select_option('#templateMode','download')
    p.set_input_files('#templateFile',dict(name='Sold Rider.pdf',mimeType='application/pdf',buffer=pdf_bytes))
    p.click('#templateUploadButton')
    p.get_by_text('Page 1 of 2').wait_for()
    p.click('[data-next]')
    p.get_by_text('Page 2 of 2').wait_for()
    assert p.evaluate('rows[0].status')=='draft'
    p.click('[data-publish]')
    p.get_by_text('Published as a download-only PDF.').wait_for()
    p.evaluate("""()=>{state.isAdmin=false;state.actualIsAdmin=false;state.organization.organization_type='company';state.membership.role='member';applyRoleView();show('templates')}""")
    p.locator('[data-art-thumb] img').wait_for()
    assert not p.get_by_text('Personalize',exact=True).count()
    with p.expect_download() as dl:p.click('[data-fixed-get]')
    assert dl.value.path().read_bytes()==pdf_bytes
    p.click('[data-art-thumb]')
    p.locator('dialog canvas').wait_for()
    assert not p.locator('[data-publish],[data-revert]').count()
    p.click('[data-close]')
    p.evaluate("""async()=>{state.isAdmin=true;state.actualIsAdmin=true;rows[0].status='draft';rows[0].download_only=false;rows[0].production_spec={review:false,width:24,height:6,format:'pdf',kind:'print',bleed:0.25,safe:0.125};await loadTemplates();show('templates')}""")
    p.get_by_text('Use as download only',exact=True).click()
    p.locator('dialog canvas').wait_for()
    p.click('[data-close]')
    p.evaluate("""()=>{
      Object.assign(workflow,{template:state.templates[0],production:rows[0].production_spec,mode:'builder',step:1,advanced:false,fields:[],choices:[],pages:[{width:1728,height:432}],page:0});
      content.innerHTML=guidedView()
    }""")
    p.get_by_text('Use original PDF without personalization',exact=True).click()
    p.locator('dialog canvas').wait_for()
    assert len(p.evaluate('actions.filter(x=>x==="set_download_template")'))==1
    assert not errors,errors
    print(width,'upload, private preview, original bytes, member gallery and draft conversion passed')
    p.close()
 b.close()
