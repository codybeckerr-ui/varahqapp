import base64
import json
from pathlib import Path
import unittest
import fitz
from renderer.engine import BUILTIN_FONTS, compile_template, render, detect, validate_fields

class NorthlineTest(unittest.TestCase):
    def test_demo(self):
        kit = json.loads(Path('assets/northline-designs.json').read_text())
        self.assertEqual(len({x['id'] for x in kit['templates'] + kit['files']}), 8)
        fonts = {k:v.read_bytes() for k,v in BUILTIN_FONTS.items()}
        for x in kit['templates']:
            with self.subTest(design=x['name']):
                master = base64.b64decode(x['pdf'])
                validate_fields(x['fields'], detect(master)['pages'])
                bundle = compile_template(master,x['fields'],fonts)
                pdf,_ = render(bundle,x['values'],'pdf')
                doc = fitz.open(stream=pdf,filetype='pdf')
                content = ' '.join(p.get_text() for p in doc)
                self.assertNotIn('{{',content)
                for value in x['values'].values():
                    self.assertIn(value,content)
        for x in kit['files']:
            data = base64.b64decode(x['data'])
            self.assertTrue(data.startswith(b'%PDF') if x['category']=='guideline' else data.startswith(b'\x89PNG'))

