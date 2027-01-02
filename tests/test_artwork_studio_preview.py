"""HTTP integration test of the synthetic, loopback-only preview."""
import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from artwork_studio.preview import handler
from artwork_studio.queue import Queue

class PreviewTests(unittest.TestCase):
    def test_round_trip(self):
        with tempfile.TemporaryDirectory() as temp:
            queue=Queue(Path(temp)/"preview.sqlite")
            token="test-only-token"
            server=ThreadingHTTPServer(("127.0.0.1",0),handler(queue,token,"placeholder"))
            port=server.server_address[1]
            server.RequestHandlerClass=handler(queue,token,f"127.0.0.1:{port}")
            thread=threading.Thread(target=server.serve_forever,daemon=True)
            thread.start()
            base=f"http://127.0.0.1:{port}"
            def get(path):
                with urlopen(base+path,timeout=5) as r:return r.read()
            def post(path,data,session=token):
                req=Request(base+path,data=json.dumps(data).encode(),headers={"Content-Type":"application/json","X-Studio-Token":session})
                with urlopen(req,timeout=5) as r:return json.loads(r.read())
            try:
                self.assertIn(b"Artwork Studio",get("/"))
                with self.assertRaises(HTTPError):post("/jobs",{"service":"preflight"},session="wrong")
                job=post("/jobs",{"service":"bleed","options":{"width":3.5,"height":2,"bleed":.125,"ppi":300}})
                self.assertEqual(job["status"],"queued")
                self.assertEqual(post("/jobs",{"service":"bleed","options":{"width":3.5,"height":2,"bleed":.125,"ppi":300}})["id"],job["id"])
                self.assertTrue(post("/control",{"paused":True})["paused"])
                self.assertIsNone(post("/run",{}))
                self.assertEqual(json.loads(get("/control"))["counts"]["queued"],1)
                self.assertFalse(post("/control",{"paused":False})["paused"])
                result=post("/run",{})
                self.assertEqual(result["status"],"review",result)
                self.assertTrue(get("/preview/"+job["id"]+"/original").startswith(b"\x89PNG"))
                self.assertTrue(get("/preview/"+job["id"]+"/result").startswith(b"\x89PNG"))
                with self.assertRaises(HTTPError):get("/download/"+job["id"])
                approved=post("/approve",{"id":job["id"],"revision":1,"hash":result["result_hash"],"operator_reviewed":True})
                self.assertEqual(approved["status"],"approved")
                self.assertTrue(get("/download/"+job["id"]).startswith(b"%PDF"))
            finally:
                server.shutdown();server.server_close();thread.join()

if __name__=="__main__":unittest.main()
