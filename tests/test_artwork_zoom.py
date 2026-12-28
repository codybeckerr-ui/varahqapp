import unittest
import fitz
from renderer.engine import zoom_preview, unb64, TemplateError


class ArtworkZoomTests(unittest.TestCase):
    def setUp(self):
        with fitz.open() as doc:
            doc.new_page(width=252,height=144)
            p=doc.new_page(width=252,height=144)
            p.draw_rect(fitz.Rect(126,72,252,144),color=None,fill=(1,0,0))
            self.master=doc.tobytes()

    def test_zoom_maps_the_selected_page_and_area(self):
        for index in [0,1]:
            data=zoom_preview(self.master,index,[.5,.5,.25,.25])
            pix=fitz.Pixmap(unb64(data['detail']))
            self.assertLessEqual(max(pix.width,pix.height),1802)
            self.assertGreater(pix.width,1000)
            self.assertAlmostEqual(data['bounds'][0],.5,places=3)
            self.assertAlmostEqual(data['bounds'][1],.5,places=3)
            r,g,b=pix.pixel(pix.width//2,pix.height//2)
            self.assertGreater(r,240)
            self.assertEqual(g<10,index==1)

    def test_reject_invalid_zoom(self):
        for region in ([0,0,1,2],[0,0,.001,.2],[.9,0,.25,.25],[0,0,float('nan'),.5],None):
            with self.assertRaises(TemplateError):
                zoom_preview(self.master,0,region)
        with self.assertRaises(TemplateError):
            zoom_preview(self.master,2,[0,0,.25,.25])
