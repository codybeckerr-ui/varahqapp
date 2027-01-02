import unittest
import base64
from artwork_studio.cloud_worker import Client, Controller, run_once
from artwork_studio.queue import checksum

ORG="00000000-1111-4111-8111-000000000001"
JOB="00000000-1111-4111-8111-000000000002"
LEASE="00000000-1111-4111-8111-000000000003"

class FakeClient:
    def __init__(self,job):self.job=job;self.calls=[]
    def rpc(self,action,**kw):
        self.calls.append((action,kw))
        return self.job if action=="claim" else True

def fixture(service="preflight",digest=None):
    source=b"%PDF- synthetic"
    return dict(id=JOB,lease=LEASE,source_b64=base64.b64encode(source).decode(),
                input_hash=digest or checksum(source),service=service,options={"ppi":300})

class WorkerTests(unittest.TestCase):
    def test_no_claim(self):
        c=FakeClient({"paused":True})
        self.assertEqual(run_once(c,lambda _:self.fail()),"Queue paused in Ditto")
        self.assertEqual(c.calls,[("claim",{})])
    def test_processing_and_base64(self):
        c=FakeClient(fixture())
        def process(job):
            self.assertEqual(job["source"],b"%PDF- synthetic")
            return {"status":"review","report":{"warnings":["check"]},"preview":b"png"}
        self.assertEqual(run_once(c,process),"Last job: review")
        p=c.calls[1][1]
        self.assertEqual((p["p_job"],p["p_lease"],p["p_preview"]),(JOB,LEASE,"cG5n"))
        self.assertIsNone(p["p_result"])
    def test_bad_hash(self):
        c=FakeClient(fixture(digest="bad"))
        self.assertEqual(run_once(c,lambda _:self.fail()),"Last job: failed")
        self.assertIn("integrity",c.calls[1][1]["p_error"])
    def test_vector_never_launched(self):
        c=FakeClient(fixture(service="vectorize"))
        self.assertEqual(run_once(c,lambda _:self.fail()),"Last job: failed")
    def test_controller_paused_on_start(self):
        c=Controller(FakeClient({}))
        self.assertTrue(c.snapshot()["paused"])
        c.control("start");self.assertFalse(c.snapshot()["paused"])
        c.control("pause");self.assertTrue(c.snapshot()["paused"])
    def test_tls_and_project_url(self):
        for url in ("http://example.org","https://example.org/a","https://user@example.org","https://example.org?x=1"):
            with self.assertRaises(ValueError):Client(url,"key",ORG)
        self.assertEqual(Client("https://example.org","key",ORG).org,ORG)

if __name__=="__main__":unittest.main()
