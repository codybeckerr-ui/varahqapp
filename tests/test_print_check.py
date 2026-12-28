import unittest
import fitz
from renderer.print_check import inspect_export
from renderer.production import finish,settings,preflight
from renderer.engine import TemplateError


class PrintChecks(unittest.TestCase):
    def setUp(self):
        self.spec=settings(dict(kind='print',width=3.5,height=2,pages=1,bleed=.125,
            autoBleed=True,safe=.125,safeY=.125,dpi=300,color='Preserve'))
        self.doc=fitz.open()
        self.addCleanup(self.doc.close)
        self.page=self.doc.new_page(width=252,height=144)
        self.page.insert_text((22,65),'Test card')

    def check_pdf(self):
        return inspect_export(finish(self.doc,self.spec),self.spec,self.doc)

    def test_unembedded_and_marks(self):
        self.spec['marks']=True
        self.assertIn('not embedded',' '.join(self.check_pdf()['notes']))

    def test_resolution(self):
        for size in (1,16):
            pix=fitz.Pixmap(fitz.csRGB,fitz.IRect(0,0,size,size),False)
            pix.clear_with(20)
            self.page.insert_image(fitz.Rect(40,70,112,142),pixmap=pix)
            q=self.check_pdf()
            self.assertEqual(q['lowest'],None if size==1 else 16)
            self.assertEqual('blurry' in str(q),size==16)

    def test_missing_art(self):
        self.page.clean_contents()
        with fitz.open(stream=finish(self.doc,self.spec),filetype='pdf') as bad:
            bad[0].clean_contents()
            bad.update_stream(bad[0].get_contents()[0],b'')
            with self.assertRaisesRegex(TemplateError,'disappeared'):
                inspect_export(bad.tobytes(),self.spec,self.doc)

    def test_wrong_boxes(self):
        for attr in ('trimbox','bleedbox'):
            with fitz.open(stream=finish(self.doc,self.spec),filetype='pdf') as bad:
                getattr(bad[0],'set_'+attr)(fitz.Rect(12,12,220,120))
                with self.assertRaisesRegex(TemplateError,'does not match'):
                    inspect_export(bad.tobytes(),self.spec,self.doc)

    def test_safe_zone(self):
        self.page.insert_text((1,100),'Near edge')
        self.assertIn('close to the cut',str(self.check_pdf()))
        with self.assertRaisesRegex(TemplateError,'safe margins'):
            preflight(self.doc.tobytes(),self.spec,[dict(label='Name',page_number=1,x=1,y=10,width=10,height=20)])

    def test_missing_page(self):
        data=finish(self.doc,self.spec)
        with self.assertRaisesRegex(TemplateError,'missing pages'):
            inspect_export(data,dict(self.spec,pages=2),self.doc)
