"""Exercise the in-memory member demo with no external requests."""
import os
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

origin='https://ditto.test'
def serve(route):
    url=urlsplit(route.request.url)
    path=Path(url.path.lstrip('/'))
    if url.hostname=='ditto.test' and '..' not in path.parts and path.is_file():
        return route.fulfill(path=path)
    route.abort()

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
    for width,height in [(1440,900),(768,1024),(390,844)]:
        p=browser.new_page(viewport=dict(width=width,height=height))
        p.route('**/*',serve)
        p.set_default_timeout(4000)
        p.goto(origin+'/demo.html?view=agent')
        assert p.input_value('#role')=='agent'
        p.click('[data-favorite="1"]')
        p.click('[data-filter=saved]')
        assert p.locator('article:visible').count()==1
        p.click('[data-filter=recent]')
        assert p.locator('article:visible').count()==1
        p.click('#nav [data-go="My brand kit"]')
        p.fill('[name=name]','Test Agent')
        p.click('#demo-profile button')
        p.fill('#demo-find','just listed')
        p.click('.finder-open:visible')
        assert p.input_value('[name=name]')=='Test Agent'
        with p.expect_download() as download:
            p.click('#personalize .btn')
        assert download.value.path().read_bytes().startswith(b'\x89PNG')
        p.click('#nav [data-go="Templates"]')
        p.click('[data-kind="1"]')
        assert p.locator('article:visible').count()==3
        p.click('.finder-open[data-edit="0"]')
        p.click('#personalize .btn')
        assert p.locator('[data-approve]').count()==0
        p.select_option('#role','admin')
        p.click('[data-approve="0"]')
        p.select_option('#role','agent')
        assert p.is_visible('[data-approved="0"]')
        assert p.evaluate('document.documentElement.scrollWidth===innerWidth')
        print(width,'pass')
        p.close()
