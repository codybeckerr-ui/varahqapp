import unittest
import fitz
from renderer import compiler_v2,engine,text_fit
from tests.test_smart_overlap import box,FONTS


class TestTextFit(unittest.TestCase):
    def setUp(self):
        self.doc=fitz.open()
        self.addCleanup(self.doc.close)
        self.page=self.doc.new_page(width=1728,height=432)
        self.page.insert_text((518,340),'(xxx) xxx-xxxx',fontsize=178,fontname='tibo',
                              morph=(fitz.Point(518,340),fitz.Matrix(.934,1)))
        self.r=fitz.Rect(self.page.get_bboxlog()[0][1])
        self.f=box('PHONE',530,replace_text=True)
        self.f.update(y=204,width=1012,height=168,font_size=168)
        self.f['style_metadata']['source_size']=self.page.get_text('dict')['blocks'][0]['lines'][0]['spans'][0]['size']

    def test_rider(self):
        photo=box('PHOTO',59,'image',white_back=True)
        photo.update(y=57,width=309,height=315)
        fields=[self.f,photo]
        pdf=self.doc.tobytes()
        compiled,notes=compiler_v2.compile_template(pdf,fields,FONTS)
        corrected=compiled['fields'][0]
        self.assertTrue(compiler_v2._area(corrected).contains(self.r))
        self.assertEqual(corrected['font_size'],self.f['style_metadata']['source_size'])
        self.assertEqual(compiled['fields'][1]['x'],59)
        self.assertEqual(self.f['x'],530)
        self.assertTrue(notes)
        self.assertEqual(text_fit.adjust(self.doc,fields),[0])
        self.assertEqual(text_fit.adjust(self.doc,fields),[])

    def test_grouped_art_recovery(self):
        from unittest.mock import patch
        with patch('renderer.text_fit.measure',return_value=None):
            result,notes=compiler_v2.compile_template(self.doc.tobytes(),[self.f],FONTS)
        self.assertTrue(any('adjusted the edges' in note for note in notes))
        self.assertLess(result['fields'][0]['x'],530)
        self.assertGreater(result['fields'][0]['width'],1012)

    def test_override(self):
        self.f['style_metadata']['size_override']=True
        text_fit.adjust(self.doc,[self.f])
        self.assertEqual(self.f['font_size'],168)

    def test_protect_other_fields(self):
        other=box('PHOTO',460,'image')
        other.update(width=70,y=220,height=140)
        self.assertEqual(text_fit.adjust(self.doc,[other,self.f]),[])
        self.f['style_metadata']['auto_fit']=False
        self.assertEqual(text_fit.adjust(self.doc,[self.f]),[])
        with self.assertRaisesRegex(engine.TemplateError,'outside the placeholders'):
            compiler_v2.compile_template(self.doc.tobytes(),[self.f],FONTS)

    def test_large_gap_and_multiline(self):
        self.f['x']=625
        self.f['width']=900
        self.assertEqual(text_fit.adjust(self.doc,[self.f]),[])
        self.page.insert_text((800,242),'Fixed',fontsize=14)
        self.assertEqual(text_fit.adjust(self.doc,[self.f]),[])

    def test_fractional_size_and_shrink(self):
        page=self.doc.new_page()
        page.insert_text((60,70),'My name',fontsize=18.75)
        r=fitz.Rect(page.get_bboxlog()[0][1])
        f=box('NAME',r.x0+1,replace_text=True,auto_size=True)
        f.update(y=r.y0,width=r.width-2,height=r.height,page_number=2)
        result=compiler_v2.check(self.doc.tobytes(),[f],FONTS,None,{'NAME':'Jo'},{},1)
        self.assertEqual(result['fit'][0]['font_size'],18.75)
        result=compiler_v2.check(self.doc.tobytes(),[f],FONTS,None,{'NAME':'Anya Young'},{},1)
        self.assertLess(result['fit'][0]['font_size'],18.75)

