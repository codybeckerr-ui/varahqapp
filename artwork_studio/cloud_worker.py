"""Opt-in connection for a disposable Ditto database and synthetic files only.

No service role, filesystem watches, PIOT paths, application automation or
permanent credential storage. One job at a time, paused on start and after errors.
"""
import argparse
import base64
import getpass
import json
import secrets
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit
from urllib.request import Request, urlopen, HTTPRedirectHandler, build_opener
from urllib.error import HTTPError
from .queue import QueueError, MAX_INPUT, checksum

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

class Client:
    def __init__(self, url, key, org):
        parts=urlsplit(url)
        if parts.scheme!="https" or not parts.hostname or parts.username or parts.password or parts.port or parts.query or parts.fragment or parts.path not in ("","/"):
            raise ValueError("Use a dedicated HTTPS Supabase project URL.")
        if parts.hostname=="wzgfzopxltgfkejpofat.supabase.co":
            raise ValueError("The pilot refuses the live Ditto project.")
        self.url=url.rstrip("/")
        self.key=key
        self.org=str(uuid.UUID(org))
        self.access=None
        self.refresh_token=None
        self.expiry=0
        self.opener=build_opener(NoRedirect())

    def post(self,path,body,auth=False):
        headers={"apikey":self.key,"Content-Type":"application/json","Accept":"application/json"}
        if auth:
            if time.time()>=self.expiry-60:
                self.authenticate({"refresh_token":self.refresh_token},"refresh_token")
            headers["Authorization"]="Bearer "+self.access
        req=Request(self.url+path,data=json.dumps(body,allow_nan=False).encode(),headers=headers,method="POST")
        try:
            with self.opener.open(req,timeout=60) as resp:
                raw=resp.read(35*1024*1024+1)
                if len(raw)>35*1024*1024:
                    raise ValueError("Response exceeds pilot size limit.")
                return json.loads(raw)
        except HTTPError as e:
            # Avoid logging response bodies or tokens.
            raise RuntimeError(f"Connection rejected (HTTP {e.code}). Check workspace/worker authorization.") from None

    def authenticate(self,body,grant="password"):
        data=self.post("/auth/v1/token?grant_type="+grant,body)
        self.access=data["access_token"]
        self.refresh_token=data["refresh_token"]
        self.expiry=time.time()+int(data.get("expires_in",3600))

    def rpc(self,action,**params):
        return self.post("/rest/v1/rpc/artwork_pilot_"+action,{"p_org":self.org,**params},auth=True)


class LocalSandboxClient:
    """Explicit loopback-only test client; no production auth or secrets."""
    def __init__(self,url,token,org):
        parts=urlsplit(url)
        if parts.scheme!="http" or parts.hostname!="127.0.0.1" or parts.port is None or parts.username or parts.password or parts.path not in ("","/") or parts.query or parts.fragment:
            raise ValueError("Local test connection must be http://127.0.0.1:PORT")
        self.url=url.rstrip("/")
        self.org=str(uuid.UUID(org))
        self.token=token
        self.opener=build_opener(NoRedirect())

    def rpc(self,action,**params):
        req=Request(self.url+"/worker/rpc",data=json.dumps({"action":action,"args":{"p_org":self.org,**params}},allow_nan=False).encode(),
                    headers={"Authorization":"Bearer "+self.token,"Content-Type":"application/json"},method="POST")
        try:
            with self.opener.open(req,timeout=60) as response:
                raw=response.read(35*1024*1024+1)
                if len(raw)>35*1024*1024:
                    raise ValueError("Local response exceeds pilot size limit")
                return json.loads(raw)
        except HTTPError as e:
            raise RuntimeError(f"Local sandbox rejected request (HTTP {e.code})") from None


def encode(data):
    return base64.b64encode(data).decode() if data is not None else None


