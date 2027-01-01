"""Local builder check with a small selection around 178 pt PDF text."""
from pathlib import Path
exec(Path('tests/smart_import.py').read_text().split('with sync_playwright()')[0])
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
 for width in (1440,390):
    p=b.new_page(viewport=dict(width=width,height=900))
    p.route('**/*',serve)
    p.set_default_timeout(4000)
    p.goto('https://ditto.test/app.html')
    p.evaluate(mock,[])
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.evaluate("""()=>{
      Object.assign(workflow,{template:{id:'test',status:'draft'},fields:[],choices:[],fonts:[],page:0,
        pages:[{width:1728,height:432}],values:{},step:1});
      templateRequest=async()=>({kind:'text',font_id:'OpenSans-Regular',font:'Open Sans',
        font_match:'exact',size:178,text:'(xxx) xxx-xxxx',fit_box:[522,204,1565,372]});
      goGuide=()=>{};
      editVariableBox(null,'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+cXioAAAAASUVORK5CYII=')
    }""")
    p.get_by_text('Enter exact position and size in points').click()
    for key,v in [('x',530),('y',204),('width',1012),('height',168)]:
        el=p.locator(f'[data-size="{key}"]')
        el.fill(str(v));el.press('Tab')
    p.locator('#foundFace').wait_for()
    assert p.input_value('#boxLabel')=='Phone'
    p.click('#saveBox')
    f=p.evaluate('workflow.fields[0]')
    assert f['x']==522 and f['width']==1043 and f['font_size']==178 and f['overflow_rule']=='shrink',f
    p.evaluate('''()=>{
      const f=workflow.fields[0];f.font_size=190;f.overflow_rule='wrap';
      workflow.fields.push({...f,label:'Headshot',style_metadata:{manual:true,box_kind:'image'}});
      workflow.values.PHOTO='unchanged';
      paintWorkflow=()=>{};content.innerHTML=fitTextControl();
    }''')
    p.click('[data-fit-lines]')
    assert p.evaluate("workflow.fields[0].font_size===178&&workflow.fields[0].overflow_rule==='shrink'&&workflow.fields[1].font_size===190&&workflow.values.PHOTO==='unchanged'")
    assert not errors,errors
    print(width,'automatic bounds, label and PDF font size passed')
    p.close()
 b.close()
