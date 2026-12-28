import unittest
import fitz
from renderer import engine, visual, compiler_v2


class BoxTests(unittest.TestCase):
    def setUp(self):
        with fitz.open() as doc:
            page=doc.new_page(width=300,height=180)
            for x in (10,10.2):
                page.insert_text((x,35),'Old Name')
            page.insert_text((180,35),'Keep me')
            pix=fitz.Pixmap(fitz.csRGB,fitz.IRect(0,0,48,48),False)
            pix.clear_with(180)
            page.insert_image(fitz.Rect(10,80,58,128),stream=pix.tobytes())
            pix.clear_with(30)
            self.value='data:image/png;base64,'+engine.b64(pix.tobytes())
            self.master=doc.tobytes()
        self.fonts={'OpenSans-Regular':engine.BUILTIN_FONTS['OpenSans-Regular'].read_bytes()}
        self.fields=[dict(variable_name='BOX_'+str(i),label=kind,field_type='text',data_source='custom',
            page_number=1,x=10,y=y,width=width,height=height,font_size=11,min_font_size=6,
            font_family='OpenSans-Regular',font_weight='Regular',text_color='#000000',alignment='left',
            overflow_rule='shrink',max_lines=1,required=True,user_editable=True,
            style_metadata=dict(manual=True,box_kind=kind,replace_text=kind=='text',font_id='OpenSans-Regular'))
            for i,(kind,y,width,height) in enumerate([('text',15,120,30),('image',80,48,48)])]

    def test_detection(self):
        self.assertEqual(visual.region(self.master,0,[5,14,112,46])['text'],'Old Name')
        self.assertEqual(visual.region(self.master,0,[9,80,58,128])['kind'],'image')
        self.assertEqual(visual.region(self.master,0,[200,100,240,120])['kind'],'empty')
        with self.assertRaises(engine.TemplateError):
            visual.region(self.master,0,[-1,1,50,50])

    def test_export(self):
        values=engine.resolve_values(self.fields,{'BOX_0':'New Name','BOX_1':self.value},{})
        for bundle in (engine.compile_template(self.master,self.fields,self.fonts),
                       compiler_v2.compile_template(self.master,self.fields,self.fonts)[0]):
            pdf,_=compiler_v2.render(bundle,values) if bundle['schema']==2 else engine.render(bundle,values)
            with engine.document(pdf) as doc:
                self.assertNotIn('Old Name',doc[0].get_text())
                self.assertIn('Keep me',doc[0].get_text())
                self.assertIn('New Name',doc[0].get_text())
                self.assertEqual(doc[0].get_pixmap().pixel(30,100),(30,30,30))
        compiler_v2.check(self.master,self.fields,self.fonts,None,values,{})

    def test_reject_invalid_image(self):
        with self.assertRaises(engine.TemplateError):
            engine.resolve_values(self.fields,{'BOX_0':'Test','BOX_1':'invalid'},{})
