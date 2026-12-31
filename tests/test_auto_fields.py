import unittest
from unittest.mock import patch
from uuid import uuid4

import fitz
from fastapi.testclient import TestClient
from api.template import app
from renderer import engine, compiler_v2
from renderer.auto_fields import suggest

FONT = 'OpenSans-Regular'
FONTS = {FONT: engine.BUILTIN_FONTS[FONT].read_bytes()}


def card(*lines):
    with fitz.open() as doc:
        page = doc.new_page(width=420, height=300)
        page.insert_font(fontname='OpenSans', fontbuffer=FONTS[FONT])
        for i, line in enumerate(lines):
            page.insert_text((30, 30+i*25), line, fontsize=12, fontname='OpenSans')
        return doc.tobytes()


def detect(pdf):
    data = engine.detect(pdf)
    suggest(pdf, data)
    return data


class AutoFields(unittest.TestCase):
    def test_card(self):
        pdf = card('Summit Realty','Avery Parker','Agent','avery@example.com',
                   'Office: (612) 555-1234','www.example.com','123 Main St',
                   'avery@example.com','612-555-4321')
        fields = detect(pdf)['fields']
        self.assertEqual([f['variable_name'] for f in fields],
                         ['FULL_NAME','TITLE','EMAIL','PHONE','WEBSITE','ADDRESS','EMAIL','PHONE_2'])
        keep = [f for f in fields if f['variable_name']=='EMAIL']
        for f in keep:
            f['style_metadata']['source_bbox'] = [0,0,420,300]
        bundle, _ = compiler_v2.compile_template(pdf, keep, FONTS)
        proof, _ = compiler_v2.render(bundle, {'EMAIL':'new@test.com'})
        with engine.document(proof) as doc:
            text = doc[0].get_text()
            self.assertEqual(text.count('new@test.com'), 2)
            self.assertNotIn('avery@', text)
            self.assertIn('Avery Parker', text)
            self.assertIn('Office:', text)
        keep[0]['style_metadata']['auto_id'] = 'fake'
        with self.assertRaises(engine.TemplateError):
            compiler_v2.compile_template(pdf, keep, FONTS)

    def test_mixed(self):
        pdf = card('{{FULL_NAME}}','Price: $555,000','Email: a@example.com')
        fields = detect(pdf)['fields']
        self.assertEqual([f['variable_name'] for f in fields], ['FULL_NAME','PRICE','EMAIL'])
        compiler_v2.check(pdf, fields, FONTS, None,
                          dict(FULL_NAME='A',PRICE='$450',EMAIL='b@test.co'), {})

    def test_blank(self):
        self.assertIn('selectable', detect(card())['warnings'][0])

    @patch('api.template.list_fonts', return_value=[])
    @patch('api.template.Backend')
    def test_upload_and_compile(self, backend, _):
        uid = str(uuid4())
        pdf = card('Name: Avery Parker','avery@example.com')
        db = backend.return_value
        db.request.return_value.json.return_value = {'id': uid}
        saved = []
        db.rows.side_effect = lambda table, **kwargs: {
            'templates': [dict(id=uid, organization_id=uid, master_file_path=f'{uid}/{uid}/master.pdf',
                               revision=1, status='draft')],
            'organization_members': [{'role':'admin'}], 'template_fields': saved,
            'organization_fonts': [], 'profiles': []
        }[table]
        db.file.return_value = pdf
        client = TestClient(app)
        def post(action, **args):
            r = client.post('/api/template', json=dict(template_id=uid, action=action, revision=1, **args))
            self.assertEqual(r.status_code, 200, r.text[:120])
            return r.json()
        self.assertFalse(post('inspect')['fields'])
        saved.extend(post('inspect',scan_upload=True)['fields'])
        self.assertEqual(len(saved),2)
        saved.pop()
        self.assertEqual(len(post('inspect',scan_upload=True)['fields']),1)
        result = post('compile', values={'FULL_NAME':'Cody'})
        with engine.document(engine.unb64(result['pdf'])) as out:
            text = out[0].get_text()
            self.assertIn('Name:',text)
            self.assertIn('Cody',text)
            self.assertNotIn('Avery',text)
            self.assertIn('avery@example.com',text)


def layered_card():
    with fitz.open() as doc:
        for rows in [[('avery@example.com',2),('Avery Parker',3),('General Manager',2)],
                     [('606 N Washington Ave',1),('www.example.com',1),('612.555.0010',1),('612.555.4339',1)]]:
            page = doc.new_page(width=420,height=300)
            page.insert_font(fontname='OpenSans',fontbuffer=FONTS[FONT])
            for i,(value,count) in enumerate(rows):
                for j in range(count):
                    page.insert_text((30+j*.25,30+i*25+j*.25),value,fontsize=12,fontname='OpenSans')
        return doc.tobytes()


