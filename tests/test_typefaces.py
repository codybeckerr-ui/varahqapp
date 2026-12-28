import unittest
from unittest.mock import Mock,patch
from pathlib import Path
import fitz
from renderer import engine, typefaces, visual, google_fonts, pdf_fonts
from test_auto_fields import card


class Typefaces(unittest.TestCase):
    def test_native_and_manual_match(self):
        master=card('Morgan Lee')
        coords=[20,14,135,37]
        region=visual.region(master,0,coords)
        result=typefaces.match_region(master,0,coords,region,[],{})
        self.assertEqual(result['font_match'],'exact')
        self.assertIn(result['font_id'],pdf_fonts.embedded(master)[0])
        self.assertIsInstance(result['metrics']['weight'],int)

    def test_only_current_company_choices_and_files(self):
        source='ABCDEF+SomeFace-Bold'
        choice=dict(choices={'somefacebold':'library:abc'})
        with patch('renderer.google_fonts.match_source_font',return_value=None):
            for fonts,expected in [([],None),([dict(id='library:abc',name='Approved')],'library:abc')]:
                meta={'source_font':source}
                typefaces.apply_choice(meta,choice,fonts)
                self.assertEqual(meta.get('font_id'),expected)
            meta={'source_font':source,'font_id':'pdf:123'}
            typefaces.apply_choice(meta,{},[])
            self.assertEqual(meta['font_id'],'pdf:123')
        db=Mock()
        db.request.return_value.json.return_value=[]
        with self.assertRaises(engine.TemplateError):
            typefaces.read_library(db,'company1','library:abc')
        self.assertEqual(db.request.call_args.kwargs['json']['company'],'company1')

    def test_scanned_and_outlined_are_not_exact(self):
        data=next((p for p in [Path('/tmp/ditto-ocr'),Path('/usr/share/tesseract-ocr/5/tessdata')] if (p/'eng.traineddata').exists()),None)
        if not data:self.skipTest('English OCR unavailable')
        name='LiberationSerif-Italic'
        with fitz.open() as src:
            p=src.new_page(width=280,height=60)
            p.insert_font(fontname='Face',fontfile=str(engine.BUILTIN_FONTS[name]))
            p.insert_text((10,38),'Morgan Lee',fontsize=24,fontname='Face')
            with fitz.open() as raster:
                raster.new_page(width=280,height=60).insert_image(p.rect,stream=p.get_pixmap(matrix=fitz.Matrix(3,3)).tobytes())
                flat=raster.tobytes()
            with fitz.open(stream=p.get_svg_image(text_as_path=True).encode(),filetype='svg') as svg:
                outlined=svg.convert_to_pdf()
        for master in [flat,outlined]:
            coords=[5,8,170,49]
            with patch('renderer.visual.language',return_value=str(data)):
                result=visual.region(master,0,coords)
            self.assertEqual(result['kind'],'text')
            face=typefaces.match_region(master,0,coords,result,[],{})
            self.assertEqual(face['font_match'],'close')
            self.assertEqual(face['suggestions'][0]['id'],name)
            self.assertFalse(face['font_id'])
            saved={'choices':{face['source_key']:name}}
            self.assertEqual(typefaces.match_region(master,0,coords,result,[],saved)['font_match'],'approved')

    def test_google_pagination_and_weight(self):
        items=[dict(family='Example',variants=['regular','italic','600'],files={'regular':'x','italic':'x','600':'x'})]
        with patch('renderer.google_fonts._catalog',return_value=items):
            self.assertEqual(google_fonts.list_fonts('example',1,offset=2)[0]['variant'],'600')
            self.assertEqual(google_fonts.match_source_font('Example-Oblique')['variant'],'italic')
            self.assertIsNone(google_fonts.match_source_font('Example-Bold'))
