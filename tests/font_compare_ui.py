"""Exercise comparisons with a generated reference and an isolated template builder."""
from pathlib import Path
import fitz
import json
import sys
sys.path.insert(0,str(Path.cwd()))
from renderer import engine,typefaces
exec(Path('tests/smart_import.py').read_text().split('with sync_playwright()')[0])

def check(fields):
    # Reference artwork uses Times Bold. No original customer font or PDF required.
    with fitz.open() as doc:
        page=doc.new_page(width=1728,height=432)
        page.insert_text((551,170),'AGENT NAME',fontname='tibo',fontsize=122)
        image=typefaces.comparison(page,fitz.Rect(540,45,1480,190),'AGENT NAME',
                                   fields[1]['style_metadata']['source_font'])
    assert image
    current=fields[1]['style_metadata']['font_id']
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
        for width in (390,1440):
            p=browser.new_page(viewport=dict(width=width,height=900))
            p.route('**/*',serve)
            p.set_default_timeout(3500)
            p.goto('https://ditto.test/app.html')
            p.evaluate(mock,[])
            p.evaluate("""([fields,guide,current])=>{
              Object.assign(workflow,{template:{name:'Rider',status:'testing'},step:3,
                fields,fonts:[{id:current,name:current},...guide.options.map(f=>({id:f.id,name:f.id}))],
                report:{},testPreview:'old',fontGuides:[guide]});
              paintWorkflow=()=>content.innerHTML=originalFontNotes();paintWorkflow();
            }""",[fields,image,current])
            assert p.locator('.font-guide').count()==1
            assert p.locator('.face-compare img').count()==2
            assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
            assert p.evaluate('workflow.fields')==fields
            assert p.locator('.face-compare img').evaluate_all('(els)=>els.every(e=>e.naturalWidth>0)')
            choice=next(i for i,item in enumerate(image['options']) if item['id']!=current)
            p.select_option('[data-compare-face]',str(choice))
            assert p.evaluate('workflow.fields')==fields
            p.click('[data-use-guide]')
            after=p.evaluate('workflow.fields')
            assert after[0]==fields[0]
            assert all(f['style_metadata']['font_id']==image['options'][choice]['id'] for f in after[1:])
            assert p.evaluate('workflow.dirty && workflow.step===2 && !workflow.testPreview && !workflow.report')
            print(width,'paired previews, group approval, image preservation and retest passed')
            p.close()
        browser.close()

if __name__=='__main__':
    fields=[dict(label='Photo',style_metadata=dict(box_kind='image'))]
    fields.extend(dict(label=label,style_metadata=dict(box_kind='text',font_id='prior',
                  source_font='Times-Bold',font_match='selected')) for label in ('Name','Phone'))
    check(fields)