def run_once(client,processor=None):
    if processor is None:
        from .services import process
        processor=process
    claimed=client.rpc("claim")
    if not claimed.get("id"):
        return "Queue paused in Ditto" if claimed.get("paused") else "Waiting for work"
    # All accepted files are synthetic test fixtures. The SQL pilot must never
    # be enabled for customer uploads before parser isolation/file scanning.
    job_id=str(uuid.UUID(claimed["id"]))
    lease=str(uuid.UUID(claimed["lease"]))
    try:
        data=base64.b64decode("".join(claimed["source_b64"].split()),validate=True)
        if not 0<len(data)<=MAX_INPUT or checksum(data)!=claimed["input_hash"]:
            raise QueueError("Original integrity check failed.")
        if claimed["service"] not in ("preflight","bleed"):
            raise QueueError("Recipe not authorized for this worker.")
        output=processor({**claimed,"source":data})
    except QueueError as e:
        output={"status":"failed","error":str(e)[:500]}
    except Exception:
        output={"status":"failed","error":"Processing error. Inspect the isolated developer environment."}
    if output["status"] not in ("review","ready","failed"):
        output={"status":"failed","error":"Unsupported processor status."}
    client.rpc("finish",p_job=job_id,p_lease=lease,p_status=output["status"],
               p_report=output.get("report"),p_error=output.get("error"),
               p_result=encode(output.get("result")),p_preview=encode(output.get("preview")))
    return "Last job: "+output["status"]


CONTROL_HTML=r"""<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><meta name=referrer content=no-referrer><title>Ditto · Artwork Worker</title>
<style>body{font:16px system-ui;color:#193333;background:#f2f7f6;margin:0}main{max-width:700px;margin:45px auto;padding:24px}section{background:white;border:1px solid #d7e6e4;border-radius:16px;padding:24px;margin:20px 0}h1{font-size:30px}button{background:#096966;color:white;border:0;padding:12px 18px;border-radius:9px;font:inherit;cursor:pointer}button.secondary{background:#e7efee;color:#204a48}button:disabled{opacity:.45}p{line-height:1.5}.muted{color:#536b69}</style>
<main><h1>Artwork Worker</h1><p class=muted>Ditto · isolated test connection</p><section><h2 id=state>Checking connection…</h2><p id=detail role=status></p><p id=last class=muted></p><button id=start>Start processing</button> <button id=pause class=secondary>Pause after current job</button></section><section><h2>Safety</h2><p>Only synthetic PDF checks and bleed. VectorCraft and PhotoCraft are not connected. No files are written into your existing automation folders.</p><p>Closing this tab does not stop the worker. Press Ctrl+C in Terminal to stop it.</p></section></main>
<script>(()=>{const root=location.pathname.replace(/\/$/,'');const el=id=>document.getElementById(id);async function refresh(){try{const r=await fetch(root+'/status',{cache:'no-store'});if(!r.ok)throw Error();const s=await r.json();el('state').textContent=s.running?'Processing / checking queue':s.paused?'Paused':'Ready';el('detail').textContent=s.detail;el('last').textContent=s.last;el('start').disabled=!s.paused;el('pause').disabled=s.paused}catch{el('state').textContent='Worker disconnected';el('start').disabled=el('pause').disabled=true}}
async function control(action){await fetch(root+'/'+action,{method:'POST',headers:{'X-Ditto-Control':'1'}});await refresh()}el('start').onclick=()=>control('start');el('pause').onclick=()=>control('pause');refresh();setInterval(refresh,2000)})()</script></html>"""


