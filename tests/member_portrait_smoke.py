"""Two independent browsers, one simulated private portrait store. Run from repository root."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
from test_member_gallery import design, member_art, unb64

rows = {}

def db(op, val, filters):
    row = val if op=='insert' else filters
    key = (row['organization_id'],row['user_id'])
    old = rows.get(key)
    if op=='read':
        return dict(data=old)
    if op=='insert' and old or op in ['update','remove'] and (not old or old['revision']!=filters['revision']):
        return dict(error=True)
    if op=='remove':
        return dict(data=rows.pop(key))
    rows[key]={**(old or {}),**val}
    return dict(data=rows[key])

def member(browser, width):
    page=browser.new_page(viewport={'width':width,'height':844})
    page.expose_function('photoDb',db)
    page.route('**/*',lambda r:r.fulfill(body='<main id="content"></main>',content_type='text/html'))
    page.goto('https://ditto.test/')
    page.add_script_tag(content="""
      const content=document.querySelector('main'), galleryCache=new Map(), html=s=>s;
      const state={userId:'agent',organization:{id:'northline'}};
      const sb={from(table){
        if(table!=='member_portraits')throw Error(table);
        let op='read',value,filters={};
        const q={select(){return q},eq(k,v){filters[k]=v;return q},insert(v){op='insert';value=v;return q},
          update(v){op='update';value=v;return q},delete(){op='remove';return q},
          single(){return window.photoDb(op,value,filters)},maybeSingle(){return q.single()}};
        return q;
      }};
    """)
    page.add_script_tag(path='assets/member-portrait.js')
    page.evaluate("content.innerHTML=portraitPanel(); syncPortrait()")
    return page

def test_sync():
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
        desktop=member(browser,1440)
        png=unb64(member_art(design(),{'full_name':'Test Agent'})['preview'])
        desktop.set_input_files('#memberPhoto',dict(name='sample.png',mimeType='image/png',buffer=png))
        desktop.wait_for_selector('[data-photo=remove]',timeout=3500)
        phone=member(browser,390)
        assert phone.evaluate('memberPortrait()')==desktop.evaluate('memberPortrait()')
        phone.click('[data-photo=remove]')
        phone.wait_for_function("memberPortrait()===''")
        desktop.evaluate('syncPortrait()')
        assert not desktop.evaluate('memberPortrait()')
        desktop.evaluate("localStorage.setItem(photoKey(),'old');syncPortrait()")
        assert desktop.is_visible('[data-photo=sync]') and not rows
        desktop.evaluate("state.organization.id='other';syncPortrait()")
        assert not desktop.evaluate('memberPortrait()')
        browser.close()

if __name__=='__main__':test_sync()
