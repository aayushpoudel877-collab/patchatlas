"""Durable local scan queue and single-worker lifecycle."""
from contextlib import contextmanager
from datetime import datetime, timezone
from hashlib import sha256
import json
import os
from pathlib import Path
import sqlite3
import threading
from uuid import uuid4

from .policy import compile_policy
from .report import review
from .scanner import MAX_FILE, MAX_FILES, MAX_TOTAL

MAX_PENDING = 12
MAX_HISTORY = 100
MAX_REPORT_FINDINGS = 1_000
PUBLIC_FIELDS = "id, state, created_at, started_at, finished_at, file_count, summary, error"


class QueueFull(ValueError):
    pass


class RequestConflict(ValueError):
    pass


def utc_now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def encode(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=True, separators=(",", ":"))


def validate_bundle(files, policy):
    if not isinstance(files, dict) or not 1 <= len(files) <= MAX_FILES:
        raise ValueError(f"Submit between 1 and {MAX_FILES} Python files.")
    if not isinstance(policy, str):
        raise ValueError("Policy must be text.")
    compile_policy(policy)
    normalized = {}
    total = 0
    for name, source in files.items():
        if not isinstance(name, str) or not isinstance(source, str) or not 1 <= len(name) <= 512:
            raise ValueError("Map relative Python file paths to source text.")
        path = name.replace("\\", "/")
        parts = path.split("/")
        if (any(part in {"", ".", ".."} for part in parts) or ":" in path
                or any(ord(character) < 32 for character in path) or not path.lower().endswith(".py")
                or path in normalized):
            raise ValueError("Use unique relative Python file paths.")
        try:
            size = len(source.encode("utf-8"))
            path.encode("utf-8")
            policy.encode("utf-8")
        except UnicodeError as error:
            raise ValueError("Source, file paths and policy must be valid UTF-8.") from error
        if size > MAX_FILE:
            raise ValueError("Each file must fit within the 160 KB source limit.")
        total += size
        if total > MAX_TOTAL:
            raise ValueError("The source bundle exceeds the 3 MB limit.")
        normalized[path] = source
    return normalized


@contextmanager
def worker_lock(path):
    """The OS releases this advisory lock if the process exits unexpectedly."""
    with path.with_suffix(path.suffix + ".lock").open("a+b") as handle:
        handle.seek(0, 2)
        if not handle.tell():
            handle.write(b"\0")
            handle.flush()
        handle.seek(0)
        try:
            if os.name == "nt":
                import msvcrt
                msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as error:
            raise ValueError("This database already has an active PatchAtlas worker.") from error
        yield