class Controller:
    def __init__(self,client):
        self.client=client
        self.lock=threading.Lock()
        self.paused=True
        self.running=False
        self.detail="Authenticated. Paused until you start processing."
        self.last=""
        self.stop=threading.Event()
        self.wake=threading.Event()

    def snapshot(self):
        with self.lock:
            return dict(paused=self.paused,running=self.running,detail=self.detail,last=self.last)

    def control(self,action):
        with self.lock:
            self.paused=action!="start"
            self.detail="Pausing after current job" if self.running and self.paused else "Paused" if self.paused else "Checking Ditto queue"
        self.wake.set()

    def loop(self):
        while not self.stop.is_set():
            with self.lock:
                should_run=not self.paused
                if should_run:
                    self.running=True
            if should_run:
                try:
                    message=run_once(self.client)
                    with self.lock:
                        if message.startswith("Last job:"):
                            self.last=message
                        self.detail=message
                except Exception:
                    with self.lock:
                        self.paused=True
                        self.detail="Connection or processing failed. Paused for your review; restart only after checking the connection."
                finally:
                    with self.lock:
                        self.running=False
            else:
                # Heartbeat while locally paused; do not acquire a job.
                try:
                    self.client.rpc("ping",p_state="paused")
                except Exception:
                    with self.lock:
                        self.detail="Worker connection unavailable; still paused."
            self.wake.wait(10)
            self.wake.clear()


def serve(client,port,open_browser=False):
    controller=Controller(client)
    secret=secrets.token_urlsafe(32)
    root="/"+secret
    origin=f"http://127.0.0.1:{port}"
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*args): pass
        def send(self,status,body,kind="application/json"):
            self.send_response(status);self.send_header("Content-Type",kind)
            self.send_header("Content-Length",str(len(body)));self.send_header("Cache-Control","no-store")
            self.send_header("Referrer-Policy","no-referrer");self.send_header("X-Content-Type-Options","nosniff")
            self.send_header("Content-Security-Policy","default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")
            self.end_headers();self.wfile.write(body)
        def valid(self):
            return self.headers.get("Host")==f"127.0.0.1:{port}"
        def do_GET(self):
            if self.valid() and self.path==root:
                self.send(200,CONTROL_HTML.encode(),"text/html; charset=utf-8")
            elif self.valid() and self.path==root+"/status":
                self.send(200,json.dumps(controller.snapshot()).encode())
            else:self.send(404,b'{}')
        def do_POST(self):
            if not self.valid() or self.headers.get("Origin")!=origin or self.headers.get("X-Ditto-Control")!="1":
                return self.send(403,b'{}')
            if self.path not in (root+"/start",root+"/pause"):
                return self.send(404,b'{}')
            controller.control(self.path.rsplit("/",1)[-1]);self.send(200,b'{}')
    with ThreadingHTTPServer(("127.0.0.1",port),Handler) as http:
        thread=threading.Thread(target=controller.loop)
        thread.start()
        print("Open the local control center:",origin+root,flush=True)
        if open_browser:
            import webbrowser
            threading.Timer(.25,lambda:webbrowser.open(origin+root)).start()
        try:http.serve_forever()
        except KeyboardInterrupt:pass
        finally:
            controller.stop.set();controller.wake.set();thread.join()


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url",required=True,help="Disposable Supabase project HTTPS URL")
    parser.add_argument("--org",required=True,help="Synthetic workspace UUID")
    parser.add_argument("--port",type=int,default=8766)
    parser.add_argument("--synthetic-only",action="store_true",required=True)
    parser.add_argument("--local-sandbox",action="store_true",help="Explicitly pair with the loopback-only test SQL service")
    args=parser.parse_args()
    if args.local_sandbox:
        client=LocalSandboxClient(args.url,getpass.getpass("Local worker pairing code: "),args.org)
        client.rpc("ping",p_state="paused")
        serve(client,args.port)
        return
    key=getpass.getpass("Publishable/anon key (never service role): ")
    if key.startswith("sb_secret_"):
        parser.error("Do not use a secret key.")
    if key.count(".")==2:
        try:
            part=key.split(".")[1]
            claims=json.loads(base64.urlsafe_b64decode(part+"="*(-len(part)%4)))
            if claims.get("role")!="anon":parser.error("Use an anon/publishable key only.")
        except Exception:parser.error("Invalid anon key.")
    elif not key.startswith("sb_publishable_"):parser.error("Use an anon/publishable key only.")
    client=Client(args.url,key,args.org)
    client.authenticate({"email":input("Dedicated worker account email: ").strip(),"password":getpass.getpass("Worker password: ")})
    serve(client,args.port)

if __name__=="__main__":
    main()
