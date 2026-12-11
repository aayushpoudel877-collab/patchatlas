"""Loopback-only HTTP interfaces for immediate and durable reviews."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
import re
import sqlite3

from .jobs import QueueFull, RequestConflict, ScanStore, run_worker
from .models import trained
from .policy import DEFAULT
from .projects import ProjectConflict, UnknownResource, preview_policy
from .retrieval import generate
from .report import review
from .scanner import MAX_TOTAL, RULES

WEB = Path(__file__).parent / "web"
SAFETY = Path(__file__).parent / "safety"
SCAN_ROUTE = "/api/v1/scans"
PROJECT_ROUTE = "/api/v1/projects"
JOB_ID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")
REQUEST_KEY = re.compile(r"[A-Za-z0-9._-]{1,128}")


class Handler(BaseHTTPRequestHandler):
    routes = {
        "/": (SAFETY / "index.html", "text/html; charset=utf-8"),
        "/checks.js": (SAFETY / "checks.js", "text/javascript; charset=utf-8"),
        "/safety.js": (SAFETY / "safety.js", "text/javascript; charset=utf-8"),
        "/safety.css": (SAFETY / "safety.css", "text/css; charset=utf-8"),
        "/workbench": (WEB / "index.html", "text/html; charset=utf-8"),
        "/app.js": (WEB / "app.js", "text/javascript; charset=utf-8"),
        "/style.css": (WEB / "style.css", "text/css; charset=utf-8"),
    }

    def local_host(self):
        return self.headers.get("Host") in {f"127.0.0.1:{self.server.server_port}",
                                            f"localhost:{self.server.server_port}"}

    def respond(self, status, body, content_type, headers=None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(body)

    def send_json(self, status, data, headers=None):
        self.respond(status, json.dumps(data).encode(), "application/json", headers)

    def do_GET(self):
        if not self.local_host():
            return self.send_json(403, {"error": "Open the dashboard using its loopback address."})
        url = urlsplit(self.path)
        if url.path in self.routes:
            filename, content_type = self.routes[url.path]
            return self.respond(200, filename.read_bytes(), content_type)
        store = getattr(self.server, "store", None)
        try:
            if store is not None:
                resource = self.read_resource(store, url)
                if resource is not None:
                    return self.send_json(200, resource)
        except UnknownResource as error:
            return self.send_json(404, {"error": str(error)})
        except sqlite3.Error:
            return self.send_json(503, {"error": "Scan storage is temporarily unavailable."})
        return self.send_json(404, {"error": "Page or scan not found."})

    @staticmethod
    def read_resource(store, url):
        if url.path == PROJECT_ROUTE:
            return {"projects": store.projects.list()}
        if url.path == SCAN_ROUTE:
            project_id = parse_qs(url.query).get("project", [None])[0]
            return {"scans": store.recent(project_id)}
        if url.path.startswith(PROJECT_ROUTE + "/"):
            identifier = url.path.removeprefix(PROJECT_ROUTE + "/")
            if JOB_ID.fullmatch(identifier):
                return store.projects.get(identifier)
        if url.path.startswith(SCAN_ROUTE + "/"):
            identifier, _, operation = url.path.removeprefix(SCAN_ROUTE + "/").partition("/")
            if JOB_ID.fullmatch(identifier):
                if not operation:
                    return store.get(identifier)
                if operation == "review":
                    return store.projects.review_view(identifier)
                prefix = "decisions/"
                if operation.startswith(prefix) and re.fullmatch(r"[0-9a-f]{64}", operation[len(prefix):]):
                    return {"decisions": store.projects.decision_history(identifier, operation[len(prefix):])}
        return None

    @staticmethod
    def post_route(path):
        if path in {SCAN_ROUTE, PROJECT_ROUTE, "/api/v1/guidance"}:
            return True
        pattern = r"/api/v1/(?:projects/([0-9a-f-]+)/baseline|scans/([0-9a-f-]+)/(?:decisions|policy-preview))"
        match = re.fullmatch(pattern, path)
        return bool(match and JOB_ID.fullmatch(match[1] or match[2]))

    def write_resource(self, store, payload):
        if self.path == PROJECT_ROUTE:
            project = store.projects.create(payload.get("name"), payload.get("description", ""))
            return self.send_json(201, project, {"Location": f"{PROJECT_ROUTE}/{project['id']}"})
        if self.path == "/api/v1/guidance":
            rule = payload.get("rule")
            if not isinstance(rule, str) or rule not in RULES:
                raise UnknownResource("Rule not found.")
            return self.send_json(200, generate(rule, None))
        _, _, _, resource, identifier, action = self.path.split("/")
        if resource == "projects":
            scan_id = payload.get("scan_id")
            if not isinstance(scan_id, str):
                raise ValueError("Scan ID must be text.")
            return self.send_json(200, store.projects.set_baseline(identifier, scan_id))
        if action == "decisions":
            event = store.projects.decide(identifier, payload.get("finding_key"), payload.get("status"),
                                          payload.get("note"), payload.get("expected_version"))
            return self.send_json(201, event)
        job = store.get(identifier)
        if job is None or job["state"] != "succeeded":
            raise UnknownResource("Completed scan not found.")
        return self.send_json(200, preview_policy(job["report"], payload.get("policy")))

    def do_POST(self):
        if not self.local_host() or self.headers.get("Origin") not in (None, f"http://{self.headers['Host']}"):
            return self.send_json(403, {"error": "Request origin is outside the local dashboard."})
        store = getattr(self.server, "store", None)
        if self.path != "/api/scan" and not (store is not None and self.post_route(self.path)):
            return self.send_json(404, {"error": "Endpoint not found."})
        if self.headers.get_content_type() != "application/json":
            return self.send_json(415, {"error": "Use application/json."})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= MAX_TOTAL * 6 + 1_000_000:
                return self.send_json(413, {"error": "Request exceeds the dashboard size limit."})
            payload = json.loads(self.rfile.read(size))
            if not isinstance(payload, dict):
                raise ValueError("Send a JSON object.")
            files = payload.get("files")
            policy = payload.get("policy", DEFAULT)
            if self.path == SCAN_ROUTE:
                key = self.headers.get("Idempotency-Key")
                if key is not None and not REQUEST_KEY.fullmatch(key):
                    raise ValueError("Idempotency-Key must contain 1–128 letters, digits, dots, hyphens or underscores.")
                identifier = store.enqueue(files, policy, key,
                                           project_id=payload.get("project_id"), revision=payload.get("revision"))
                self.server.wake_worker()
                location = f"{SCAN_ROUTE}/{identifier}"
                return self.send_json(202, {"id": identifier, "url": location}, {"Location": location})
            if self.path != "/api/scan":
                return self.write_resource(store, payload)
            if not isinstance(files, dict) or not all(isinstance(src, str) and 1 <= len(name) <= 512
                                                       for name, src in files.items()):
                raise ValueError("Send filenames mapped to Python source strings.")
            if not isinstance(policy, str):
                raise ValueError("Policy must be text.")
            return self.send_json(200, review(files, policy))
        except QueueFull as error:
            return self.send_json(429, {"error": str(error)}, {"Retry-After": "5"})
        except UnknownResource as error:
            return self.send_json(404, {"error": str(error)})
        except (RequestConflict, ProjectConflict) as error:
            return self.send_json(409, {"error": str(error)})
        except sqlite3.Error:
            return self.send_json(503, {"error": "Scan storage is temporarily unavailable."})
        except (UnicodeError, json.JSONDecodeError, RecursionError):
            return self.send_json(400, {"error": "Could not decode the JSON request."})
        except ValueError as error:
            return self.send_json(400, {"error": str(error)})

    def setup(self):
        super().setup()
        self.connection.settimeout(8)


class ReviewServer(ThreadingHTTPServer):
    daemon_threads = False
    request_queue_size = 8

    def __init__(self, port, store, wake_worker):
        self.store = store
        self.wake_worker = wake_worker
        super().__init__(("127.0.0.1", port), Handler)


def serve(port, database=None):
    trained()
    store = ScanStore(database if database is not None else Path.home() / ".patchatlas" / "scans.sqlite3")
    with run_worker(store) as wake, ReviewServer(port, store, wake) as server:
        print(f"PatchAtlas available at http://127.0.0.1:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
