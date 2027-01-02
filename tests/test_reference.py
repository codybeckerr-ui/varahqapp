import hashlib
import unittest
from unittest.mock import Mock

import fitz

from renderer import engine, reference


def fixture():
    with fitz.open() as doc:
        page = doc.new_page(width=300,height=100)
        page.insert_text((12,35),'YOUR NAME')
        page.insert_text((12,85),'Other text')
        master = doc.tobytes()
        page.add_redact_annot((0,0,300,100))
        page.apply_redactions()
        clean = doc.tobytes()
    fields = [dict(variable_name=name, label=name, page_number=1, x=5,y=y,width=280,height=45,
                   user_editable=editable, required=True, data_source='custom',
                   style_metadata=dict(box_kind='text',default_value=''))
              for name,y,editable in [('Name',2,True),('Protected',51,False)]]
    return master,dict(master=engine.b64(clean),fields=fields,master_sha256=hashlib.sha256(master).hexdigest())


class ReferenceTests(unittest.TestCase):
    def test_display_only(self):
        master,bundle = fixture()
        clean = bundle['master']
        reference.attach(bundle,master,engine.STORAGE_LIMIT)
        self.assertEqual(bundle['master'],clean)
        self.assertRaises(engine.TemplateError,engine.resolve_values,bundle['fields'],{},{})
        image = fitz.Pixmap(engine.unb64(bundle['reference_png']))
        self.assertEqual(image.samples[:image.stride*150],
                         fitz.Pixmap(engine.unb64(engine.preview(master))).samples[:image.stride*150])
        self.assertEqual(set(image.samples[image.stride*150:]),{255})
        thumb = fitz.Pixmap(engine.unb64(reference.thumbnail(bundle['reference_png'])))
        self.assertEqual(thumb.width,440)

    def test_member_does_not_request_master(self):
        master,bundle = fixture()
        db = Mock()
        reference.attach(bundle,master,engine.STORAGE_LIMIT)
        self.assertEqual(reference.image(db,{},bundle,[],False),bundle['reference_png'])
        db.file.assert_not_called()

    def test_guarded_legacy_access(self):
        master,bundle = fixture()
        db = Mock()
        db.file.return_value = master
        template = dict(organization_id='company',id='id',master_file_path='company/id/master.pdf')
        self.assertEqual(reference.image(db,template,bundle,[],True),reference.sample(master,bundle))
        db.file.assert_called_once_with('template-masters','company/id/master.pdf')
        db.reset_mock()
        bundle['fields'][0]['style_metadata']['box_kind']='image'
        self.assertEqual(reference.image(db,template,bundle,[],True),engine.preview(engine.unb64(bundle['master'])))
        db.file.assert_not_called()

    def test_no_reference_when_storage_full(self):
        master,bundle = fixture()
        reference.attach(bundle,master,32)
        self.assertNotIn('reference_png',bundle)
