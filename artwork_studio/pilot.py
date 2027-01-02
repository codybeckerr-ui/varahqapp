"""CLI for synthetic or authorized test fixtures; no cloud or local app access.

Run from the repo root with python -m artwork_studio.pilot --help.
The database should be a dedicated temporary path, never a PIOT directory.
"""
import argparse
import json
from pathlib import Path
from .queue import Queue, QueueError
from .services import normalize
from .worker import run_once


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db",required=True,type=Path)
    parser.add_argument("--tenant",default="local-demo")
    sub=parser.add_subparsers(dest="action",required=True)
    s=sub.add_parser("submit")
    s.add_argument("service",choices=["preflight","bleed","vectorize"])
    s.add_argument("file",type=Path)
    s.add_argument("--width",type=float)
    s.add_argument("--height",type=float)
    s.add_argument("--bleed",type=float,default=.125)
    s.add_argument("--ppi",type=int,default=300)
    sub.add_parser("list")
    sub.add_parser("run")
    for action in ("approve","download","cancel","retry"):
        p=sub.add_parser(action);p.add_argument("id")
        if action=="approve":
            p.add_argument("--revision",required=True,type=int)
            p.add_argument("--hash",required=True)
            p.add_argument("--operator-reviewed",action="store_true")
        if action=="download":
            p.add_argument("destination",type=Path)
    a=parser.parse_args()
    q=Queue(a.db)
    try:
        if a.action=="submit":
            if a.file.stat().st_size>5*1024*1024:
                raise QueueError("Choose a file no larger than 5 MB.")
            options=normalize(a.service,{"width":a.width,"height":a.height,"bleed":a.bleed,"ppi":a.ppi})
            out=q.enqueue(a.tenant,a.file.name,a.file.read_bytes(),a.service,options)
        elif a.action=="list":
            out=q.list(a.tenant)
        elif a.action=="run":
            out=run_once(q)
        elif a.action=="approve":
            q.approve(a.tenant,a.id,a.revision,a.hash,operator_reviewed=a.operator_reviewed)
            out=q.get(a.tenant,a.id)
        elif a.action=="download":
            payload=q.artifact(a.tenant,a.id,"result")
            with a.destination.open("xb") as target:
                target.write(payload)
            out={"saved":str(a.destination)}
        else:
            getattr(q,a.action)(a.tenant,a.id);out=q.get(a.tenant,a.id)
        print(json.dumps(out,indent=2))
    except (QueueError,OSError) as e:
        parser.exit(1,str(e)+"\n")


if __name__=="__main__":
    main()
