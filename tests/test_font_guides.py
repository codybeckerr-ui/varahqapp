import copy
import unittest
from unittest.mock import patch
import fitz
from renderer import engine, typefaces
from tests.test_smart_overlap import box


class FontGuides(unittest.TestCase):
    def setUp(self):
        with fitz.open() as doc:
            page=doc.new_page(width=420,height=120)
            page.insert_text((12,40),'Agent Name',fontname='tibo',fontsize=18)
            self.pdf=doc.tobytes()
        self.name=box('NAME',10,source_font='Times-Bold',font_match='selected')
        self.fields=[self.name,copy.deepcopy(self.name),box('HEADSHOT',160,'image')]

    def test_one_pair_per_source_without_changing_saved_fields(self):
        before=copy.deepcopy(self.fields)
        guides=typefaces.font_guides(self.pdf,self.fields,{},False)
        self.assertEqual(len(guides),1)
        self.assertEqual(guides[0]['source'],'Times-Bold')
        for image in [guides[0]['original'],guides[0]['options'][0]['image']]:
            self.assertTrue(engine.unb64(image).startswith(b'\x89PNG'))
        self.assertEqual(self.fields,before)

    @patch('renderer.google_fonts.match_source_font',return_value={'id':'google:Example:700'})
    def test_exact_priority_and_approved_choices(self,online):
        guides=typefaces.font_guides(self.pdf,self.fields,{'Times-Bold':'library:1'},True)
        self.assertEqual(guides[0]['exact'],'library:1')
        online.assert_not_called()
        self.assertEqual(typefaces.font_guides(self.pdf,self.fields,{},True)[0]['exact'],'google:Example:700')
        online.assert_called_once()
        for f in self.fields:
            f['style_metadata']['font_match']='approved'
        self.assertFalse(typefaces.font_guides(self.pdf,self.fields,{},True))

    def test_side_by_side_review_uses_same_crop(self):
        result=typefaces.on_art(self.pdf,self.name,engine.BUILTIN_FONTS['OpenSans-Regular'].read_bytes(),'New Name')
        before,after=[fitz.Pixmap(engine.unb64(result[k])) for k in ('original','art')]
        self.assertEqual((before.width,before.height),(after.width,after.height))
        self.assertNotEqual(before.samples,after.samples)

    @patch('api.template.list_fonts', return_value=[])
    @patch('api.template.Backend')
    @patch('renderer.google_fonts.match_source_font', return_value=None)
    def test_inspect_existing_template_does_not_replace_saved_font(self,online,backend,catalog):
        from uuid import uuid4
        from api.template import app
        from fastapi.testclient import TestClient
        uid=str(uuid4())
        db=backend.return_value
        db.file.return_value=self.pdf
        db.request.return_value.json.return_value={'id':uid}
        db.rows.side_effect=lambda table,**kwargs:{
            'templates':[dict(id=uid,organization_id=uid,master_file_path=f'{uid}/{uid}/master.pdf',
                              status='testing',revision=1)],
            'profiles':[],'organization_members':[dict(role='admin')],'organization_fonts':[],
            'template_fields':self.fields,'template_compilations':[]
        }[table]
        response=TestClient(app).post('/api/template',json=dict(action='inspect',template_id=uid))
        self.assertEqual(response.status_code,200)
        data=response.json()
        self.assertEqual(len(data['fontGuides']),1)
        self.assertTrue(data['fontGuides'][0]['options'])
        self.assertEqual(data['fields'][0]['style_metadata']['font_id'],'OpenSans-Regular')
        self.assertNotIn('fontGuides',data['fields'][0]['style_metadata'])
