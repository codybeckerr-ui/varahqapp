import unittest
from copy import deepcopy
from unittest.mock import patch
from uuid import uuid4

import fitz
from fastapi.testclient import TestClient

from api.template import app
from renderer import engine, compiler_v2 as v2

FONT = 'OpenSans-Regular'
FONTS = {FONT: engine.BUILTIN_FONTS[FONT].read_bytes()}


def fixture(*lines):
    with fitz.open() as doc:
        for line in lines:
            page = doc.new_page(width=400, height=200)
            page.draw_rect((15, 15, 385, 185), fill=(.9, .9, 1))
            page.draw_circle((340, 120), 18, fill=(1, 0, 0))
            page.insert_font(fontname='OpenSans', fontbuffer=FONTS[FONT])
            page.insert_text((50, 50), line, fontname='OpenSans', fontsize=12)
            page.insert_text((50, 100), 'Fixed')
        master = doc.tobytes()
    fields = engine.detect(master)['fields']
    for field in fields:
        field['style_metadata']['font_id'] = FONT
    return master, fields


class CompilerTests(unittest.TestCase):
    def test_repeated_inline(self):
        master, fields = fixture('{{FULL_NAME}} / {{FULL_NAME}}')
        initial = deepcopy(fields)
        bundle, warnings = v2.compile_template(master, fields, FONTS)
        self.assertEqual(initial, fields)
        self.assertEqual(len({f['style_metadata']['occurrence_id'] for f in bundle['fields']}), 2)
        proof, _ = v2.render(bundle, {'FULL_NAME': 'Cody'})
        with engine.document(proof) as doc:
            text = doc[0].get_text()
            self.assertEqual(text.count('Cody'), 2)
            self.assertIn('/', text)
            self.assertIn('Fixed', text)
            self.assertNotIn('{', text)
            self.assertEqual(len(doc[0].get_drawings()), 2)

    def test_distinct_pages(self):
        master, fields = fixture('{{FULL_NAME}}', '{{FULL_NAME}}')
        result = v2.check(master, fields[::-1], FONTS, None, {'FULL_NAME': 'Cody'}, {}, 1)
        self.assertEqual((result['page'], result['occurrences']), (2, 2))
        fields[1]['required'] = not fields[0]['required']
        with self.assertRaisesRegex(engine.TemplateError, 'repeated'):
            v2.compile_template(master, fields, FONTS)

    def test_collisions(self):
        master, fields = fixture('{{FULL_NAME}} / {{EMAIL}}')
        fields[1]['x'] = fields[0]['x']
        with self.assertRaisesRegex(engine.TemplateError, 'overlaps'):
            v2.compile_template(master, fields, FONTS)
        master, fields = fixture('{{FULL_NAME}}')
        fields[0]['y'] = 90
        with self.assertRaisesRegex(engine.TemplateError, 'fixed text'):
            v2.compile_template(master, fields, FONTS)

    def test_original_controls_removal(self):
        master, fields = fixture('{{FULL_NAME}}')
        fields[0]['style_metadata']['source_bbox'] = [0, 0, 400, 200]
        bundle, _ = v2.compile_template(master, fields, FONTS)
        with engine.document(engine.unb64(bundle['master'])) as doc:
            self.assertIn('Fixed', doc[0].get_text())
            doc[0].draw_circle((300, 120), 12, fill=(0, 1, 0))
            with engine.document(master) as original:
                items, fixed = v2._read_page(original[0])
                with self.assertRaisesRegex(engine.TemplateError, 'artwork changed'):
                    v2._audit(original[0], doc[0], [s['box'] for s in items], fixed, fields)

    def test_incomplete_placeholder(self):
        master, fields = fixture("{{FULL_NAME}")
        with self.assertRaisesRegex(engine.TemplateError, "incomplete"):
            v2.compile_template(master, fields, FONTS)

    def test_legacy(self):
        master, fields = fixture('{{FULL_NAME}}')
        bundle = engine.compile_template(master, fields, FONTS)
        self.assertEqual(bundle['schema'], 1)
        self.assertTrue(engine.render(bundle, {'FULL_NAME': 'Cody'})[0].startswith(b'%PDF'))

    @patch('api.template.Backend')
    def test_read_only(self, backend):
        uid = str(uuid4())
        master, fields = fixture('{{FULL_NAME}}')
        db = backend.return_value
        db.request.return_value.json.return_value = {'id': uid}
        membership = {'role': 'admin'}
        db.rows.side_effect = lambda table, **kwargs: {
            'templates': [dict(id=uid, organization_id=uid, master_file_path=f'{uid}/{uid}/master.pdf',
                               revision=4, status='published')],
            'organization_members': [membership], 'template_fields': fields,
            'organization_fonts': [], 'profiles': []
        }[table]
        db.file.return_value = master
        client = TestClient(app)
        def check(revision):
            return client.post('/api/template', json=dict(template_id=uid, action='preview_v2',
                               revision=revision, values={'FULL_NAME': 'Cody'}))
        response = check(4)
        self.assertEqual(response.status_code, 200, response.text[:150])
        self.assertEqual(response.json()['compiler'], 2)
        self.assertIn(check(3).status_code, (400, 422))
        membership['role'] = 'member'
        self.assertEqual(check(4).status_code, 403)
        self.assertTrue(all(c.args == ('GET', '/auth/v1/user') for c in db.request.call_args_list))
        self.assertTrue(all(c[0] in ('request', 'rows', 'file', 'client.close') for c in db.method_calls))
