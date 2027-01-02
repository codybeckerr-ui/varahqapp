"""Run one local pilot job; no connection to either production platform."""
from .queue import QueueError
from .services import process


def run_once(queue):
    job=queue.claim(lease_seconds=300)
    if not job:
        return None
    try:
        output=process(job)
    except QueueError as e:
        output={"status":"failed","error":str(e)}
    except Exception:
        # Avoid exposing paths/internal error details in customer records.
        output={"status":"failed","error":"Processing failed. Inspect in the isolated developer environment."}
    queue.finish(job["id"],job["revision"],job["lease"],**output)
    return queue.get(job["tenant"],job["id"])
