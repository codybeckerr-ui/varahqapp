"""One-command local test launcher. No login, cloud setup, or installed app changes."""
import os
from pathlib import Path
import subprocess
import sys
import threading
import time
import webbrowser
from queue import Queue,Empty
from .cloud_worker import LocalSandboxClient, serve

ROOT=Path(__file__).resolve().parent.parent
SERVER=ROOT/"artwork_studio/cloud/testdb/sandbox.mjs"

def main():
    proc=subprocess.Popen(["node",str(SERVER)],cwd=ROOT,
        env={**os.environ,"DITTO_PYTHON":sys.executable},
        stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,bufsize=1)
    lines=Queue()
    def read():
        for line in proc.stdout:
            lines.put(line.strip())
    threading.Thread(target=read,daemon=True).start()
    values={}
    try:
        deadline=time.monotonic()+45
        while time.monotonic()<deadline:
            try:line=lines.get(timeout=.25)
            except Empty:
                if proc.poll() is not None:raise RuntimeError("Sandbox exited. Check Node and available local ports.")
                continue
            if ": " in line:
                key,value=line.split(": ",1)
                values[key]=value
            if line.startswith("Stop with Ctrl+C"):break
        required=("Dashboard","Worker URL","Worker workspace","Worker pairing code")
        if not all(k in values for k in required):raise RuntimeError("Sandbox did not start. Check dependencies and port 8790.")
        print("Local test dashboard:",values["Dashboard"],flush=True)
        print("Open the test dashboard, download its synthetic card, and submit it. Resume the test queue and start the Mac worker in the second window.",flush=True)
        worker=LocalSandboxClient(values["Worker URL"],values["Worker pairing code"],values["Worker workspace"])
        worker.rpc("ping",p_state="paused")
        webbrowser.open(values["Dashboard"])
        serve(worker,8766,open_browser=True)
    finally:
        proc.terminate()
        try:proc.wait(timeout=10)
        except subprocess.TimeoutExpired:proc.kill();proc.wait()
        proc.stdout.close()

if __name__=="__main__":
    main()
