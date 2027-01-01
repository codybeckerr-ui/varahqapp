from pathlib import Path
exec(Path('tests/smart_import.py').read_text().split('with sync_playwright()')[0])
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
 for w in (1440,390):
  p=b.new_page(viewport=dict(width=w,height=900));p.route('**/*',serve);p.set_default_timeout(2500)
  p.goto('https://ditto.test/app.html');p.evaluate(mock,[])
  assert p.evaluate("projectRules.title('Job -','N519388','Hokr Painting · N519388','Hokr Painting')")=='Job - N519388'
  assert p.evaluate("projectRules.compact('Job - N519388 · Hokr Painting · N519388')")=='Job - N519388 · Hokr Painting'
  assert p.evaluate("projectRules.mismatch('N516591','invoice-N516590.pdf')")=='N516590'
  assert not p.evaluate("projectRules.mismatch('N516591','invoice-N516591.pdf')")
  p.evaluate("""()=>{
  state.currentView='builder';workflow.template={status:'draft'};workflow.fonts=[{id:'company:abc',name:'Sample Sans',source:'organization'}]
  workflow.fields=['Name','Address','Email','Phone','Title'].map(label=>({label,variable_name:label,style_metadata:{source_key:'same',source_font:'Same font',suggestions:[{id:'company:abc',similarity:99}]}}))
  window.calls=[];templateRequest=async action=>{calls.push(action);return {image:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+cXioAAAAASUVORK5CYII=',fonts:[]}}
  paintWorkflow=()=>content.innerHTML=fontReviewPanel();paintWorkflow()
  }""")
  p.click('[data-font-review="0"]');p.check('#faceRemember');p.click('#applyFace')
  assert '1 in use' in p.inner_text('.face-panel summary')
  assert p.evaluate('workflow.fields.every(f=>f.style_metadata.font_id==="company:abc")')
  p.click('.face-panel summary')
  p.click('[data-font-review="1"]');p.click('#faceClose')
  p.reload();p.evaluate(mock,[])
  p.evaluate('''()=>{
    state.isAdmin=false;state.actualIsAdmin=false;state.organization.organization_type='company';state.membership.role='member';
    state.templates=state.allTemplates=[{id:'a',status:'published',name:'Card',library_category:'Print & Mail'}];
    templateRequest=async()=>({image:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+cXioAAAAASUVORK5CYII='});
    applyRoleView();show('templates')
  }''')
  p.locator('[data-art-thumb] img').wait_for()
  p.fill('[aria-label="Find a template"]','xyz')
  assert p.locator('.design-picker article').first.is_hidden()
  p.fill('[aria-label="Find a template"]','card')
  assert p.locator('.design-picker article').first.is_visible()
  for role in ['agency','publisher']:
   p.goto('https://ditto.test/demo.html?tour='+role)
   p.click('.btn[data-stage="1"]')
   if role=='publisher':p.locator('[data-up]').first.click()
   p.click('.btn[data-stage="2"]')
   if role=='agency':
    p.click('.btn[data-stage="3"]');p.click('[data-changes]');p.click('.btn[data-stage="1"]')
    p.click('.btn[data-stage="2"]');p.click('.btn[data-stage="3"]')
   p.click('[data-decision]')
   assert 'Approved' in p.inner_text('body')
   if role=='publisher':
    p.click('.btn[data-stage="3"]')
    assert 'No outstanding' in p.inner_text('body')
  print(w,'passed')
  p.close()
