from contextlib import closing
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
from tempfile import TemporaryDirectory
from threading import Thread
from time import monotonic, sleep
import unittest
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from unittest.mock import patch

from patchatlas.jobs import ScanStore, run_worker
from patchatlas.policy import DEFAULT
from patchatlas.projects import ProjectConflict, UnknownResource
from patchatlas.report import review
from patchatlas.server import ReviewServer


BAD = "import ssl\nssl._create_unverified_context()\n"
GOOD = "import ssl\nssl.create_default_context()\n"
PATH = "src/client.py"


class ProjectsTest(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.database = Path(folder.name) / "test.sqlite3"
        self.store = ScanStore(self.database)
        self.project = self.store.projects.create("Atlas", "Demo project")["id"]

    def scan(self, source, label, *, path=PATH, project=None):
        files = {path: source}
        identifier = self.store.enqueue(files, DEFAULT, project_id=project or self.project, revision=label)
        self.assertEqual(self.store.claim()["id"], identifier)
        self.store.finish(identifier, review(files))
        return identifier

    def test_immutable_revision_and_duplicate_project_name(self):
        self.scan(BAD, "main")
        with self.assertRaises(ProjectConflict):
            self.store.enqueue({PATH: GOOD}, DEFAULT, project_id=self.project, revision="main")
        with self.assertRaises(ProjectConflict):
            self.store.projects.create(" atlas ", "")
        original = self.store.recent(self.project)[0]
        identifier = self.store.enqueue({PATH: BAD}, "", project_id=self.project, revision="main")
        self.assertEqual(self.store.get(identifier)["source_digest"],
                         self.store.get(original["id"])["source_digest"])

    def test_baseline_comparison_resolves_findings_with_matching_scope(self):
        baseline = self.scan(BAD, "v1")
        self.store.projects.set_baseline(self.project, baseline)
        shifted = self.store.projects.review_view(self.scan("\n" + BAD, "v2"))
        self.assertEqual(shifted["comparison"], {"new": 0, "unchanged": 1, "resolved": 0})
        fixed = self.store.projects.review_view(self.scan(GOOD, "v3"))
        self.assertEqual(fixed["comparison"]["resolved"], 1)
        self.assertEqual(fixed["resolved"][0]["rule"], "PA101")
        narrowed = self.store.projects.review_view(self.scan(GOOD, "v4", path="other.py"))
        self.assertIsNone(narrowed["comparison"])
        self.assertIn("file paths", narrowed["comparison_note"])
        invalid = self.scan("def:", "v5")
        with self.assertRaises(ProjectConflict):
            self.store.projects.set_baseline(self.project, invalid)

    def test_decisions_carry_between_snapshots_and_check_version(self):
        first = self.scan(BAD, "a1")
        row = self.store.projects.review_view(first)["findings"][0]
        key = row["key"]
        self.store.projects.decide(first, key, "accepted", "Review TLS configuration", 0)
        second = self.scan("\n" + BAD, "a2")
        view = self.store.projects.review_view(second)
        self.assertEqual(view["findings"][0]["decision"]["status"], "accepted")
        self.assertEqual(self.store.get(second)["report"]["gate"], "blocked")
        with self.assertRaises(ProjectConflict):
            self.store.projects.decide(second, key, "fixed", "Outdated decision", 0)
        event = self.store.projects.decide(second, key, "open", "Waiting on configuration evidence", 1)
        self.assertEqual(event["version"], 2)
        reopened = ScanStore(self.database)
        self.assertEqual([event["version"] for event in reopened.projects.decision_history(second, key)], [2, 1])

    def test_project_ownership_and_read_only_legacy_upgrade(self):
        second = self.store.projects.create("Other", "")["id"]
        selection = self.scan(BAD, "v1", project=second)
        with self.assertRaises(UnknownResource):
            self.store.projects.set_baseline(self.project, selection)
        legacy = self.store.enqueue({PATH: GOOD}, DEFAULT)
        self.assertIsNone(self.store.get(legacy)["project_id"])
        with closing(sqlite3.connect(self.database)) as db, db:
            db.execute("DROP TABLE review_decision")
            db.execute("DROP TABLE project_scan")
            db.execute("DROP TABLE project_revision")
            db.execute("DROP TABLE project")
        upgraded = ScanStore(self.database)
        self.assertEqual(upgraded.projects.list(), [])
        self.assertEqual(upgraded.get(legacy)["state"], "queued")

    def test_selected_baseline_survives_history_pruning(self):
        with patch("patchatlas.jobs.MAX_HISTORY", 1):
            first = self.scan(BAD, "old")
            self.store.projects.set_baseline(self.project, first)
            second = self.scan(GOOD, "recent")
        self.assertEqual(self.store.projects.review_view(second)["comparison"]["resolved"], 1)
        self.assertIsNotNone(self.store.get(first))

    def test_live_api_workflow(self):
        with run_worker(self.store) as wake, ReviewServer(0, self.store, wake) as server:
            thread = Thread(target=server.serve_forever)
            thread.start()
            base = f"http://127.0.0.1:{server.server_port}"

            def call(path, payload=None, expected=200):
                request = Request(base + path, None if payload is None else json.dumps(payload).encode(),
                                  {"Content-Type": "application/json"})
                with urlopen(request, timeout=5) as response:
                    self.assertEqual(response.status, expected)
                    return json.load(response)

            try:
                projects = call("/api/v1/projects")
                self.assertEqual(projects["projects"][0]["id"], self.project)
                job = call("/api/v1/scans", {"files": {PATH: BAD}, "project_id": self.project,
                                            "revision": "browser-demo"}, expected=202)["url"]
                deadline = monotonic() + 8
                while call(job)["state"] in {"queued", "running"} and monotonic() < deadline:
                    sleep(.025)
                self.assertEqual(call(job)["report"]["gate"], "blocked")
                item = call(job + "/review")["findings"][0]
                decision = {"finding_key": item["key"], "status": "accepted",
                            "note": "Confirm trusted CA configuration.", "expected_version": 0}
                call(job + "/decisions", decision, expected=201)
                self.assertEqual(call(job + "/decisions/" + item["key"])["decisions"][0]["version"], 1)
                pr = call(job + "/policy-preview", {"policy": ""})
                self.assertEqual((pr["previous_gate"], pr["gate"], len(pr["changed"])), ("blocked", "passed", 1))
                self.assertEqual(call(job)["report"]["gate"], "blocked")
                self.assertIn("[1]", call("/api/v1/guidance", {"rule": "PA101"})["answer"])
                with self.assertRaises(HTTPError) as error:
                    call(job + "/decisions", {**decision, "finding_key": []})
                self.assertEqual(error.exception.code, 400)
                error.exception.close()
                sample = self.database.parent / "code.py"
                sample.write_text(GOOD, encoding="utf-8")
                cli = subprocess.run([sys.executable, "-m", "patchatlas", "submit", str(sample),
                                      "--project", self.project, "--revision", "cli-demo",
                                      "--port", str(server.server_port)], capture_output=True, text=True, timeout=10)
                self.assertEqual(cli.returncode, 0, cli.stderr)
                self.assertEqual(call(json.loads(cli.stdout)["url"])["revision"], "cli-demo")
            finally:
                server.shutdown()
                thread.join()


if __name__ == "__main__":
    unittest.main()
