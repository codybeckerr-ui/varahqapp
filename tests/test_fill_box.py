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

    def test_legacy_phone_box_with_unusable_font_spacing(self):
        from renderer.compiler_v2 import _recover_legacy_fit
        meta = self.field['style_metadata']
        del meta['fill_box']
        meta.update(auto_id='quick-1-2',source_size=40,baseline_ratio=1.1)
        self.field.update(label='Phone',font_size=40,min_font_size=36,height=43,width=280)
        data = engine.unb64(self.bundle['fonts']['Test'])
        with self.assertRaisesRegex(engine.TemplateError,'too long'):
            self.draw('(612)555-0100')
        self.assertTrue(_recover_legacy_fit(self.field,data))
        for text in ('(612)555-0100','(612) 555-0100','612-555-0100','6125550100'):
            size,box = self.draw(text)
            self.assertGreaterEqual(size,36)
            self.assertTrue(20<=box[0]<box[2]<=300 and 20<=box[1]<box[3]<=63)
            self.assertEqual(self.draw(text,'pdf'),(size,box))
        with self.assertRaisesRegex(engine.TemplateError,'does not fit'):
            self.draw('8'*40)

    def test_legacy_recovery_respects_existing_choices(self):
        from renderer.compiler_v2 import _recover_legacy_fit
        data = engine.unb64(self.bundle['fonts']['Test'])
        meta = dict(auto_id='quick-1-2',source_size=12,baseline_ratio=1.1)
        self.assertFalse(_recover_legacy_fit(dict(self.field,style_metadata=meta),data))
        for override in (dict(fill_box=False),dict(size_override=True),dict(source_size=18),
                         dict(native_metrics=True),dict(box_kind='image')):
            field = dict(self.field,height=6,style_metadata={**meta,**override})
            self.assertFalse(_recover_legacy_fit(field,data))
        for rule in ('wrap','reject'):
            field = dict(self.field,height=6,style_metadata=meta,overflow_rule=rule)
            self.assertFalse(_recover_legacy_fit(field,data))
