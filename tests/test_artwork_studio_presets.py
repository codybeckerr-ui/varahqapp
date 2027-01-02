import unittest
from copy import deepcopy
from artwork_studio.presets import resolve
from artwork_studio.queue import QueueError


class PresetTests(unittest.TestCase):
    def test_truth_defaults(self):
        a=resolve("print",3.5,2)
        self.assertEqual(a["values"]["overall_inches"],{"width":3.75,"height":2.25})
        self.assertEqual(a["values"]["safe_content_inches"],{"width":3.25,"height":1.75})
        self.assertEqual(a["values"]["ppi"],300)
        b=resolve("large",24,18)
        self.assertEqual(b["values"]["safe"]["left"],.5)
        self.assertEqual(b["values"]["ppi"],150)

    def test_inherit_and_override(self):
        a=resolve("print",3.5,2,agency={"bleed":.0625,"safe":.2,"ppi":350},
                  company={"safe":{"right":.25}},job={"ppi":400})
        self.assertEqual(a["values"]["bleed"]["left"],.0625)
        self.assertEqual(a["values"]["overall_inches"],{"width":3.625,"height":2.125})
        self.assertEqual(a["values"]["safe"]["left"],.2)
        self.assertEqual(a["values"]["safe"]["right"],.25)
        self.assertEqual(a["values"]["ppi"],400)
        self.assertEqual(a["field_sources"]["bleed"]["left"],"agency")
        self.assertEqual(a["field_sources"]["safe"]["right"],"company")
        self.assertEqual(a["field_sources"]["ppi"],"job")

    def test_zero_is_not_inherit(self):
        a=resolve("print",8.5,11,stock={"bleed":0})
        self.assertEqual(a["values"]["overall_inches"],{"width":8.5,"height":11})
        b=resolve("print",8.5,11,stock={"bleed":0},agency={"bleed":.125},job={"bleed":0})
        self.assertEqual(b["values"]["bleed"]["bottom"],0)
        self.assertEqual(b["field_sources"]["bleed"]["bottom"],"job")

    def test_vendor_exact_bleed_and_minima(self):
        v={"bleed":.0625,"safe":.2,"ppi":300}
        a=resolve("print",3.5,2,company={"bleed":.25,"safe":.3},vendor=v)
        self.assertEqual(a["values"]["bleed"]["right"],.0625)
        self.assertEqual(a["values"]["safe"]["right"],.3)
        self.assertEqual(a["status"],"settings_resolved")
        b=resolve("print",3.5,2,vendor=v,job={"bleed":.125,"safe":{"top":.1},"ppi":150})
        self.assertEqual(b["status"],"needs_review")
        self.assertEqual(len(b["vendor_conflicts"]),6)
        self.assertEqual(b["values"]["bleed"]["left"],.125)

    def test_mm_and_asymmetric_edges(self):
        a=resolve("large",24,18,agency={"unit":"mm","bleed":{"top":3.175,"bottom":6.35}})
        self.assertEqual(a["values"]["bleed"]["top"],.125)
        self.assertEqual(a["values"]["bleed"]["bottom"],.25)
        self.assertEqual(a["values"]["overall_inches"],{"width":24.25,"height":18.375})

    def test_snapshot_independent_of_saved_profile_updates(self):
        p={"safe":{"left":.2}}
        a=resolve("print",3.5,2,agency=p)
        saved=deepcopy(a)
        p["safe"]["left"]=.3
        b=resolve("print",3.5,2,agency=p)
        self.assertEqual(a,saved)
        self.assertNotEqual(a["snapshot_hash"],b["snapshot_hash"])
        self.assertEqual(a["snapshot_hash"],resolve("print",3.5,2,agency={"safe":{"left":.2}})["snapshot_hash"])

    def test_invalid_settings(self):
        for k in ({"bleed":-1},{"safe":1},{"ppi":True},{"color":"magic"},{"unit":"pixels"},{"bleed":{"foo":1}},{"extra":1}):
            with self.subTest(k=k),self.assertRaises(QueueError):
                resolve("print",3.5,2,job=k)

    def test_vendor_profile_formats_and_marks(self):
        a=resolve("print",3.5,2,vendor={"crop_marks":True,"color":"Preserve","output_profile":"Vendor ICC v1"},
                  job={"crop_marks":False,"color":"CMYK","output_profile":"other"})
        self.assertEqual(a["status"],"needs_review")
        self.assertEqual(len(a["vendor_conflicts"]),3)


if __name__=="__main__":
    unittest.main()
