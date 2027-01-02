"""Loopback-only, synthetic fixture dashboard. Never deploy this HTTP server."""
import argparse
import hmac
import json
import secrets
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse
import fitz
from .queue import Queue, QueueError
from .services import normalize, pdf_document, preview
from .worker import run_once

TENANT="local-demo"
HTML=Path(__file__).with_name("pilot_ui.html")


def fixture():
    with fitz.open() as doc:
        p=doc.new_page(width=252,height=144)
        p.draw_rect(p.rect,fill=(.035,.24,.19),color=None)
        p.insert_text((24,49),"NORTHLINE",fontsize=21,color=(1,1,1))
        p.draw_line((24,62),(228,62),color=(.46,.77,.65),width=.5)
        p.insert_text((24,82),"Morgan Lee",fontsize=12,color=(1,1,1))
        p.insert_text((24,100),"Sample artwork only",fontsize=9,color=(.78,.86,.82))
        return doc.tobytes(no_new_id=True)


def handler(queue, token, allowed_host):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def respond(self,status,payload,content_type="application/json",disposition=None):
            self.send_response(status)
            self.send_header("Content-Type",content_type)
            self.send_header("Cache-Control","no-store")
            self.send_header("X-Content-Type-Options","nosniff")
            self.send_header("X-Frame-Options","DENY")
            self.send_header("Content-Security-Policy","default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
            if disposition:self.send_header("Content-Disposition",disposition)
            self.send_header("Content-Length",str(len(payload)))
            self.end_headers();self.wfile.write(payload)

        def send_json(self,status,payload):
            self.respond(status,json.dumps(payload).encode())

        def verify(self,post=False):
            if self.headers.get("Host")!=allowed_host:
                raise QueueError("Invalid local host.")
            if post:
                if not hmac.compare_digest(self.headers.get("X-Studio-Token",""),token):
                    raise QueueError("Invalid local session.")
                if self.headers.get("Origin") not in (None,"http://"+allowed_host):
                    raise QueueError("Invalid origin.")
                if self.headers.get("Content-Type")!="application/json":
                    raise QueueError("JSON required.")

        def do_GET(self):
            try:
                self.verify()
                path=urlparse(self.path).path
                if path=="/":
                    self.respond(200,HTML.read_text().replace("__SESSION_TOKEN__",token).encode(),"text/html; charset=utf-8")
                elif path=="/control":
                    self.send_json(200,queue.control())
                elif path=="/jobs":
                    self.send_json(200,queue.list(TENANT))
                elif path.startswith("/preview/"):
                    _,_,ident,kind=path.split("/")
                    if kind=="original":
                        with pdf_document(queue.original(TENANT,ident)) as doc:
                            payload=preview(doc)
                    elif kind=="result":
                        payload=queue.artifact(TENANT,ident,"preview")
                    else:raise QueueError("Unknown preview.")
                    self.respond(200,payload,"image/png")
                elif path.startswith("/download/"):
                    ident=path.split("/")[-1]
                    self.respond(200,queue.artifact(TENANT,ident,"result"),"application/pdf","attachment; filename=prepared-artwork.pdf")
                else:self.send_json(404,{"error":"Not found."})
            except (ValueError,QueueError):
                self.send_json(400,{"error":"File or request unavailable."})

        def do_POST(self):
            try:
                self.verify(True)
                n=int(self.headers.get("Content-Length","0"))
                if not 0<n<=8192:raise QueueError("Request is too large.")
                data=json.loads(self.rfile.read(n))
                if not isinstance(data,dict):raise QueueError("Invalid request.")
                if self.path=="/jobs":
                    service=data.get("service")
                    opts=normalize(service,data.get("options",{}))
                    result=queue.enqueue(TENANT,"synthetic-business-card.pdf",fixture(),service,opts)
                elif self.path=="/control":
                    result=queue.set_paused(data.get("paused"))
                elif self.path=="/run":
                    result=run_once(queue)
                elif self.path=="/approve":
                    queue.approve(TENANT,data.get("id"),data.get("revision"),data.get("hash"),
                                  operator_reviewed=data.get("operator_reviewed") is True)
                    result=queue.get(TENANT,data.get("id"))
                elif self.path=="/retry":
                    queue.retry(TENANT,data.get("id"));result=queue.get(TENANT,data.get("id"))
                elif self.path=="/cancel":
                    queue.cancel(TENANT,data.get("id"));result=queue.get(TENANT,data.get("id"))
                else:
                    self.send_json(404,{"error":"Not found."});return
                self.send_json(200,result)
            except (QueueError,ValueError,TypeError) as exc:
                self.send_json(400,{"error":str(exc)[:240]})
    return Handler


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--db",required=True,type=Path)
    p.add_argument("--port",type=int,default=8787)
    a=p.parse_args()
    if not 1024<=a.port<=65535:p.error("Choose an unprivileged port.")
    host=f"127.0.0.1:{a.port}"
    print(f"Fixture-only Artwork Studio: http://{host}",flush=True)
    server=ThreadingHTTPServer(("127.0.0.1",a.port),handler(Queue(a.db),secrets.token_hex(32),host))
    server.serve_forever()


if __name__=="__main__":
    main()
