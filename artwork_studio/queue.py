"""Durable, local-only queue for validating the Artwork Studio contract.

The production queue must use authenticated, tenant-scoped cloud storage and
database transactions. This SQLite store deliberately does not connect to Ditto
or PIOT. The only caller of worker methods is the trusted local pilot.
"""
import hashlib
import json
import sqlite3
import time
import uuid
from contextlib import contextmanager
from pathlib import Path

MAX_INPUT = 5 * 1024 * 1024
MAX_RESULT = 20 * 1024 * 1024
MAX_ATTEMPTS = 3
SERVICES = frozenset({"preflight", "bleed", "vectorize"})
RECIPE = "studio-pilot-1"


class QueueError(ValueError):
    pass


def checksum(data):
    return hashlib.sha256(data).hexdigest()


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)


class Queue:
    def __init__(self, db_path):
        self.path = Path(db_path)
        self.path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with self.transaction() as db:
            db.execute("""CREATE TABLE IF NOT EXISTS jobs (
                id TEXT PRIMARY KEY, tenant TEXT NOT NULL, filename TEXT NOT NULL,
                service TEXT NOT NULL, options TEXT NOT NULL, recipe TEXT NOT NULL,
                input_hash TEXT NOT NULL, source BLOB NOT NULL, request_key TEXT NOT NULL,
                status TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1,
                attempts INTEGER NOT NULL DEFAULT 0, lease TEXT, expires REAL,
                report TEXT, result BLOB, result_hash TEXT, approved_hash TEXT,
                preview BLOB, error TEXT, created REAL NOT NULL,
                UNIQUE(tenant, request_key))""")
            db.execute("CREATE TABLE IF NOT EXISTS controls (id INTEGER PRIMARY KEY CHECK(id=1), paused INTEGER NOT NULL CHECK(paused IN (0,1)))")
            db.execute("INSERT OR IGNORE INTO controls(id,paused) VALUES(1,0)")
        self.path.chmod(0o600)

    @contextmanager
    def transaction(self):
        db = sqlite3.connect(self.path, timeout=10, isolation_level=None)
        db.row_factory = sqlite3.Row
        try:
            db.execute("BEGIN IMMEDIATE")
            yield db
            db.commit()
        except BaseException:
            db.rollback()
            raise
        finally:
            db.close()

    @staticmethod
    def _public(row):
        d = dict(row)
        for key in ("source", "result", "preview", "lease", "expires", "request_key"):
            d.pop(key, None)
        d["has_output"] = bool(row["result_hash"])
        d["has_preview"] = row["preview"] is not None
        d["options"] = json.loads(d["options"])
        d["report"] = json.loads(d["report"]) if d["report"] else None
        return d

    def enqueue(self, tenant, filename, source, service, options):
        if not tenant or service not in SERVICES or not isinstance(source, bytes):
            raise QueueError("Invalid request.")
        if not 0 < len(source) <= MAX_INPUT:
            raise QueueError("Use a file no larger than 5 MB.")
        filename = Path(filename).name
        if not filename or len(filename) > 180 or any(ord(c) < 32 for c in filename):
            raise QueueError("Invalid filename.")
        options_json = canonical(options)
        fp = checksum(source)
        key = checksum(canonical([service, options, fp, RECIPE]).encode())
        with self.transaction() as db:
            existing = db.execute("SELECT * FROM jobs WHERE tenant=? AND request_key=?",
                                  (tenant, key)).fetchone()
            if existing:
                return self._public(existing)
            ident = str(uuid.uuid4())
            db.execute("""INSERT INTO jobs
                (id,tenant,filename,service,options,recipe,input_hash,source,request_key,status,created)
                VALUES(?,?,?,?,?,?,?,?,?,'queued',?)""",
                (ident,tenant,filename,service,options_json,RECIPE,fp,source,key,time.time()))
            return self._public(db.execute("SELECT * FROM jobs WHERE id=?", (ident,)).fetchone())

    def list(self, tenant):
        with self.transaction() as db:
            return [self._public(row) for row in db.execute(
                "SELECT * FROM jobs WHERE tenant=? ORDER BY created DESC LIMIT 100", (tenant,))]

    def get(self, tenant, ident):
        with self.transaction() as db:
            row = db.execute("SELECT * FROM jobs WHERE tenant=? AND id=?", (tenant,ident)).fetchone()
            if row is None:
                raise QueueError("Job not found.")
            return self._public(row)

    def control(self):
        with self.transaction() as db:
            paused=bool(db.execute("SELECT paused FROM controls WHERE id=1").fetchone()[0])
            counts={r["status"]:r["count"] for r in db.execute("SELECT status,count(*) AS count FROM jobs GROUP BY status")}
            row=db.execute("SELECT * FROM jobs WHERE status='processing' LIMIT 1").fetchone()
            return {"paused":paused,"counts":counts,"active":self._public(row) if row else None,
                    "mode":"local fixture pilot"}

    def set_paused(self,paused):
        if type(paused) is not bool:
            raise QueueError("Choose pause or resume.")
        with self.transaction() as db:
            db.execute("UPDATE controls SET paused=? WHERE id=1", (int(paused),))
        return self.control()

    def claim(self, now=None, lease_seconds=120):
        now = time.time() if now is None else now
        with self.transaction() as db:
            db.execute("""UPDATE jobs SET status=CASE WHEN attempts>=? THEN 'failed' ELSE 'queued' END,
                          lease=NULL, expires=NULL, error='Worker lease expired.'
                          WHERE status='processing' AND expires<=?""", (MAX_ATTEMPTS,now))
            # Pausing stops new claims, but never interrupts work in progress.
            if db.execute("SELECT paused FROM controls WHERE id=1").fetchone()[0]:
                return None
            # Deliberately one processing job per local pilot, even with multiple workers.
            if db.execute("SELECT 1 FROM jobs WHERE status='processing' LIMIT 1").fetchone():
                return None
            row = db.execute("SELECT * FROM jobs WHERE status='queued' ORDER BY created,id LIMIT 1").fetchone()
            if row is None:
                return None
            lease = uuid.uuid4().hex
            db.execute("""UPDATE jobs SET status='processing', attempts=attempts+1, lease=?, expires=?, error=NULL
                          WHERE id=?""", (lease,now+lease_seconds,row["id"]))
            new = dict(db.execute("SELECT * FROM jobs WHERE id=?", (row["id"],)).fetchone())
            new["options"] = json.loads(new["options"])
            return new

    def heartbeat(self, ident, revision, lease, now=None, lease_seconds=120):
        now = time.time() if now is None else now
        with self.transaction() as db:
            updated = db.execute("""UPDATE jobs SET expires=? WHERE id=? AND revision=? AND lease=?
                AND status='processing' AND expires>?""",(now+lease_seconds,ident,revision,lease,now)).rowcount
            return bool(updated)

    def finish(self, ident, revision, lease, status, report=None, result=None, preview=None, error=None, now=None):
        now = time.time() if now is None else now
        if status not in {"ready", "review", "blocked", "failed"}:
            raise QueueError("Invalid completion status.")
        if status in {"blocked","failed"} and (result or preview):
            raise QueueError("Failed or blocked jobs cannot publish artifacts.")
        if result is not None and (not isinstance(result, bytes) or not 0 < len(result) <= MAX_RESULT):
            raise QueueError("Invalid output.")
        if preview is not None and (not isinstance(preview,bytes) or not preview.startswith(b"\x89PNG\r\n\x1a\n") or len(preview)>MAX_INPUT):
            raise QueueError("Invalid preview.")
        if status in {"ready","review"} and report is None:
            raise QueueError("A check report is required.")
        result_hash = checksum(result) if result is not None else None
        with self.transaction() as db:
            changed = db.execute("""UPDATE jobs SET status=?, report=?, result=?, result_hash=?, preview=?,
                error=?, lease=NULL,expires=NULL,approved_hash=NULL
                WHERE id=? AND revision=? AND lease=? AND status='processing' AND expires>?""",
                (status,canonical(report) if report is not None else None,result,result_hash,preview,error,
                 ident,revision,lease,now)).rowcount
            if changed != 1:
                raise QueueError("Stale or expired completion.")

    def retry(self, tenant, ident):
        with self.transaction() as db:
            changed = db.execute("""UPDATE jobs SET status='queued', revision=revision+1, attempts=0,
                report=NULL,result=NULL,result_hash=NULL,preview=NULL,error=NULL,approved_hash=NULL
                WHERE tenant=? AND id=? AND status IN ('blocked','failed','cancelled')""",(tenant,ident)).rowcount
            if changed != 1:
                raise QueueError("Job cannot be retried.")

    def cancel(self, tenant, ident):
        with self.transaction() as db:
            changed = db.execute("""UPDATE jobs SET status='cancelled', lease=NULL,expires=NULL
                WHERE tenant=? AND id=? AND status IN ('queued','processing')""",(tenant,ident)).rowcount
            if changed != 1:
                raise QueueError("Job cannot be cancelled.")

    def approve(self, tenant, ident, revision, result_hash, *, operator_reviewed=False):
        # Local simulation of distinct operator and customer gate. The cloud service
        # must enforce operator review using a separately authenticated role and audit row.
        with self.transaction() as db:
            row = db.execute("SELECT * FROM jobs WHERE tenant=? AND id=?", (tenant,ident)).fetchone()
            if not row or row["revision"] != revision or not result_hash or row["result_hash"] != result_hash:
                raise QueueError("Output has changed or is unavailable.")
            if row["status"] != "ready" and not (row["status"]=="review" and operator_reviewed is True):
                raise QueueError("Operator review is required.")
            db.execute("UPDATE jobs SET status='approved',approved_hash=? WHERE id=?", (result_hash,ident))

    def artifact(self, tenant, ident, kind):
        with self.transaction() as db:
            row = db.execute("SELECT * FROM jobs WHERE tenant=? AND id=?", (tenant,ident)).fetchone()
            if row is None:
                raise QueueError("Job not found.")
            if kind == "preview" and row["preview"] is not None:
                return row["preview"]
            if kind == "result" and row["status"]=="approved" and row["result_hash"] and row["result_hash"]==row["approved_hash"]:
                if checksum(row["result"]) != row["result_hash"]:
                    raise QueueError("Output integrity check failed.")
                return row["result"]
            raise QueueError("Artifact is not available.")

    def original(self,tenant,ident):
        with self.transaction() as db:
            row = db.execute("SELECT source,input_hash FROM jobs WHERE tenant=? AND id=?", (tenant,ident)).fetchone()
            if not row or checksum(row["source"])!=row["input_hash"]:
                raise QueueError("Original unavailable.")
            return row["source"]
