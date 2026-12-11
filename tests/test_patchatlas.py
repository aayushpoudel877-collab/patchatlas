import json
import subprocess
import sys
from threading import Thread
import unittest
from unittest.mock import MagicMock, patch
from http.server import HTTPServer
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from patchatlas import models, retrieval
from patchatlas.policy import PolicyError, compile_policy, evaluate
from patchatlas.report import review, sarif
from patchatlas.scanner import scan
from patchatlas.server import Handler


class ScannerTests(unittest.TestCase):
    def test_supported_checks_and_literal_redaction(self):
        source = """import requests as network
import subprocess as runner
import random
from hashlib import md5
import yaml
from tempfile import mktemp
password = 'fixture-value-123'
reset_token = random.randint(1, 20)
network.get('https://example.invalid', verify=False)
runner.run(['echo', 'hello'], shell=True)
md5(b'hello')
yaml.load(settings, Loader=yaml.Loader)
mktemp()
app.run(debug=True)
"""
        result = review({"src/auth/handlers.py": source})
        self.assertEqual({row["rule"] for row in result["findings"]},
                         {f"PA{number}" for number in range(101, 109)})
        self.assertTrue(all(row["sensitive"] for row in result["findings"]))
        self.assertEqual(result["gate"], "blocked")
        self.assertNotIn("fixture-value-123", json.dumps(result))

    def test_safe_alternatives_and_local_shadowing(self):
        source = """import requests as net
import secrets
import yaml
from hashlib import sha1
from tempfile import NamedTemporaryFile
def helper(net):
    return net.get('https://example.invalid', verify=False)
net.get('https://example.invalid')
sha1(b'data', usedforsecurity=False)
yaml.safe_load(config)
reset_token = secrets.token_urlsafe()
password = 'change-me'
NamedTemporaryFile()
"""
        findings, diagnostics = scan({"app.py": source})
        self.assertEqual((findings, diagnostics), ([], []))

    def test_test_path_and_bad_source(self):
        sample = "import ssl\nssl._create_unverified_context()"
        result = review({"tests/test_ssl.py": sample})
        self.assertEqual(result["gate"], "passed")
        self.assertTrue(result["findings"][0]["nonproduction"])
        self.assertEqual(review({"broken.py": "def:"})["gate"], "incomplete")
        self.assertEqual(review({})["gate"], "incomplete")

    def test_sarif_keeps_location(self):
        result = review({"a b.py": "import yaml\nyaml.unsafe_load(cfg)"})
        run = sarif(result)["runs"][0]
        location = run["results"][0]["locations"][0]["physicalLocation"]
        self.assertEqual(location["artifactLocation"]["uri"], "a%20b.py")
        self.assertEqual(location["region"]["startLine"], 2)


class PolicyTests(unittest.TestCase):
    def test_precedence_and_typed_vm(self):
        policy = compile_policy('deny if rule == "PA101" or severity >= high and not (nonproduction == true) because "Review"')
        self.assertTrue(any(op == "COMPARE" for op, _ in policy[0][0]))
        self.assertEqual(evaluate(policy, {"rule": "PA101", "severity": 1, "nonproduction": True}), ["Review"])
        self.assertEqual(evaluate(policy, {"rule": "PA102", "severity": 3, "nonproduction": True}), [])
        self.assertEqual(evaluate(policy, {"rule": "PA102", "severity": 3, "nonproduction": False}), ["Review"])

    def test_bad_policies_fail_at_compile_time(self):
        for expression in ["score >= 120", "unknown == true", "sensitive > false", "rule == PA101", "score @ 0.5"]:
            with self.subTest(expression=expression), self.assertRaises(PolicyError):
                compile_policy(f'deny if {expression} because "Review"')


class ModelAndRetrievalTests(unittest.TestCase):
    def test_models_train_and_rank_production_tls_higher(self):
        result = review({"src/client.py": "import ssl\nssl._create_unverified_context()",
                         "tests/test_client.py": "import ssl\nssl._create_unverified_context()"})
        first, second = result["findings"]
        self.assertGreater(first["neural"], second["neural"])
        self.assertGreater(first["logistic"], second["logistic"])
        self.assertEqual(first["path"], "src/client.py")
        self.assertEqual(len(models.trained()[1].layers), 3)

    def test_bm25_and_default_remediation(self):
        self.assertEqual(retrieval.retrieve("validate YAML safe_load schema")[0].id, "yaml")
        self.assertEqual(retrieval.benchmark()["recall_at_3"], 1)
        self.assertEqual(retrieval.generate("PA106", None)["sources"][0]["id"], "yaml")

    def test_ollama_receives_curated_context_and_checks_citations(self):
        with patch("patchatlas.retrieval.build_opener") as builder:
            response = MagicMock()
            opener = builder.return_value
            opener.open.return_value.__enter__.return_value = response
            response.read.return_value = b'{"response":"Enable certificate validation [1]."}'
            self.assertEqual(retrieval.generate("PA101", "local-test")["mode"], "ollama")
            request = opener.open.call_args.args[0]
            self.assertEqual(request.full_url, "http://127.0.0.1:11434/api/generate")
            self.assertIn(b"trusted CA bundle", request.data)
            response.read.return_value = b'{"response":"Invalid citation [99]."}'
            self.assertEqual(retrieval.generate("PA101", "local-test")["mode"], "curated")


class EntryPointTests(unittest.TestCase):
    def test_cli_gate_returns_nonzero(self):
        proc = subprocess.run([sys.executable, "-m", "patchatlas", "scan", "examples",
                                   "--format", "json", "--gate"],
                              capture_output=True, text=True, check=False)
        self.assertEqual(proc.returncode, 2, proc.stderr)
        self.assertEqual(json.loads(proc.stdout)["gate"], "blocked")

    def test_dashboard_routes_review_and_reject_cross_origin(self):
        with HTTPServer(("127.0.0.1", 0), Handler) as server:
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            url = f"http://127.0.0.1:{server.server_port}"
            try:
                for path, expected in [("/", b"Is this message a scam?"), ("/workbench", b"Review findings"),
                                       ("/checks.js", b"SafetyChecks"), ("/app.js", b"/api/v1/scans"),
                                       ("/style.css", b".workspace")]:
                    with urlopen(url + path, timeout=5) as reply:
                        self.assertIn(expected, reply.read())
                body = json.dumps({"files": {"app.py": "print(1)"}}).encode()
                request = Request(url + "/api/scan", body, {"Content-Type": "application/json", "Origin": url})
                with urlopen(request, timeout=5) as reply:
                    self.assertEqual(json.load(reply)["gate"], "passed")
                request.add_header("Origin", "https://example.invalid")
                with self.assertRaises(HTTPError) as error:
                    urlopen(request, timeout=5)
                self.assertEqual(error.exception.code, 403)
                error.exception.close()
            finally:
                server.shutdown()
                thread.join()


if __name__ == "__main__":
    unittest.main()
