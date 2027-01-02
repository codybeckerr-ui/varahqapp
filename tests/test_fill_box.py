import json
import unittest

import fitz

from renderer import engine


class FillBoxTests(unittest.TestCase):
    def setUp(self):
        with fitz.open() as doc:
            doc.new_page(width=450,height=160)
            master = engine.b64(doc.tobytes())
        self.field = dict(variable_name='NAME',label='Name',page_number=1,x=20,y=20,
                          width=400,height=100,alignment='center',text_color='#000000',
                          font_size=12,min_font_size=6,max_lines=1,overflow_rule='shrink',
                          style_metadata=dict(font_id='Test',fill_box=True,baseline_ratio=1))
        self.bundle = dict(schema=1,master=master,fields=[self.field],
                           fonts={'Test':engine.b64(engine.BUILTIN_FONTS['OpenSans-Regular'].read_bytes())})

    def draw(self, text, output='proof'):
        bundle = json.loads(json.dumps(self.bundle))
        data, fit = engine.render(bundle,{'NAME':text},output)
        with engine.document(data) as doc:
            pix = doc[0].get_pixmap(colorspace=fitz.csGRAY,alpha=True)
            pts = [i for i,b in enumerate(pix.samples[1::2]) if b>32]
            xs = [i%pix.width for i in pts]
            box = (min(xs),pts[0]//pix.width,max(xs)+1,pts[-1]//pix.width+1)
        return fit[0]['font_size'],box

    def test_scales_by_ink_and_matches_export(self):
        for text in ('Jo Li','Alexandria Montgomery','Ágyp'):
            size,(left,top,right,bottom) = self.draw(text)
            self.assertEqual((size,(left,top,right,bottom)),self.draw(text,'pdf'))
            self.assertGreater(size,12)
            self.assertTrue(20<=left<right<=420 and 20<=top<bottom<=120)
            self.assertTrue(right-left>=398 or bottom-top>=98)
            self.assertAlmostEqual((left+right)/2,220,delta=1)
            self.assertAlmostEqual((top+bottom)/2,70,delta=1)
        self.assertGreater(self.draw('Jo Li')[0],self.draw('Alexandria Montgomery')[0])

    def test_minimum_and_cap(self):
        self.field['min_font_size']=12
        with self.assertRaises(engine.TemplateError):
            self.draw('W'*90)
        self.field['height']=130
        self.assertEqual(self.draw('x')[0],200)

    def test_alignment_and_mixed_fonts(self):
        self.field['style_metadata']['surname_font']='Other'
        self.bundle['fonts']['Other']=engine.b64(engine.BUILTIN_FONTS['LiberationSerif-Bold'].read_bytes())
        self.field['alignment']='left'
        self.assertAlmostEqual(self.draw('Jo Li')[1][0],20,delta=1)
        self.field['alignment']='right'
        self.assertAlmostEqual(self.draw('Jo Li')[1][2],420,delta=1)

    def test_legacy_and_fixed_size(self):
        del self.field['style_metadata']['fill_box']
        self.assertEqual(self.draw('Jo Li')[0],12)
        self.field['style_metadata']['fill_box']=True
        for rule in ('reject','wrap'):
            self.field['overflow_rule']=rule
            self.assertEqual(self.draw('Jo Li')[0],12)
