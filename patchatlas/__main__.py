"""Command-line entry point."""
import argparse
import json
from pathlib import Path
import sys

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
