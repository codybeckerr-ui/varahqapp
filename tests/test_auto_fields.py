import unittest
from unittest.mock import patch
from uuid import uuid4

import fitz
from fastapi.testclient import TestClient
from api.template import app
from renderer import engine, compiler_v2
from renderer.auto_fields import suggest

FONT = 'OpenSans-Regular'
FONTS = {FONT: engine.BUILTIN_FONTS[FONT].read_bytes()}


def card(*lines):
    with fitz.open() as doc:
        page = doc.new_page(width=420, height=300)
        page.insert_font(fontname='OpenSans', fontbuffer=FONTS[FONT])
        for i, line in enumerate(lines):
            page.insert_text((30, 30+i*25), line, fontsize=12, fontname='OpenSans')
        return doc.tobytes()


def detect(pdf):
    data = engine.detect(pdf)
    suggest(pdf, data)
    return data


class AutoFields(unittest.TestCase):
    def test_card(self):
        pdf = card('Summit Realty','Avery Parker','Agent','avery@example.com',
                   'Office: (612) 555-1234','www.example.com','123 Main St',
                   'avery@example.com','612-555-4321')
        fields = detect(pdf)['fields']
        self.assertEqual([f['variable_name'] for f in fields],
                         ['FULL_NAME','TITLE','EMAIL','PHONE','WEBSITE','ADDRESS','EMAIL','PHONE_2'])
        keep = [f for f in fields if f['variable_name']=='EMAIL']
        for f in keep:
            f['style_metadata']['source_bbox'] = [0,0,420,300]
        bundle, _ = compiler_v2.compile_template(pdf, keep, FONTS)
        proof, _ = compiler_v2.render(bundle, {'EMAIL':'new@test.com'})
        with engine.document(proof) as doc:
            text = doc[0].get_text()
            self.assertEqual(text.count('new@test.com'), 2)
            self.assertNotIn('avery@', text)
            self.assertIn('Avery Parker', text)
            self.assertIn('Office:', text)
        keep[0]['style_metadata']['auto_id'] = 'fake'
        with self.assertRaises(engine.TemplateError):
            compiler_v2.compile_template(pdf, keep, FONTS)

    def test_mixed(self):
        pdf = card('{{FULL_NAME}}','Price: $555,000','Email: a@example.com')
        fields = detect(pdf)['fields']
        self.assertEqual([f['variable_name'] for f in fields], ['FULL_NAME','PRICE','EMAIL'])
        compiler_v2.check(pdf, fields, FONTS, None,
                          dict(FULL_NAME='A',PRICE='$450',EMAIL='b@test.co'), {})

    def test_blank(self):
        self.assertIn('selectable', detect(card())['warnings'][0])

    @patch('api.template.list_fonts', return_value=[])
    @patch('api.template.Backend')
    def test_upload_and_compile(self, backend, _):
        uid = str(uuid4())
        pdf = card('Name: Avery Parker','avery@example.com')
        db = backend.return_value
        db.request.return_value.json.return_value = {'id': uid}
        saved = []
        db.rows.side_effect = lambda table, **kwargs: {
            'templates': [dict(id=uid, organization_id=uid, master_file_path=f'{uid}/{uid}/master.pdf',
                               revision=1, status='draft')],
            'organization_members': [{'role':'admin'}], 'template_fields': saved,
            'organization_fonts': [], 'profiles': []
        }[table]
        db.file.return_value = pdf
        client = TestClient(app)
        def post(action, **args):
            r = client.post('/api/template', json=dict(template_id=uid, action=action, revision=1, **args))
            self.assertEqual(r.status_code, 200, r.text[:120])
            return r.json()
        self.assertFalse(post('inspect')['fields'])
        saved.extend(post('inspect',scan_upload=True)['fields'])
        self.assertEqual(len(saved),2)
        saved.pop()
        self.assertEqual(len(post('inspect',scan_upload=True)['fields']),1)
        result = post('compile', values={'FULL_NAME':'Cody'})
        with engine.document(engine.unb64(result['pdf'])) as out:
            text = out[0].get_text()
            self.assertIn('Name:',text)
            self.assertIn('Cody',text)
            self.assertNotIn('Avery',text)
            self.assertIn('avery@example.com',text)
