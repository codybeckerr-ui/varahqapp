"""Isolated builder UI with simulated local font permission and no external writes."""
from pathlib import Path
exec(Path('tests/smart_import.py').read_text().split('with sync_playwright()')[0])
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
    for width in (390,1440):
        p=browser.new_page(viewport=dict(width=width,height=900))
        p.route('**/*',serve)
        p.set_default_timeout(2500)
        p.goto('https://ditto.test/app.html')
        p.evaluate(mock,[])
        p.evaluate("""()=>{
          state.currentView='builder';
          Object.assign(workflow,{template:{status:'testing'},step:3,fonts:[{id:'fallback',name:'Liberation Serif Bold'}],
            fields:['Name','Phone','Photo','Title'].map((label,i)=>({label,style_metadata:{
              box_kind:i===2?'image':'text',font_id:'fallback',font_match:'selected',
              source_font:i===3?'UtopiaStd-Bold':'ABCDEF+UtopiaStd-BoldDisp'}}))});
          window.requests=[];window.allowed=false;
          window.queryLocalFonts=async ({postscriptNames})=>{
            requests.push(postscriptNames);
            if(!allowed)throw new DOMException('Denied','NotAllowedError');
            return [{postscriptName:'Other',blob:()=>{throw Error('Wrong font')}},
              {postscriptName:postscriptNames[0],blob:()=>new Blob(['test'])}];
          };
          templateRequest=async (action,args)=>{
            requests.push([action,args.original,args.organization_id]);
            return {id:'library:1',name:args.original,source:'organization'};
          };
          paintWorkflow=()=>content.innerHTML=originalFontNotes();paintWorkflow();
        }""")
        assert p.locator('[data-original-face]').count()==2
        p.click('[data-original-face="0"]')
        p.click('[data-installed]')
        assert p.evaluate('requests.length')==0
        p.check('dialog input[type=checkbox]')
        p.click('[data-installed]')
        assert 'declined' in p.inner_text('dialog [role=status]')
        p.evaluate('allowed=true')
        p.click('[data-installed]')
        p.wait_for_selector('dialog',state='detached')
        assert p.evaluate('requests')==[['UtopiaStd-BoldDisp']]*2+[['font_add','UtopiaStd-BoldDisp','agency']]
        assert p.evaluate('workflow.fields.map(f=>f.style_metadata.font_id)')==['library:1']*2+['fallback']*2
        assert p.evaluate('workflow.dirty && workflow.step===2 && !workflow.testPreview')
        assert p.locator('[data-original-face]').count()==1
        assert p.evaluate('''async()=>{
          const original='UtopiaStd-BoldDisp';
          const lookup=async names=>{
            window.queryLocalFonts=async options=>options?[]:names.map(postscriptName=>({postscriptName}));
            try{return (await installedOriginal(original)).postscriptName;}
            catch(e){return e.message.split(' ')[0];}
          };
          const wrong=['Utopia Std Bold','Utopia Pro Bold Display','Utopia Std Bold Display Italic',
                       'Utopia SemiBold Display','UtopiaStd-BoldCapt','OtherStd-BoldDisp'];
          const aliases=['Utopia Std Bold Display','Utopia Display Bold'];
          return [await lookup(wrong),await lookup([...wrong,aliases[0]]),await lookup(aliases),
                  await lookup([...aliases,'utopia std-bold disp'])];
        }''')==['No','Utopia Std Bold Display','Multiple','utopia std-bold disp']
        p.close()
    browser.close()
