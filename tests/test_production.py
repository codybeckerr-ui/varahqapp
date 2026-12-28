import unittest
from unittest.mock import patch, MagicMock
import fitz
from fastapi.testclient import TestClient
from api.template import app
from renderer.engine import TemplateError, render, b64, document
from renderer.production import settings, preflight, finish
import json

CARD = dict(kind='print', name='Standard card', width=3.5, height=2, bleed=.125,
            safe=.125, safeY=.125, dpi=300, pages=1, color='CMYK', marks=True)
STORY = dict(kind='social', name='Story', width=1080, height=1920, safe=60,
             safeY=250, format='png', quality=95)

def design(width=270,height=162,pages=1):
    doc=fitz.open()
    for n in range(pages):
        p=doc.new_page(width=width,height=height)
        p.insert_text((30,50),'Test '+str(n),color=(0,.6,.3))
    return doc

class ProductionTests(unittest.TestCase):
    def test_boxes_and_cmyk(self):
        doc=design(pages=2)
        s=dict(CARD,pages=2)
        self.assertTrue(preflight(doc.tobytes(),s))
        out=document(finish(doc,s))
        self.assertEqual(len(out),2)
        for p in out:
            self.assertEqual(p.bleedbox,fitz.Rect(18,18,288,180))
            self.assertEqual(p.trimbox,fitz.Rect(27,27,279,171))
            self.assertIn('Test',p.get_text())
            self.assertTrue(any(b' k' in out.xref_stream(x[0]) for x in p.get_xobjects()))
        self.assertEqual(doc[0].rect.width,270)
    def test_exact_pixel_sizes(self):
        for fmt,w,h in [('png',1080,1920),('jpg',1177,801),('png',1200,628)]:
            s=dict(STORY,width=w,height=h,format=fmt)
            doc=design(w*.75,h*.75)
            preflight(doc.tobytes(),s)
            result=finish(doc,s)
            pix=fitz.Pixmap(result)
            self.assertEqual((pix.width,pix.height,pix.n),(w,h,3))
            self.assertTrue(result.startswith(b'\x89PNG' if fmt=='png' else b'\xff\xd8'))
    def test_reject_bad_dimensions_and_missing_bleed(self):
        for spec in (CARD,STORY,dict(CARD,pages=2)):
            with self.assertRaises(TemplateError): preflight(design(252,144).tobytes(),spec)
    def test_custom_size_large_format(self):
        s=dict(CARD,kind='large',width=72,height=36,marks=False)
        doc=design(5202,2610)
        preflight(doc.tobytes(),s)
        out=document(finish(doc,s))
        self.assertAlmostEqual(out[0].trimbox.width,5184)
    def test_unsafe_field(self):
        with self.assertRaisesRegex(TemplateError,'safe margins'):
            preflight(design().tobytes(),CARD,[dict(page_number=1,label='Title',x=5,y=30,width=40,height=20)])
    def test_bad_settings(self):
        for item in [dict(STORY,width=1.2),dict(STORY,height=0),dict(STORY,safe=600),
                     dict(STORY,width=12000),dict(CARD,bleed=-1),dict(CARD,review='false')]:
            with self.assertRaises(TemplateError): settings(item)
    def test_locked_format_and_legacy(self):
        b={'schema':1,'master':b64(design().tobytes()),'fields':[]}
        self.assertTrue(render(b,{},'png')[0].startswith(b'\x89PNG'))
        b['production']=settings(CARD)
        with self.assertRaises(TemplateError):render(b,{},'png')
        self.assertTrue(render(b,{},'pdf')[0].startswith(b'%PDF'))
    @patch('api.template.Backend')
    def test_approval_tied_to_values_and_revision(self,backend):
        uid='ade16f89-d059-44e6-8b00-497911216845'
        spec=settings(dict(CARD,review=True))
        d=backend.return_value
        d.request.return_value.json.return_value={'id':uid}
        approval=[]
        def rows(table,**filters):
            if table=='ditto_requests':
                self.assertEqual(filters['user_id'],'eq.'+uid)
                self.assertEqual(filters['revision'],'eq.4')
                return approval
            return {'templates':[dict(id=uid,organization_id=uid,revision=4,status='published',production_spec=spec)],
                    'organization_members':[{'role':'member'}],'template_fields':[],'profiles':[],
                    'template_compilations':[{'bundle_path':'bundle'}]}[table]
        d.rows.side_effect=rows
        d.file.return_value=json.dumps(dict(schema=1,master=b64(design().tobytes()),fields=[],production=spec,pages=[{}]))
        client=TestClient(app)
        def call(action,fmt='pdf'):
            return client.post('/api/template',json=dict(template_id=uid,action=action,format=fmt))
        self.assertEqual(call('save').status_code,403)
        self.assertEqual(call('generate').status_code,403)
        self.assertEqual(call('proof').status_code,200)
        approval.append({'field_values':{'NAME':'Different'}})
        self.assertEqual(call('generate').status_code,403)
        approval.append({'field_values':{}})
        self.assertEqual(call('generate','proof').status_code,422)
        self.assertEqual(call('generate').status_code,200)
    def test_profile_required_when_selected(self):
        with self.assertRaisesRegex(TemplateError,'output intent'):
            preflight(design().tobytes(),dict(CARD,color='Embedded'))

    def test_no_extra_print_settings_on_social(self):
        s=settings(dict(STORY,bleed=.125,marks=True,pages=2,color='CMYK'))
        self.assertEqual((s['bleed'],s['marks'],s['pages'],s['color']),(0,False,1,'sRGB'))

    def test_bleed_scan_separates_full_background_and_trim_only(self):
        doc=design(pages=2)
        doc[0].draw_rect(doc[0].rect,color=None,fill=(0,.3,.2))
        doc[1].draw_rect(fitz.Rect(9,9,261,153),color=None,fill=(0,.3,.2))
        notes=preflight(doc.tobytes(),dict(CARD,pages=2))
        self.assertIn('Page 1: Background appears',notes[0])
        for side in ('top','right','bottom','left'):
            self.assertIn(side+' (possible gap)',notes[1])

    def test_bleed_scan_single_edge_and_white(self):
        doc=design()
        doc[0].draw_rect(fitz.Rect(0,0,264,162),color=None,fill=(.3,0,.1))
        note=preflight(doc.tobytes(),CARD)[0]
        self.assertIn('right (possible gap)',note)
        self.assertNotIn('left',note)
        self.assertIn('white edge',preflight(design().tobytes(),CARD)[0])

    def test_auto_bleed_keeps_original_trim_and_art(self):
        doc=design(252,144,pages=2)
        doc[0].draw_rect(doc[0].rect,fill=(.4,.6,.2),color=None,overlay=False)
        s=dict(CARD,pages=2,autoBleed=True,color='Preserve',marks=False)
        notes=preflight(doc.tobytes(),s,[dict(page_number=1,label='Name',x=10,y=10,width=80,height=20)])
        self.assertIn('mirrored bleed',notes[0])
        with document(finish(doc,s)) as out:
            for i,p in enumerate(out):
                self.assertEqual(p.bleedbox,fitz.Rect(0,0,270,162))
                self.assertEqual(p.trimbox,fitz.Rect(9,9,261,153))
                if i==0:
                    pix=p.get_pixmap()
                    for x,y in [(2,2),(2,80),(130,2),(268,160),(268,80),(130,160)]:
                        self.assertEqual(pix.pixel(x,y),pix.pixel(15,15))
                p.set_cropbox(p.trimbox)
                self.assertEqual(p.get_pixmap(dpi=300).digest,doc[i].get_pixmap(dpi=300).digest)
                self.assertEqual(p.get_text(),doc[i].get_text())

    def test_bleed_does_not_stack_or_resize(self):
        s=dict(CARD,autoBleed=True)
        doc=design()
        self.assertEqual(finish(doc,s)[:4],b'%PDF')
        with document(finish(doc,s)) as out:
            self.assertEqual(out[0].bleedbox,fitz.Rect(18,18,288,180))
        with self.assertRaises(TemplateError):
            preflight(design(245,144).tobytes(),s)
        with self.assertRaises(TemplateError):
            preflight(design(252,144).tobytes(),s,[dict(page_number=1,label='Name',x=4,y=14,width=70,height=12)])

    def test_fold_guides_are_advisory_and_never_print(self):
        s=dict(CARD,width=11,height=8.5,fold='thirds',autoBleed=True,color='Preserve')
        doc=design(792,612)
        field=dict(page_number=1,label='Phone',x=256,y=60,width=20,height=10)
        self.assertTrue(any('Phone near a fold' in note for note in preflight(doc.tobytes(),s,[field])))
        self.assertFalse(any('Phone near a fold' in note for note in preflight(doc.tobytes(),s,[dict(field,x=50)])))
        with document(finish(doc,s)) as result:
            page=result[0]
            page.set_cropbox(page.trimbox)
            self.assertEqual(page.get_pixmap().digest,doc[0].get_pixmap().digest)
        with self.assertRaises(TemplateError):
            settings(dict(s,fold='unsupported'))
        self.assertNotIn('fold',settings(dict(STORY,fold='thirds')))
