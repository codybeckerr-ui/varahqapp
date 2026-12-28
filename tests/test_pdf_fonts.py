import unittest
from renderer import engine, compiler_v2, pdf_fonts, auto_fields
from test_auto_fields import card, FONT, FONTS


class EmbeddedFonts(unittest.TestCase):
    def test_pdf_first_and_recompile(self):
        master = card('alex@example.com')
        data = engine.detect(master)
        auto_fields.suggest(master, data)
        fields = data['fields']
        choices = pdf_fonts.assign(master,fields,[dict(name=FONT,id='company')],True)
        selected = pdf_fonts.selected(master,fields)
        self.assertEqual(len(choices),1)
        self.assertEqual(choices[0]['source'],'pdf')
        self.assertEqual(selected[choices[0]['id']], FONTS[FONT])
        bundle,_ = compiler_v2.compile_template(master,fields,selected)
        proof,_ = compiler_v2.render(bundle,{'EMAIL':'xy@z.co'})
        with engine.document(proof) as doc:
            self.assertIn('xy@z.co',doc[0].get_text())

    def test_saved_choice_and_wrong_master(self):
        master = card('alex@example.com')
        field = dict(page_number=1,style_metadata=dict(source_font=FONT,font_id='custom-id'))
        pdf_fonts.assign(master,[field],[],False)
        self.assertEqual(field['style_metadata']['font_id'],'custom-id')
        field['style_metadata']['font_id']='pdf:not-in-master'
        with self.assertRaises(engine.TemplateError):
            pdf_fonts.selected(master,[field])

    def test_subset_fallback(self):
        with engine.document(card('alex@example.com')) as doc:
            doc.subset_fonts()
            pdf=doc.tobytes(garbage=4)
        field = dict(page_number=1,style_metadata=dict(source_font='ABCDEF+OpenSans-Regular'))
        self.assertEqual(pdf_fonts.assign(pdf,[field],[],True),[])
        self.assertEqual(field['style_metadata']['font_id'],FONT)

    def test_uploaded_pdf_with_existing_resource_names(self):
        import fitz
        with fitz.open() as doc:
            page = doc.new_page()
            page.insert_font(fontname='Vara0',fontbuffer=engine.BUILTIN_FONTS['RobotoSlab-Light'].read_bytes())
            page.insert_text((30,30),'Brand',fontname='Vara0')
            page.insert_font(fontname='Contact',fontbuffer=FONTS[FONT])
            page.insert_text((30,90),'alex@example.com',fontname='Contact')
            master = doc.tobytes()
        data = engine.detect(master)
        auto_fields.suggest(master,data)
        fields = data['fields']
        pdf_fonts.assign(master,fields,[],True)
        bundle,_ = compiler_v2.compile_template(master,fields,pdf_fonts.selected(master,fields))
        proof,_ = compiler_v2.render(bundle,{'EMAIL':'b@test.com'})
        with engine.document(proof) as doc:
            self.assertIn('b@test.com',doc[0].get_text())
            self.assertIn('Brand',doc[0].get_text())
