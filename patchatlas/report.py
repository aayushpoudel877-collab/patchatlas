"""Shared scan pipeline and portable reports."""
from dataclasses import asdict
from pathlib import Path
import os
from urllib.parse import quote

from .models import score
from .policy import DEFAULT, SEVERITY, compile_policy, evaluate
from .retrieval import evidence_for
from .scanner import MAX_FILE, MAX_FILES, MAX_TOTAL, RULES, scan


def read_project(root):
    path = Path(root).expanduser()
    if path.is_symlink() or not path.exists():
        raise ValueError("Choose an existing local file or directory.")
    if path.is_file():
        candidates = [path]
    elif path.is_dir():
        candidates = project_paths(path)
    else:
        raise ValueError("Choose a regular file or directory.")
    files, diagnostics = {}, []
    total = 0
    for candidate in candidates:
        name = candidate.relative_to(path).as_posix() if path.is_dir() else path.name
        if candidate.is_symlink() or not candidate.is_file():
            continue
        if not name.lower().endswith(".py"):
            raise ValueError("Choose a Python .py file or a directory.")
        if len(files) + len(diagnostics) >= MAX_FILES:
            raise ValueError(f"Scan accepts up to {MAX_FILES} Python files.")
        try:
            with candidate.open("rb") as stream:
                raw = stream.read(MAX_FILE + 1)
            if len(raw) > MAX_FILE:
                diagnostics.append({"path": name, "message": "File exceeds the 160 KB source limit."})
                continue
            files[name] = raw.decode("utf-8-sig")
            total += len(raw)
        except (OSError, UnicodeError):
            diagnostics.append({"path": name, "message": "Could not read file as UTF-8."})
        if total > MAX_TOTAL:
            raise ValueError("Scan exceeds the 3 MB source budget.")
    return files, diagnostics


def project_paths(root):
    excluded = {".git", ".venv", "venv", "node_modules", "__pycache__", "build", "dist"}
    for directory, dirs, names in os.walk(root, followlinks=False):
        dirs[:] = sorted(name for name in dirs if name not in excluded and not name.startswith("."))
        for name in sorted(names):
            if name.lower().endswith(".py"):
                yield Path(directory) / name


def review(files, policy=DEFAULT, max_findings=None):
    program = compile_policy(policy)
    findings, diagnostics = scan(files)
    scanned = len(files) - len(diagnostics)
    if max_findings is not None and len(findings) > max_findings:
        findings = sorted(findings, key=lambda finding: -SEVERITY[finding.severity])[:max_findings]
        diagnostics.append({"path": "Scan", "message": f"Report truncated at {max_findings} findings. Split the input and review each part."})
    output = []
    for finding in findings:
        rule = RULES[finding.rule]
        linear, neural = score(finding)
        priority = round((linear + neural) / 2, 6)
        context = {"severity": SEVERITY[rule.severity], "score": priority,
                   "nonproduction": finding.nonproduction, "sensitive": finding.sensitive,
                   "rule": finding.rule}
        output.append({**asdict(finding), **asdict(rule), "score": priority,
                       "logistic": round(linear, 6), "neural": round(neural, 6),
                       "violations": evaluate(program, context),
                       "sources": [asdict(doc) for doc in evidence_for(finding.rule)]})
    output.sort(key=lambda row: (-row["score"], row["path"], row["line"], row["rule"]))
    return {"scanned": scanned, "findings": output, "diagnostics": diagnostics,
            "gate": status(output, diagnostics, len(files))}


def status(findings, diagnostics, file_count):
    if any(row["violations"] for row in findings):
        return "blocked"
    return "incomplete" if diagnostics or not file_count else "passed"


def sarif(result):
    rules = [{"id": identifier, "shortDescription": {"text": rule.title},
              "help": {"text": rule.fix},
              "properties": {"tags": ["security", rule.cwe]}}
             for identifier, rule in RULES.items()]
    results = [{"ruleId": row["rule"], "level": "error" if row["severity"] == "high" else "warning",
                "message": {"text": row["title"] + ". " + row["fix"]},
                "locations": [{"physicalLocation": {"artifactLocation": {"uri": quote(row["path"])},
                                                    "region": {"startLine": row["line"]}}}],
                "properties": {"priority": row["score"], "policyViolations": row["violations"]}}
               for row in result["findings"]]
    invocation = {"executionSuccessful": not result["diagnostics"] and result["scanned"] > 0,
                  "toolExecutionNotifications": [
                      {"level": "warning", "message": {"text": f"{item['path']}: {item['message']}"}}
                      for item in result["diagnostics"]],
                  "properties": {"patchAtlasGate": result["gate"], "filesScanned": result["scanned"]}}
    return {"version": "2.1.0",
            "$schema": "https://json.schemastore.org/sarif-2.1.0.json",
            "runs": [{"tool": {"driver": {"name": "PatchAtlas", "rules": rules}},
                      "invocations": [invocation], "results": results}]}
