"""Loopback-only HTTP interfaces for immediate and durable reviews."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
import sqlite3

from .jobs import QueueFull, RequestConflict, ScanStore, run_worker
from .models import trained
from .policy import DEFAULT
from .report import review
from .scanner import MAX_TOTAL

WEB = Path(__file__).parent / "web"
SCAN_ROUTE = "/api/v1/scans"
JOB_ID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")
REQUEST_KEY = re.compile(r"[A-Za-z0-9._-]{1,128}")


class Handler(BaseHTTPRequestHandler):
    routes = {"/": ("index.html", "text/html; charset=utf-8"),
              "/app.js": ("app.js", "text/javascript; charset=utf-8"),
              "/style.css": ("style.css", "text/css; charset=utf-8")}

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
        if self.path in self.routes:
            filename, content_type = self.routes[self.path]
            return self.respond(200, (WEB / filename).read_bytes(), content_type)
        store = getattr(self.server, "store", None)
        try:
            if store is not None and self.path == SCAN_ROUTE:
                return self.send_json(200, {"scans": store.recent()})
            if store is not None and self.path.startswith(SCAN_ROUTE + "/"):
                identifier = self.path.removeprefix(SCAN_ROUTE + "/")
                if JOB_ID.fullmatch(identifier) and (job := store.get(identifier)) is not None:
                    return self.send_json(200, job)
        except sqlite3.Error:
            return self.send_json(503, {"error": "Scan storage is temporarily unavailable."})
        return self.send_json(404, {"error": "Page or scan not found."})

    def do_POST(self):
        if not self.local_host() or self.headers.get("Origin") not in (None, f"http://{self.headers['Host']}"):
            return self.send_json(403, {"error": "Request origin is outside the local dashboard."})
        store = getattr(self.server, "store", None)
        if self.path != "/api/scan" and not (self.path == SCAN_ROUTE and store is not None):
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
                identifier = store.enqueue(files, policy, key)
                self.server.wake_worker()
                location = f"{SCAN_ROUTE}/{identifier}"
                return self.send_json(202, {"id": identifier, "url": location}, {"Location": location})
            if not isinstance(files, dict) or not all(isinstance(src, str) and 1 <= len(name) <= 512
                                                       for name, src in files.items()):
                raise ValueError("Send filenames mapped to Python source strings.")
            if not isinstance(policy, str):
                raise ValueError("Policy must be text.")
            return self.send_json(200, review(files, policy))
        except QueueFull as error:
            return self.send_json(429, {"error": str(error)}, {"Retry-After": "5"})
        except RequestConflict as error:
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
