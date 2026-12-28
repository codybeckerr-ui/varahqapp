import unittest
import fitz
from renderer import auto_fields,engine,compiler_v2,contact_panel


class ContactTests(unittest.TestCase):
    def test_keep_phone_and_email_separate(self):
        with fitz.open() as doc:
            p=doc.new_page()
            p.insert_text((20,50),'763.555.0123',fontsize=20)
            p.insert_text((20,73),'hello@example.com',fontsize=18)
            p.insert_text((20,130),'75 W. 5TH ST. #310, ST. PAUL, MN 55102')
            pdf=doc.tobytes()
        data=engine.detect(pdf)
        auto_fields.suggest(pdf,data,quick=True)
        f={x['variable_name']:x for x in data['fields']}
        self.assertTrue({'PHONE','EMAIL','ADDRESS'}<=set(f))
        self.assertTrue(f['ADDRESS']['style_metadata']['source_text'].endswith('55102'))
        self.assertLessEqual(f['PHONE']['height']+f['PHONE']['y'],f['EMAIL']['y']+.01)

    def test_caption_uses_given_name_only(self):
        with fitz.open() as doc:
            page=doc.new_page()
            page.draw_rect(page.rect,fill=(0,.2,.5))
            contact_panel.caption(page,[30,40,100,70],'Dana Li')
            self.assertEqual(page.get_text().strip(),'Dana')

    def test_overlap_without_verified_link_fails(self):
        f=dict(label='Name',page_number=1,x=20,y=20,width=50,height=50,variable_name='FULL_NAME',style_metadata={},data_source='user.full_name',required=True,user_editable=True)
        with self.assertRaisesRegex(engine.TemplateError,'overlaps'):
            compiler_v2._check_fields([f,dict(f,variable_name='PHOTO',style_metadata={'panel_owner':'quick-1-1'})])
