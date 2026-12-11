"""Loopback-only HTTP interface. Requests cannot execute or persist source files."""
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
from pathlib import Path

from .models import trained
from .policy import DEFAULT
from .report import review
from .scanner import MAX_TOTAL


WEB = Path(__file__).parent / "web"


class Handler(BaseHTTPRequestHandler):
    routes = {"/": ("index.html", "text/html; charset=utf-8"),
              "/app.js": ("app.js", "text/javascript; charset=utf-8"),
              "/style.css": ("style.css", "text/css; charset=utf-8")}

    def local_host(self):
        return self.headers.get("Host") in {f"127.0.0.1:{self.server.server_port}",
                                            f"localhost:{self.server.server_port}"}

    def respond(self, status, body, content_type):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
        self.end_headers()
        self.wfile.write(body)

    def send_json(self, status, data):
        self.respond(status, json.dumps(data).encode(), "application/json")

    def do_GET(self):
        if not self.local_host():
            return self.send_json(403, {"error": "Open the dashboard using its loopback address."})
        route = self.routes.get(self.path)
        if route is None:
            return self.send_json(404, {"error": "Page not found."})
        filename, content_type = route
        self.respond(200, (WEB / filename).read_bytes(), content_type)

    def do_POST(self):
        if not self.local_host() or self.headers.get("Origin") not in (None, f"http://{self.headers['Host']}"):
            return self.send_json(403, {"error": "Request origin is outside the local dashboard."})
        if self.path != "/api/scan":
            return self.send_json(404, {"error": "Endpoint not found."})
        if self.headers.get_content_type() != "application/json":
            return self.send_json(415, {"error": "Use application/json."})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= MAX_TOTAL * 6 + 40_000:
                return self.send_json(413, {"error": "Request exceeds the dashboard size limit."})
            payload = json.loads(self.rfile.read(size))
            if not isinstance(payload, dict):
                raise ValueError("Send a JSON object.")
            files = payload.get("files")
            if not isinstance(files, dict) or not all(isinstance(src, str) and 1 <= len(name) <= 512
                                                       for name, src in files.items()):
                raise ValueError("Send filenames mapped to Python source strings.")
            policy = payload.get("policy", DEFAULT)
            if not isinstance(policy, str):
                raise ValueError("Policy must be text.")
            return self.send_json(200, review(files, policy))
        except (UnicodeError, json.JSONDecodeError, RecursionError):
            return self.send_json(400, {"error": "Could not decode the JSON request."})
        except ValueError as error:
            return self.send_json(400, {"error": str(error)})

    def setup(self):
        super().setup()
        self.connection.settimeout(8)


def serve(port):
    trained()
    with HTTPServer(("127.0.0.1", port), Handler) as server:
        print(f"PatchAtlas available at http://127.0.0.1:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass

