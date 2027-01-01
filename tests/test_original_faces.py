import unittest
from unittest.mock import patch
import fitz
from renderer import engine, pdf_fonts


class OriginalFaces(unittest.TestCase):
    def test_manual_fields_reuse_full_pdf_font(self):
        with fitz.open() as doc:
            page = doc.new_page()
            page.insert_font(fontname='Master', fontbuffer=engine.BUILTIN_FONTS['OpenSans-Regular'].read_bytes())
            page.insert_text((30,40),'Example',fontname='Master')
            master = doc.tobytes()
        meta = dict(manual=True, box_kind='text', source_font='OpenSans-Regular')
        field = dict(page_number=1, style_metadata=meta)
        pdf_fonts.assign(master, [field], [], False)
        self.assertTrue(meta['font_id'].startswith('pdf:'))
        self.assertIn(meta['font_id'], pdf_fonts.selected(master,[field]))

    @patch.object(pdf_fonts,'embedded',return_value=({},[],{}))
    def test_company_face_matches_style_only(self,_):
        def box(source,kind='text',fid=''):
            return dict(page_number=1,style_metadata=dict(manual=True,box_kind=kind,
                        source_font=source,font_id=fid))
        fields=[box('ABCDEF+UtopiaStd-BoldDisp'),box('UtopiaStd-BoldDisp'),box('UtopiaStd-Bold'),
                box('UtopiaStd-BoldDisp','image'),box('UtopiaStd-BoldDisp',fid='chosen')]
        pdf_fonts.assign(b'',fields,[dict(id='library:original',name='UtopiaStd-BoldDisp')],False)
        self.assertEqual([f['style_metadata']['font_id'] for f in fields],
                         ['library:original','library:original','','','chosen'])

    @patch('api.template.typefaces.library')
    @patch('api.template.organization_access',return_value={'manage_templates':True})
    @patch('api.template.Backend')
    def test_wrong_style_never_stored(self,backend,access,library):
        from api.template import app
        from fastapi.testclient import TestClient
        backend.return_value.request.return_value.json.return_value={'id':'test'}
        body=dict(action='font_add',organization_id='00000000-0000-0000-0000-000000000001',
                  licensed=True,original='OpenSans-Bold',font=engine.b64(engine.BUILTIN_FONTS['OpenSans-Regular'].read_bytes()))
        with TestClient(app) as client:
            result=client.post('/api/template',json=body)
            self.assertEqual(result.status_code,422)
            self.assertIn('same weight',result.json()['error'])
            library.assert_not_called()
            library.return_value='test'
            result=client.post('/api/template',json=dict(body,original='OpenSans-Regular'))
            self.assertEqual(result.status_code,200)
            self.assertEqual(result.json()['id'],'library:test')
