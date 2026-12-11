import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from time import monotonic, sleep
import unittest
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from patchatlas.jobs import MAX_PENDING, QueueFull, RequestConflict, ScanStore, run_worker, worker_lock
from patchatlas.policy import DEFAULT
from patchatlas.report import review
from patchatlas.server import ReviewServer


SOURCE = {"src/settings.py": "import ssl\nssl.create_default_context()\n"}


def wait_for_job(store, identifier):
    deadline = monotonic() + 8
    while monotonic() < deadline:
        job = store.get(identifier)
        if job["state"] in {"succeeded", "failed"}:
            return job
        sleep(0.025)
    raise AssertionError("Job never reached a terminal state")


class StoreTests(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.path = Path(temporary.name) / "reviews.sqlite3"
        self.store = ScanStore(self.path)

    def test_duplicate_requests_are_atomic_across_threads(self):
        with ThreadPoolExecutor(max_workers=6) as executor:
            identifiers = list(executor.map(
                lambda _: self.store.enqueue(SOURCE, DEFAULT, "same-request"), range(12)))
        self.assertEqual(len(set(identifiers)), 1)
        self.assertEqual(len(self.store.recent()), 1)
        with self.assertRaises(RequestConflict):
            self.store.enqueue({"src/other.py": ""}, DEFAULT, "same-request")

    def test_pending_limit_and_path_validation(self):
        for name in ["../outside.py", "C:/private.py", "/absolute.py", "pkg/./app.py", "notes.txt"]:
            with self.subTest(name=name), self.assertRaises(ValueError):
                self.store.enqueue({name: "print(1)"}, DEFAULT)
        for _ in range(MAX_PENDING):
            self.store.enqueue(SOURCE, DEFAULT)
        with self.assertRaises(QueueFull):
            self.store.enqueue(SOURCE, DEFAULT)

    def test_restart_recovers_claimed_job_and_clears_payload(self):
        identifier = self.store.enqueue(SOURCE, DEFAULT)
        self.assertEqual(self.store.claim()["id"], identifier)
        self.assertEqual(self.store.get(identifier)["state"], "running")
        reopened = ScanStore(self.path)
        with run_worker(reopened) as wake:
            wake()
            job = wait_for_job(reopened, identifier)
        self.assertEqual(job["state"], "succeeded")
        self.assertEqual(job["report"]["gate"], "passed")
        self.assertEqual(ScanStore(self.path).get(identifier)["summary"]["scanned"], 1)
        with reopened.connect() as db:
            self.assertIsNone(db.execute("SELECT payload FROM scan_job WHERE id = ?",
                                         (identifier,)).fetchone()[0])
        self.assertNotIn("report", reopened.recent()[0])

    def test_worker_lock_released_after_owner_exits(self):
        with worker_lock(self.path):
            with self.assertRaises(ValueError), worker_lock(self.path):
                self.fail("Second worker acquired the lock")
        with worker_lock(self.path):
            self.assertTrue(self.path.exists())

    def test_truncated_reports_surface_incomplete_coverage(self):
        source = "import tempfile\ntempfile.mktemp()\ntempfile.mktemp()\n"
        report = review({"src/files.py": source}, max_findings=1)
        self.assertEqual(len(report["findings"]), 1)
        self.assertEqual(report["scanned"], 1)
        self.assertEqual(report["gate"], "incomplete")


class ApiTests(unittest.TestCase):
    def test_versioned_endpoints_submit_and_read(self):
        with TemporaryDirectory() as work:
            store = ScanStore(Path(work) / "test.sqlite3")
            with run_worker(store) as wake, ReviewServer(0, store, wake) as server:
                thread = Thread(target=server.serve_forever)
                thread.start()
                root = f"http://127.0.0.1:{server.server_port}"
                body = json.dumps({"files": SOURCE}).encode()
                headers = {"Content-Type": "application/json", "Idempotency-Key": "repeat"}
                request = Request(root + "/api/v1/scans", body, headers)
                try:
                    with urlopen(request, timeout=5) as reply:
                        self.assertEqual(reply.status, 202)
                        submitted = json.load(reply)
                        self.assertEqual(reply.headers["Location"], submitted["url"])
                    wait_for_job(store, submitted["id"])
                    with urlopen(root + submitted["url"], timeout=5) as reply:
                        self.assertEqual(json.load(reply)["report"]["gate"], "passed")
                    with urlopen(root + "/api/v1/scans", timeout=5) as reply:
                        self.assertEqual(json.load(reply)["scans"][0]["id"], submitted["id"])
                    conflicting = Request(request.full_url,
                                          json.dumps({"files": {"a.py": ""}}).encode(), headers)
                    with self.assertRaises(HTTPError) as error:
                        urlopen(conflicting, timeout=5)
                    self.assertEqual(error.exception.code, 409)
                    error.exception.close()
                finally:
                    server.shutdown()
                    thread.join()


if __name__ == "__main__":
    unittest.main()
