import unittest
from unittest.mock import Mock
from fastapi import FastAPI
from fastapi.testclient import TestClient
from api.template import renderer_response
from renderer import engine


class FontDeliveryTests(unittest.TestCase):
    def test_embeddable_faces(self):
        for face in ['RobotoSlab-Light','OpenSauceOne-Medium','OpenSauceOne-MediumItalic','OpenSauceOne-LightItalic']:
            self.assertEqual(engine.validate_font(engine.BUILTIN_FONTS[face].read_bytes()),face)

    def test_truncated_name(self):
        page=Mock()
        page.get_fonts.return_value=[(1,'ttf','Type0','ABCDEF+OpenSauceOne-MediumItalic')]
        short='OpenSauceOne-MediumItali'
        self.assertEqual(engine.pdf_font_name(page,short),'OpenSauceOne-MediumItalic')
        page.get_fonts.return_value.append((2,'ttf','Type0','ABCDEF+OpenSauceOne-MediumItalicAlt'))
        self.assertEqual(engine.pdf_font_name(page,short),short)

    def test_large_json_roundtrip(self):
        payload={'bundle':{'master':'A'*5500000},'revision':4,'report':{'name':'García'}}
        app=FastAPI()
        @app.get('/')
        def endpoint():
            return renderer_response(payload)
        response=TestClient(app).get('/')
        self.assertEqual(response.json(),payload)
        self.assertNotIn('content-length',response.headers)
        self.assertIn('no-store',response.headers['cache-control'])
        self.assertEqual(renderer_response({'ok':True}),{'ok':True})
