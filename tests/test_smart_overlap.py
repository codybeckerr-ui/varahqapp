import unittest
import fitz
from renderer import compiler_v2,engine
from renderer.overlap import paint_order

FONT='OpenSans-Regular'
FONTS={FONT:engine.BUILTIN_FONTS[FONT].read_bytes()}


def box(key,x,kind='text',**meta):
    return dict(x=x,y=20,width=145,height=36,page_number=1,variable_name=key,label=key,
        data_source='custom',field_type='text',font_family=FONT,font_weight='Regular',
        font_size=12,min_font_size=8,text_color='#ffffff',alignment='left',
        overflow_rule='shrink',max_lines=1,required=True,user_editable=True,
        style_metadata=dict(box_kind=kind,manual=True,font_id=FONT,smart_overlap=True,**meta))


class OverlapTests(unittest.TestCase):
    def setUp(self):
        with fitz.open() as d:
            p=d.new_page(width=260,height=110)
            p.draw_rect(p.rect,fill=(0,0,0))
            self.pdf=d.tobytes()

    def test_recheck_each_personalization(self):
        fields=[box('BRANCH',10),box('REGION',55)]
        bundle,_=compiler_v2.compile_template(self.pdf,fields,FONTS)
        proof,_=compiler_v2.render(bundle,dict(BRANCH='West',REGION='Local'))
        with engine.document(proof) as doc:
            self.assertIn('West',doc[0].get_text())
        for mode in ('proof','pdf'):
            with self.assertRaisesRegex(engine.TemplateError,'REGION touches BRANCH'):
                compiler_v2.render(bundle,dict(BRANCH='Western Office',REGION='West'),mode)

    def test_alignment_and_empty_space(self):
        left,right=box('A',10),box('B',11)
        right['alignment']='right'
        bundle,_=compiler_v2.compile_template(self.pdf,[left,right],FONTS)
        compiler_v2.render(bundle,{'A':'West','B':'East'})
        left['style_metadata']['white_back']=True
        with self.assertRaisesRegex(engine.TemplateError,'white cover'):
            compiler_v2.compile_template(self.pdf,[left,right],FONTS)

    def test_layer_consent_and_order(self):
        fields=[box('NAME',15),box('PHOTO',20,'image'),box('LOGO',25,'graphic')]
        with self.assertRaisesRegex(engine.TemplateError,'confirm'):
            compiler_v2._check_fields(fields)
        fields[1]['style_metadata']['layer_with']=['NAME']
        fields[2]['style_metadata']['layer_with']=['NAME','PHOTO']
        compiler_v2._check_fields(fields)
        self.assertEqual([f['label'] for _,f in paint_order(fields)],['PHOTO','LOGO','NAME'])
        fields[2]['style_metadata']['box_kind']='image'
        with self.assertRaisesRegex(engine.TemplateError,'Separate'):
            compiler_v2._check_fields(fields)
        fields[2]['page_number']=2
        compiler_v2._check_fields(fields)

    def test_hidden_photo_cannot_override_legacy_protection(self):
        a,b=box('A',10),box('B',11)
        for f in (a,b):f['style_metadata'].pop('smart_overlap')
        with self.assertRaisesRegex(engine.TemplateError,'overlaps'):
            compiler_v2._check_fields([a,b])

    def test_fixed_text_padding_and_visible_letters(self):
        with fitz.open() as doc:
            page=doc.new_page(width=300,height=170)
            page.insert_text((30,60),'Fixed title',fontsize=32)
            master=doc.tobytes()
        picture=box('PHOTO',30,'image')
        picture['y']=65
        compiler_v2.compile_template(master,[picture],FONTS)
        picture['y']=57
        with self.assertRaisesRegex(engine.TemplateError,'fixed'):
            compiler_v2.compile_template(master,[picture],FONTS)

    def test_linked_fields_on_other_pages_and_whitespace(self):
        fields=[box('A',12),box('B',22)]
        fields[0]['required']=False
        bundle,_=compiler_v2.compile_template(self.pdf,fields,FONTS)
        compiler_v2.render(bundle,dict(A='',B='Main'))
        fields[1]['page_number']=2
        compiler_v2._check_fields(fields)
