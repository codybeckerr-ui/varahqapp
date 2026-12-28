import unittest
import fitz
from renderer.auto_fields import suggest
from renderer.engine import detect


class QuickSetupTests(unittest.TestCase):
    def test_split_contact_block(self):
        with fitz.open() as doc:
            page = doc.new_page()
            for x,y,text in [(90,120,'Cell:'),(120,120,'612.555.0102'),
                             (120,100,'612.555.0101'),(90,60,'#100,'),
                             (90,80,'Minneapolis, MN 55401'),(90,40,'606 N Washington Ave')]:
                page.insert_text((x,y),text)
            master = doc.tobytes()
        original = detect(master)
        suggest(master,original)
        quick = detect(master)
        suggest(master,quick,quick=True)
        fields = {f['label']: f for f in quick['fields']}
        self.assertEqual(fields['Mobile phone']['data_source'],'user.phone')
        self.assertEqual(fields['Office phone']['data_source'],'custom')
        self.assertIn('Suite',fields)
        self.assertIn('City, state and ZIP',fields)
        self.assertTrue(all(f['style_metadata']['auto_id'].startswith('smart-') for f in original['fields']))
