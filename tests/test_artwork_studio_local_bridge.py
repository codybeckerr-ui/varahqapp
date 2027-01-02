"""Actual local HTTP bridge > Postgres WASM > Python processing > approved bytes."""
import base64
import json
import os
from pathlib import Path
import select
import socket
import subprocess
import sys
import time
import unittest
from urllib.parse import urlsplit
from urllib.request import Request,urlopen
from urllib.error import HTTPError
from artwork_studio.cloud_worker import LocalSandboxClient, Client, run_once
from artwork_studio.queue import checksum

ROOT=Path(__file__).resolve().parent.parent
DIR=ROOT/"artwork_studio/cloud/testdb"

class LocalBridgeTest(unittest.TestCase):
    def test_hosted_client_refuses_live_supabase(self):
        with self.assertRaises(ValueError):
            Client("https://wzgfzopxltgfkejpofat.supabase.co","unused","10000000-0000-4000-8000-000000000001")
    def test_local_client_refuses_non_loopback(self):
        with self.assertRaises(ValueError):
            LocalSandboxClient("https://example.com","unused","10000000-0000-4000-8000-000000000001")
    @unittest.skipUnless((DIR/"node_modules/@electric-sql/pglite").exists(),"Install pinned local test DB dependencies first.")
    def test_http_sql_pdf_workflow(self):
        with socket.socket() as sock:
            sock.bind(("127.0.0.1",0))
            port=sock.getsockname()[1]
        proc=subprocess.Popen(["node",str(DIR/"sandbox.mjs")],cwd=ROOT,
            env={**os.environ,"DITTO_SANDBOX_PORT":str(port),"DITTO_PYTHON":sys.executable},
            stdout=subprocess.PIPE,stderr=subprocess.STDOUT,bufsize=0)
        try:
            out=b""
            limit=time.monotonic()+30
            while b"Stop with Ctrl+C" not in out:
                if time.monotonic()>limit or proc.poll() is not None:
                    self.fail("Local test service failed to initialize")
                if select.select([proc.stdout],[],[],.2)[0]:
                    out+=os.read(proc.stdout.fileno(),4096)
            values=dict(line.split(": ",1) for line in out.decode().splitlines() if ": " in line)
            dashboard=values["Dashboard"]
            parts=urlsplit(dashboard)
            base=values["Worker URL"];org=values["Worker workspace"]
            admin_root=base+parts.path
            code=values["Worker pairing code"]
            worker=LocalSandboxClient(base,code,org)
            def admin(action,**args):
                req=Request(admin_root+"/rpc",data=json.dumps({"action":action,"args":{"p_org":org,**args}}).encode(),headers={"Content-Type":"application/json","Origin":base,"X-Ditto-Local":"1"},method="POST")
                with urlopen(req,timeout=15) as response:return json.load(response)
            with urlopen(dashboard,timeout=10) as response:
                self.assertIn(b"Artwork Studio Test",response.read())
            with urlopen(admin_root+"/shell.js",timeout=10) as response:
                script=response.read()
            subprocess.run(["node","--check"],input=script,check=True,capture_output=True)
            self.assertTrue(worker.rpc("ping",p_state="paused")["paused"])
            self.assertTrue(admin("status")["online"])
            params=admin("settings",p_kind="print")
            req=dict(p_filename="card.pdf",p_service="bleed",p_options={"kind":"print","width":3.5,"height":2,"settings_hash":params["snapshot_hash"]})
            with self.assertRaises(HTTPError):
                admin("enqueue",**req,p_source=base64.b64encode(b"%PDF- wrong").decode())
            with urlopen(admin_root+"/fixture.pdf",timeout=10) as resp:source=resp.read()
            job=admin("enqueue",**req,p_source=base64.b64encode(source).decode())
            self.assertEqual(run_once(worker),"Queue paused in Ditto")
            admin("pause",p_paused=False)
            self.assertEqual(run_once(worker),"Last job: review")
            record=admin("list")[0]
            self.assertEqual(record["id"],job["id"])
            self.assertEqual(record["input_hash"],checksum(source))
            self.assertEqual(record["settings_snapshot"]["charged_credits"],0)
            self.assertEqual(record["report"]["pages"][0]["width"],3.75)
            with self.assertRaises(HTTPError):admin("artifact",p_job=job["id"],p_kind="result")
            self.assertTrue(base64.b64decode(admin("artifact",p_job=job["id"],p_kind="preview")).startswith(b"\x89PNG"))
            admin("approve",p_job=job["id"],p_hash=record["result_hash"],p_revision=record["revision"])
            result=base64.b64decode(admin("artifact",p_job=job["id"],p_kind="result"))
            self.assertEqual(checksum(result),record["result_hash"])
        finally:
            proc.terminate()
            try:proc.wait(timeout=10)
            except subprocess.TimeoutExpired:proc.kill();proc.wait()
            proc.stdout.close()
