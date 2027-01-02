"""Synthetic fixture tests. No customer files, Mac automation or network."""
import tempfile
import unittest
from pathlib import Path
import fitz
from artwork_studio.queue import Queue, QueueError, checksum
from artwork_studio.services import normalize, process
from artwork_studio.worker import run_once


def card(width=252,height=144,custom=False):
    with fitz.open() as doc:
        p=doc.new_page(width=width,height=height)
        p.draw_rect(p.rect,fill=(.07,.28,.22),color=None)
        p.insert_text((32,73),"DEMO BRAND",fontsize=18,color=(1,1,1))
        if custom:
            p.set_trimbox(fitz.Rect(5,5,width-5,height-5))
        return doc.tobytes()


class PilotTests(unittest.TestCase):
    def setUp(self):
        self.dir=tempfile.TemporaryDirectory()
        self.q=Queue(Path(self.dir.name)/"studio.sqlite")
        self.source=card()
    def tearDown(self):
        self.dir.cleanup()
    def enqueue(self,service="bleed",tenant="demo-a",src=None,opts=None):
        if opts is None:opts={"width":3.5,"height":2,"bleed":.125,"ppi":300}
        return self.q.enqueue(tenant,"synthetic.pdf",src if src is not None else self.source,service,normalize(service,opts))

    def test_bleed_exact_boxes_and_original(self):
        job=self.enqueue()
        final=run_once(self.q)
        self.assertEqual(final["status"],"review",final)
        self.assertTrue(final["has_output"])
        self.assertTrue(final["has_preview"])
        self.assertEqual(self.q.original("demo-a",job["id"]),self.source)
        self.assertEqual(final["input_hash"],checksum(self.source))
        with self.assertRaises(QueueError):self.q.artifact("demo-a",job["id"],"result")
        with self.assertRaises(QueueError):self.q.approve("demo-a",job["id"],1,final["result_hash"])
        self.q.approve("demo-a",job["id"],1,final["result_hash"],operator_reviewed=True)
        result=self.q.artifact("demo-a",job["id"],"result")
        with fitz.open(stream=result,filetype="pdf") as doc:
            p=doc[0]
            self.assertEqual(tuple(p.rect),(0,0,270,162))
            self.assertEqual(tuple(p.trimbox),(9,9,261,153))
            self.assertEqual(tuple(p.bleedbox),(0,0,270,162))
            self.assertIn("DEMO BRAND",p.get_text())
        self.assertEqual(checksum(result),final["result_hash"])

    def test_preflight_diagnostic(self):
        self.enqueue("preflight")
        final=run_once(self.q)
        self.assertEqual(final["status"],"review")
        self.assertFalse(final["has_output"])
        self.assertEqual(final["report"]["pages"][0]["width"],3.5)
        self.assertTrue(any("bleed" in w for w in final["report"]["warnings"]))
        self.assertTrue(self.q.artifact("demo-a",final["id"],"preview").startswith(b"\x89PNG"))

    def test_vectorize_blocks_without_mac(self):
        self.enqueue("vectorize",src=b"synthetic")
        final=run_once(self.q)
        self.assertEqual(final["status"],"blocked")
        self.assertFalse(final["has_output"])
        self.assertIn("not connected",final["report"]["reason"])

    def test_mismatched_dimensions_are_not_stretched(self):
        self.enqueue(opts={"width":4,"height":2,"bleed":.125,"ppi":300})
        final=run_once(self.q)
        self.assertEqual(final["status"],"failed")
        self.assertIn("no stretching",final["error"])
        self.assertFalse(final["has_output"])

    def test_custom_boxes_blocked(self):
        self.enqueue(src=card(custom=True))
        final=run_once(self.q)
        self.assertEqual(final["status"],"failed")
        self.assertIn("Custom",final["error"])

    def test_bad_pdf(self):
        self.enqueue("preflight",src=b"not a pdf")
        final=run_once(self.q)
        self.assertEqual(final["status"],"failed")
        self.assertFalse(final["has_output"])

    def test_duplicate_and_tenant_isolation(self):
        a=self.enqueue(); b=self.enqueue(); c=self.enqueue(tenant="demo-b")
        self.assertEqual(a["id"],b["id"])
        self.assertNotEqual(a["id"],c["id"])
        self.assertEqual(len(self.q.list("demo-a")),1)
        for method,args in ((self.q.get,("demo-b",a["id"])),(self.q.original,("demo-b",a["id"])),
                            (self.q.artifact,("demo-b",a["id"],"preview")),(self.q.cancel,("demo-b",a["id"]))):
            with self.assertRaises(QueueError):method(*args)

    def test_lease_and_stale_completion(self):
        self.enqueue()
        a=self.q.claim(now=100,lease_seconds=5)
        self.assertIsNone(self.q.claim(now=101))
        b=self.q.claim(now=106)
        self.assertNotEqual(a["lease"],b["lease"])
        with self.assertRaises(QueueError):self.q.finish(a["id"],1,a["lease"],"failed",now=106)
        self.q.finish(b["id"],1,b["lease"],"failed",now=107,error="fixture failed")
        self.q.retry("demo-a",b["id"])
        self.assertEqual(self.q.get("demo-a",b["id"])["revision"],2)

    def test_cancel_drops_stale_completion(self):
        job=self.enqueue()
        claimed=self.q.claim()
        self.q.cancel("demo-a",job["id"])
        with self.assertRaises(QueueError):self.q.finish(job["id"],1,claimed["lease"],"failed")
        self.assertEqual(self.q.get("demo-a",job["id"])["status"],"cancelled")

    def test_invalid_approval_hash(self):
        job=self.enqueue();final=run_once(self.q)
        with self.assertRaises(QueueError):self.q.approve("demo-a",job["id"],1,"invalid",operator_reviewed=True)
        with self.assertRaises(QueueError):self.q.approve("demo-a",job["id"],2,final["result_hash"],operator_reviewed=True)

    def test_pause_preserves_pending_and_active_jobs(self):
        first=self.enqueue()
        second=self.enqueue(tenant="demo-b")
        work=self.q.claim()
        self.q.set_paused(True)
        self.assertTrue(self.q.control()["paused"])
        self.assertEqual(self.q.control()["active"]["id"],first["id"])
        self.q.finish(work["id"],work["revision"],work["lease"],"failed",error="fixture")
        self.assertIsNone(self.q.claim())
        self.assertEqual(self.q.get("demo-b",second["id"])["status"],"queued")
        self.assertTrue(Queue(self.q.path).control()["paused"])
        self.q.set_paused(False)
        self.assertEqual(self.q.claim()["id"],second["id"])

    def test_restarts_and_attempt_cap(self):
        self.enqueue()
        a=self.q.claim(now=10,lease_seconds=1)
        q2=Queue(Path(self.dir.name)/"studio.sqlite")
        b=q2.claim(now=12,lease_seconds=1)
        c=q2.claim(now=14,lease_seconds=1)
        self.assertNotEqual(a["lease"],b["lease"])
        self.assertNotEqual(b["lease"],c["lease"])
        self.assertIsNone(q2.claim(now=16))
        self.assertEqual(q2.get("demo-a",a["id"])["status"],"failed")


if __name__=="__main__":
    unittest.main()