class LinkedFields(unittest.TestCase):
    def test_layered_card(self):
        pdf = layered_card()
        fields = detect(pdf)['fields']
        self.assertEqual([f['variable_name'] for f in fields],
                         ['EMAIL','FULL_NAME','TITLE','ADDRESS','WEBSITE','PHONE','PHONE_2'])
        self.assertEqual(fields[2]['data_source'],'user.title')
        bundle,_ = compiler_v2.compile_template(pdf,fields,FONTS)
        values = {f['variable_name']:f['style_metadata']['source_text'] for f in fields}
        values.update(FULL_NAME='Alex Jones',TITLE='Director',EMAIL='a@b.com')
        proof,_ = compiler_v2.render(bundle,values)
        with engine.document(proof) as doc:
            for value in values.values():
                self.assertEqual(sum(p.get_text().count(value) for p in doc),1)
            self.assertNotIn('Avery',doc[0].get_text())

    def test_legacy_saved_fields(self):
        from renderer.auto_fields import scan
        pdf = card('avery@example.com','General Manager')
        with engine.document(pdf) as doc:
            stored = [f for f,_ in scan(doc,legacy=True)[0].values()]
        self.assertEqual(stored[1]['variable_name'],'FULL_NAME')
        compiler_v2.compile_template(pdf,stored,FONTS)

    def test_titles_and_placements(self):
        pdf = card('General Manager','Assistant General Manager','VP','Job Title: Director of Operations',
                   'avery@example.com','avery@example.com')
        fields = detect(pdf)['fields']
        self.assertEqual([f['variable_name'] for f in fields],
                         ['TITLE','TITLE_2','TITLE_3','TITLE_4','EMAIL','EMAIL'])
        fields[-1]['text_color']='#FF0000'
        bundle,_ = compiler_v2.compile_template(pdf,fields,FONTS)
        self.assertEqual(bundle['fields'][-1]['text_color'],'#FF0000')
        values = {f['variable_name']:'A' for f in fields}
        values['EMAIL']='a@b.com'
        proof,_ = compiler_v2.render(bundle,values)
        with engine.document(proof) as doc:
            self.assertEqual(doc[0].get_text().count('a@b.com'),2)

    def test_format_variations_share_value_and_previous_ids_still_compile(self):
        from renderer.auto_fields import scan
        pdf = card('Avery@example.com','avery@example.com','612.555.0010',
                   '(612) 555-0010','612.555.4339')
        fields = detect(pdf)['fields']
        self.assertEqual([f['variable_name'] for f in fields],
                         ['EMAIL','EMAIL','PHONE','PHONE','PHONE_2'])
        bundle,_ = compiler_v2.compile_template(pdf,fields,FONTS)
        proof,_ = compiler_v2.render(bundle,{'EMAIL':'b@test.com','PHONE':'555','PHONE_2':'666'})
        with engine.document(proof) as doc:
            self.assertEqual(doc[0].get_text().count('b@test.com'),2)
        with engine.document(pdf) as doc:
            old = [f for f,_ in scan(doc,linked_v1=True)[0].values()]
        self.assertEqual(old[1]['variable_name'],'EMAIL_2')
        compiler_v2.compile_template(pdf,old,FONTS)

    def test_hidden_layers_use_visible_color(self):
        with fitz.open() as doc:
            page = doc.new_page(width=300,height=200)
            page.insert_font(fontname='OpenSans',fontbuffer=FONTS[FONT])
            for pos, text in [(50,'General Manager'),(65,'alex@example.com')]:
                for opacity,color in [(0,(0,0,0)),(1,(1,0,0))]:
                    page.insert_text((50,pos),text,fontname='OpenSans',fontsize=12,
                                     fill_opacity=opacity,color=color)
            pdf = doc.tobytes()
        fields = detect(pdf)['fields']
        self.assertEqual(len(fields),2)
        for f in fields:
            self.assertEqual(f['text_color'],'#ff0000')
            self.assertFalse(f['style_metadata']['source_effect'])
        bundle,_ = compiler_v2.compile_template(pdf,fields,FONTS)
        self.assertEqual(len(bundle['fields']),2)

    def test_leasing_card(self):
        pdf = card('KASEY M.', 'Leasing professional','5170 Amber Valley Parkway • Fargo, ND 58104',
                   'hello@example.com','@leasing')
        fields=detect(pdf)['fields']
        self.assertEqual([f['variable_name'] for f in fields],
                         ['FULL_NAME','TITLE','ADDRESS','EMAIL','SOCIAL_HANDLE'])
        self.assertEqual(fields[2]['style_metadata']['source_text'],'5170 Amber Valley Parkway • Fargo, ND 58104')


class DetectedPhoneBounds(unittest.TestCase):
    def card_field(self, spacing):
        with fitz.open() as doc:
            page = doc.new_page(width=320, height=210)
            page.insert_text((150, 90), 'Toll Free 800-555-2431', fontsize=8)
            page.insert_text((150, 90+spacing), 'Direct 507-555-1903', fontsize=8)
            pdf = doc.tobytes()
        field = next(f for f in detect(pdf)['fields'] if f['variable_name']=='PHONE_2')
        field['style_metadata']['font_id'] = FONT
        self.assertFalse(field['style_metadata'].get('smart_overlap'))
        return pdf, field

    def test_blank_font_padding_allows_detected_direct_number(self):
        pdf, field = self.card_field(10)
        values = {'PHONE_2':'507-555-0123'}
        compiler_v2.check(pdf, [field], FONTS, None, values, {})
        bundle, _ = compiler_v2.compile_template(pdf, [field], FONTS)
        proof, _ = compiler_v2.render(bundle, values)
        with engine.document(proof) as doc:
            text = doc[0].get_text()
            self.assertIn('Toll Free 800-555-2431', text)
            self.assertIn('Direct', text)
            self.assertIn(values['PHONE_2'], text)
            self.assertNotIn('507-555-1903', text)

    def test_visible_fixed_ink_still_blocks_detected_direct_number(self):
        pdf, field = self.card_field(8)
        with self.assertRaisesRegex(engine.TemplateError, 'covers fixed lettering'):
            compiler_v2.compile_template(pdf, [field], FONTS)