class ScanStore:
    def __init__(self, database):
        self.database = Path(database).expanduser().resolve()
        self.database.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with self.connect() as db:
            db.execute("""
                CREATE TABLE IF NOT EXISTS scan_job (
                    id TEXT PRIMARY KEY,
                    state TEXT NOT NULL CHECK (state IN ('queued','running','succeeded','failed')),
                    created_at TEXT NOT NULL, started_at TEXT, finished_at TEXT,
                    file_count INTEGER NOT NULL,
                    request_key TEXT UNIQUE, request_digest TEXT,
                    payload TEXT, summary TEXT, report TEXT, error TEXT
                )
            """)
            db.execute("CREATE INDEX IF NOT EXISTS job_state_created ON scan_job(state, created_at, id)")
            db.execute("CREATE INDEX IF NOT EXISTS job_created ON scan_job(created_at, id)")

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.database, timeout=5)
        db.row_factory = sqlite3.Row
        try:
            db.execute("PRAGMA secure_delete = ON")
            with db:
                yield db
        finally:
            db.close()

    def enqueue(self, files, policy, request_key=None):
        payload = encode({"files": validate_bundle(files, policy), "policy": policy})
        digest = sha256(payload.encode("ascii")).hexdigest() if request_key else None
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            if request_key:
                prior = db.execute("SELECT id, request_digest FROM scan_job WHERE request_key = ?",
                                   (request_key,)).fetchone()
                if prior is not None:
                    if prior["request_digest"] != digest:
                        raise RequestConflict("This idempotency key belongs to a different scan.")
                    return prior["id"]
            pending = db.execute("SELECT count(*) FROM scan_job WHERE state IN ('queued','running')").fetchone()[0]
            if pending >= MAX_PENDING:
                raise QueueFull("The scan queue is full. Wait for a job to finish.")
            identifier = str(uuid4())
            db.execute("""
                INSERT INTO scan_job (id,state,created_at,file_count,request_key,request_digest,payload)
                VALUES (?, 'queued', ?, ?, ?, ?, ?)
            """, (identifier, utc_now(), len(files), request_key, digest, payload))
        return identifier

    def get(self, identifier):
        with self.connect() as db:
            row = db.execute(f"SELECT {PUBLIC_FIELDS}, report FROM scan_job WHERE id = ?",
                             (identifier,)).fetchone()
        return self.decode(row) if row else None

    def recent(self):
        with self.connect() as db:
            rows = db.execute(f"""
                SELECT {PUBLIC_FIELDS} FROM scan_job
                ORDER BY created_at DESC, id DESC LIMIT ?
            """, (MAX_HISTORY,)).fetchall()
        return [self.decode(row) for row in rows]

    @staticmethod
    def decode(row):
        result = dict(row)
        for key in ("summary", "report"):
            if key in result and result[key] is not None:
                result[key] = json.loads(result[key])
        return result

    def recover(self):
        with self.connect() as db:
            db.execute("UPDATE scan_job SET state = 'queued', started_at = NULL WHERE state = 'running'")

    def claim(self):
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            job = db.execute("SELECT id,payload FROM scan_job WHERE state = 'queued' "
                             "ORDER BY created_at, rowid LIMIT 1").fetchone()
            if job is not None:
                db.execute("UPDATE scan_job SET state = 'running', started_at = ? WHERE id = ?",
                           (utc_now(), job["id"]))
        return job

    def finish(self, identifier, result=None):
        summary = None
        if result is not None:
            summary = encode({"gate": result["gate"], "findings": len(result["findings"]),
                              "scanned": result["scanned"], "diagnostics": len(result["diagnostics"])})
        with self.connect() as db:
            changed = db.execute("""
                UPDATE scan_job SET state = ?, finished_at = ?, payload = NULL,
                    summary = ?, report = ?, error = ?
                WHERE id = ? AND state = 'running'
            """, ("succeeded" if result is not None else "failed", utc_now(), summary,
                  encode(result) if result is not None else None,
                  None if result is not None else "Scan failed. Submit the source again to retry.", identifier))
            if changed.rowcount != 1:
                raise RuntimeError("The finished job was not running.")
            db.execute("""
                DELETE FROM scan_job WHERE state IN ('succeeded','failed') AND id NOT IN (
                    SELECT id FROM scan_job WHERE state IN ('succeeded','failed')
                    ORDER BY finished_at DESC, id DESC LIMIT ?
                )
            """, (MAX_HISTORY,))


@contextmanager
def run_worker(store):
    with worker_lock(store.database):
        store.recover()
        stop = threading.Event()
        wake = threading.Event()

        def work():
            while not stop.is_set():
                try:
                    job = store.claim()
                    if job is not None:
                        result = None
                        try:
                            result = review(**json.loads(job["payload"]), max_findings=MAX_REPORT_FINDINGS)
                        except Exception:
                            # Source data and exception text stay out of durable output.
                            pass
                        store.finish(job["id"], result)
                        continue
                except sqlite3.Error:
                    # Put a still-running job back in the queue after storage recovers.
                    while not stop.wait(0.5):
                        try:
                            store.recover()
                            break
                        except sqlite3.Error:
                            continue
                wake.wait(0.4)
                wake.clear()

        thread = threading.Thread(target=work, name="patchatlas-scan-worker")
        thread.start()
        try:
            yield wake.set
        finally:
            stop.set()
            wake.set()
            thread.join()
