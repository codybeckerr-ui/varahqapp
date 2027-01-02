import hashlib
import unittest
from unittest.mock import patch
from renderer import engine, google_fonts as catalog, open_fonts, typefaces


class FontLibrary(unittest.TestCase):
    def setUp(self):
        google = [dict(family='Lato',variants=['700'],files={'700':'test'})]
        public = [dict(family=name,source='open',variants=['700'],files={'700':None})
                  for name in ('Lato','Example Sans')]
        for target, name, value in [(catalog,'_catalog',google),(open_fonts,'catalog',public)]:
            stub = patch.object(target,name,return_value=value)
            stub.start()
            self.addCleanup(stub.stop)
        catalog.download_font.cache_clear()
        self.addCleanup(catalog.download_font.cache_clear)

    def test_merge_and_restore(self):
        self.assertEqual([row['id'] for row in catalog.list_fonts('Lato')],['google:Lato:700'])
        self.assertEqual(catalog.list_fonts('example')[0]['id'],'open:Example Sans:700')
        self.assertIn('open:Lato:700',[row['id'] for row in catalog.list_fonts(selected_ids=['open:Lato:700'])])
        self.assertEqual(catalog.list_fonts(limit=1,offset=1),catalog.list_fonts(limit=2)[1:])

    def test_exact_requires_verified_face(self):
        with patch.object(open_fonts,'download',return_value=b'font') as get, \
                patch.object(catalog,'validate_font',return_value='ExampleSans-Bold') as validate:
            self.assertIsNone(catalog.match_source_font('UtopiaStd-BoldDisp'))
            self.assertIsNone(catalog.match_source_font('ExampleSans-BoldDisp'))
            get.assert_not_called()
            meta = dict(source_font='ABCDEF+ExampleSans-Bold')
            typefaces.apply_choice(meta,{},[])
            self.assertEqual(meta['font_match'],'exact')
            self.assertEqual(meta['font_id'],'open:Example Sans:700')
            validate.return_value='ExampleSans-Regular'
            self.assertIsNone(catalog.match_source_font('Example Sans Bold'))
            get.assert_called_once()

    def test_company_choice_stays_scoped(self):
        saved = dict(choices={'utopiastdbolddisp':'open:Erewhon:700'})
        for choices, expected in [(saved,'approved'),({},None)]:
            meta = dict(source_font='UtopiaStd-BoldDisp')
            typefaces.apply_choice(meta,choices,[])
            self.assertEqual(meta.get('font_match'),expected)

    def test_untrusted_urls_and_hashes(self):
        with patch.object(open_fonts,'fetch',return_value=b'wrong') as fetch:
            with self.assertRaises(engine.TemplateError):
                catalog.download_font('open:https://example.org:700')
            fetch.assert_not_called()
            with self.assertRaises(engine.TemplateError):
                open_fonts.original('Erewhon','700')

    def test_missing_style_never_becomes_regular(self):
        with patch.object(open_fonts,'distribution',return_value=[
                dict(weight=400,style='normal',source=hashlib.sha256(b'data').hexdigest())]), \
                patch.object(open_fonts,'fetch') as fetch:
            with self.assertRaises(engine.TemplateError):
                catalog.download_font('open:Example Sans:700')
            fetch.assert_not_called()
