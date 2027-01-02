import unittest
import fitz
from renderer import auto_fields, engine, pdf_fonts


def rider(name='YOUR NAME', phone='(xxx) xxx-xxxx', avatar=True):
    with fitz.open() as doc:
        page = doc.new_page(width=720, height=180)
        page.insert_text((225,145), phone, fontsize=55)
        page.insert_text((225,80), name, fontsize=55)
        page.draw_rect((20,20,160,160),fill=(.9,)*3)
        if avatar:
            page.draw_oval((32,96,148,160),fill=(.6,)*3)
            page.draw_circle((90,70),36,fill=(.6,)*3)
        return doc.tobytes()


def fields(master):
    result = engine.detect(master)
    auto_fields.contact_placeholders(master,result)
    return result['fields']


class ContactPlaceholders(unittest.TestCase):
    def test_pair_and_avatar(self):
        master = rider()
        found = fields(master)
        self.assertEqual([f['variable_name'] for f in found],['FULL_NAME','PHONE','HEADSHOT'])
        self.assertLessEqual(found[0]['y']+found[0]['height'],found[1]['y'])
        engine.validate_fields(found,engine.detect(master)['pages'])
        with engine.document(master) as doc:
            engine.clear_box_text(doc,found)
            self.assertFalse(doc[0].get_text().strip())

    def test_no_inference_from_plain_square_or_slogan(self):
        self.assertEqual(len(fields(rider(avatar=False))),2)
        self.assertFalse(fields(rider(name='YOUR HOME')))
        self.assertFalse(fields(rider(phone='FOR SALE')))

    def test_optical_size_required(self):
        original = 'UtopiaStd-BoldDisp'
        self.assertEqual(pdf_fonts.face_key(original),pdf_fonts.face_key('Utopia Std Bold Display'))
        self.assertNotEqual(pdf_fonts.face_key(original),pdf_fonts.face_key('Utopia Bold'))
