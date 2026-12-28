from pathlib import Path
import unittest
from unittest.mock import patch

import fitz
from renderer import visual, engine
from test_auto_fields import card

DATA = next((str(p.parent) for p in [Path('/tmp/ditto-ocr/eng.traineddata'),
            Path('/usr/share/tesseract-ocr/5/tessdata/eng.traineddata')] if p.exists()), None)


class VisualTests(unittest.TestCase):
    def test_page_and_model_validation(self):
        with self.assertRaises(engine.TemplateError):
            visual.inspect(card('Avery Parker'), 1)
        with patch('renderer.visual.language', side_effect=OSError):
            result = visual.inspect(card('Avery Parker'), 0)
            self.assertIn('unavailable',result['warning'])
            self.assertTrue(result['preview'])

    @unittest.skipUnless(DATA, 'Needs the English Tesseract model')
    @patch('renderer.visual.language', return_value=DATA)
    def test_scan_and_outlines(self, _):
        master = card('Avery Parker','Sales Manager','avery@example.com','612-555-1234')
        with engine.document(master) as src:
            self.assertFalse(visual.inspect(master,0)['lines'])
            for kind in ['outlined','raster']:
                with self.subTest(kind=kind), fitz.open() as doc:
                    page = doc.new_page(width=420,height=300)
                    if kind=='outlined':
                        svg = src[0].get_svg_image(text_as_path=True)
                        with fitz.open(stream=svg.encode(),filetype='svg') as vector:
                            pdf = vector.convert_to_pdf()
                    else:
                        page.insert_image(page.rect,stream=src[0].get_pixmap(matrix=fitz.Matrix(3,3)).tobytes())
                        pdf = doc.tobytes()
                    with engine.document(pdf) as flat:
                        self.assertFalse(flat[0].get_text())
                    data = visual.inspect(pdf,0)
                    self.assertTrue(any('Email' in row['labels'] for row in data['lines']),data['lines'])
                    self.assertTrue(any('Full Name' in row['labels'] for row in data['lines']))
                    self.assertTrue(any(row['font'] for row in data['lines']))

    def test_scan_requires_manager(self):
        from uuid import uuid4
        from fastapi.testclient import TestClient
        from api.template import app
        uid = str(uuid4())
        with patch('api.template.Backend') as backend:
            db = backend.return_value
            db.request.return_value.json.return_value = {'id':uid}
            db.rows.side_effect = lambda table,**kwargs: {
                'templates':[{'organization_id':uid}], 'profiles':[],
                'organization_members':[{'role':'member'}]
            }[table]
            r = TestClient(app).post('/api/template',json=dict(action='visual_scan',template_id=uid))
            self.assertEqual(r.status_code,403)
            db.file.assert_not_called()
