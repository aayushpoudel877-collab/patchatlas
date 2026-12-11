"""Command-line entry point."""
import argparse
import json
from pathlib import Path
import sys
from urllib.error import HTTPError
from urllib.request import ProxyHandler, Request, build_opener

from . import models, retrieval
from .policy import DEFAULT, compile_policy
from .report import read_project, review, sarif, status
from .scanner import RULES


def main(argv=None):
    parser = argparse.ArgumentParser(prog="python -m patchatlas")
    commands = parser.add_subparsers(dest="command", required=True)
    scanner = commands.add_parser("scan", help="review a Python file or directory")
    scanner.add_argument("path")
    scanner.add_argument("--policy", type=Path)
    scanner.add_argument("--format", choices=("text", "json", "sarif"), default="text")
    scanner.add_argument("--output", type=Path)
    scanner.add_argument("--gate", action="store_true", help="exit 2 on a blocked gate")
    compiler = commands.add_parser("compile-policy", help="print policy bytecode")
    compiler.add_argument("path", type=Path)
    advice = commands.add_parser("explain", help="retrieve remediation for a rule")
    advice.add_argument("rule", choices=RULES)
    advice.add_argument("--model", help="optional locally installed Ollama model")
    commands.add_parser("benchmark", help="evaluate triage and retrieval against bundled cases")
    server = commands.add_parser("serve", help="start the local browser dashboard")
    server.add_argument("--port", type=int, default=8765)
    server.add_argument("--database", type=Path, default=Path.home() / ".patchatlas" / "scans.sqlite3",
                        help="SQLite history file (default: ~/.patchatlas/scans.sqlite3)")
    submit = commands.add_parser("submit", help="queue a local file or directory for a project revision")
    submit.add_argument("path")
    submit.add_argument("--project", required=True, help="project UUID")
    submit.add_argument("--revision", required=True, help="commit SHA or release label")
    submit.add_argument("--policy", type=Path)
    submit.add_argument("--port", type=int, default=8765)
    args = parser.parse_args(argv)
    try:
        if args.command == "serve":
            from .server import serve
            serve(args.port, args.database)
        elif args.command == "compile-policy":
            print(json.dumps(compile_policy(args.path.read_text(encoding="utf-8-sig")), indent=2))
        elif args.command == "explain":
            print(json.dumps(retrieval.generate(args.rule, args.model), indent=2))
        elif args.command == "benchmark":
            print(json.dumps({"triage": models.benchmark(), "retrieval": retrieval.benchmark()}, indent=2))
        elif args.command == "submit":
            files, diagnostics = read_project(args.path)
            if diagnostics or not files:
                for diagnostic in diagnostics:
                    print(f"{diagnostic['path']}: {diagnostic['message']}", file=sys.stderr)
                print("PatchAtlas: supply a complete, nonempty bundle for the revision.", file=sys.stderr)
                return 3
            policy = args.policy.read_text(encoding="utf-8-sig") if args.policy else DEFAULT
            payload = {"files": files, "policy": policy, "project_id": args.project, "revision": args.revision}
            result = submit_bundle(args.port, payload)
            print(json.dumps(result, indent=2))
        else:
            policy = args.policy.read_text(encoding="utf-8-sig") if args.policy else DEFAULT
            files, read_diagnostics = read_project(args.path)
            result = review(files, policy)
            result["diagnostics"][:0] = read_diagnostics
            result["gate"] = status(result["findings"], result["diagnostics"], len(files))
            output = text_report(result) if args.format == "text" else json.dumps(
                sarif(result) if args.format == "sarif" else result, indent=2)
            if args.output:
                # Exclusive creation prevents accidentally overwriting reviewed source.
                with args.output.open("x", encoding="utf-8") as stream:
                    stream.write(output + "\n")
            else:
                print(output)
            if result["diagnostics"] or not result["scanned"]:
                return 3
            if args.gate and result["gate"] == "blocked":
                return 2
    except (OSError, ValueError) as error:
        print(f"PatchAtlas: {error}", file=sys.stderr)
        return 1
    return 0


def submit_bundle(port, payload):
    if not 1 <= port <= 65535:
        raise ValueError("Choose a port between 1 and 65535.")
    request = Request(f"http://127.0.0.1:{port}/api/v1/scans", json.dumps(payload).encode("utf-8"),
                      {"Content-Type": "application/json"}, method="POST")
    opener = build_opener(ProxyHandler({}), retrieval.NoRedirect())
    try:
        with opener.open(request, timeout=10) as response:
            return json.load(response)
    except HTTPError as error:
        with error:
            try:
                message = json.load(error).get("error")
            except (ValueError, AttributeError):
                message = None
        raise ValueError(message or f"Scan API returned HTTP {error.code}.") from error


def text_report(result):
    rows = [f"{result['scanned']} file(s) scanned | {len(result['findings'])} finding(s) | {result['gate']}"]
    for row in result["findings"]:
        rows.append(f"{row['path']}:{row['line']} [{row['rule']}] {row['severity']} "
                    f"priority={row['score']:.2f}  {row['title']}")
        rows.append(f"  {row['fix']}")
        rows.extend(f"  Gate: {reason}" for reason in row["violations"])
    rows.extend(f"{item['path']}: {item['message']}" for item in result["diagnostics"])
    return "\n".join(rows)


if __name__ == "__main__":
    raise SystemExit(main())
