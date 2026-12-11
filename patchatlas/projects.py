"""Local projects, immutable revision identities, and review decisions."""
from hashlib import sha256
import json
import re
from uuid import uuid4

from .policy import SEVERITY, compile_policy, evaluate

PROJECT_LIMIT = 100
SNAPSHOT_LIMIT = 2000
DECISION_LIMIT = 10_000
DECISIONS = {"open", "accepted", "false_positive", "fixed"}
REVISION = re.compile(r"[A-Za-z0-9][A-Za-z0-9._/@+-]{0,119}")


class UnknownResource(ValueError):
    pass


class ProjectConflict(ValueError):
    pass


def finding_index(report):
    """Line-independent occurrence keys scoped to a project."""
    occurrences, index = {}, {}
    for row in sorted(report["findings"], key=lambda f: (f["path"], f["rule"], f["line"], f["column"])):
        group = (row["path"], row["rule"], row["kind"])
        index_in_group = occurrences.get(group, 0) + 1
        occurrences[group] = index_in_group
        identity = json.dumps((*group, index_in_group), separators=(",", ":"), ensure_ascii=True)
        index[sha256(identity.encode("ascii")).hexdigest()] = row
    return index


def complete(report):
    return report is not None and bool(report["scanned"]) and not report["diagnostics"]


def verify_text(value, label, limit):
    if not isinstance(value, str) or not 1 <= len(value.strip()) <= limit:
        raise ValueError(f"{label} must contain 1–{limit} characters.")
    value = value.strip()
    if any(ord(character) < 32 or 0xD800 <= ord(character) <= 0xDFFF for character in value):
        raise ValueError(f"{label} must use printable text.")
    return value


class ProjectStore:
    def __init__(self, connect, now):
        self.connect = connect
        self.now = now
        with connect() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS project (
                    id TEXT PRIMARY KEY, name TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE,
                    description TEXT NOT NULL, created_at TEXT NOT NULL,
                    baseline_scan_id TEXT REFERENCES scan_job(id) ON DELETE SET NULL
                );
                CREATE TABLE IF NOT EXISTS project_revision (
                    project_id TEXT NOT NULL REFERENCES project(id),
                    revision TEXT NOT NULL, source_digest TEXT NOT NULL, manifest_hash TEXT NOT NULL,
                    PRIMARY KEY (project_id, revision)
                );
                CREATE TABLE IF NOT EXISTS project_scan (
                    scan_id TEXT PRIMARY KEY REFERENCES scan_job(id) ON DELETE CASCADE,
                    project_id TEXT NOT NULL, revision TEXT NOT NULL,
                    FOREIGN KEY (project_id, revision) REFERENCES project_revision(project_id, revision)
                );
                CREATE INDEX IF NOT EXISTS project_scan_project ON project_scan(project_id);
                CREATE TABLE IF NOT EXISTS review_decision (
                    project_id TEXT NOT NULL REFERENCES project(id),
                    finding_key TEXT NOT NULL, version INTEGER NOT NULL,
                    status TEXT NOT NULL, note TEXT NOT NULL,
                    scan_id TEXT NOT NULL, created_at TEXT NOT NULL,
                    PRIMARY KEY (project_id, finding_key, version)
                );
            """)

    def create(self, name, description):
        name = verify_text(name, "Project name", 80)
        if not isinstance(description, str):
            raise ValueError("Description must be text.")
        description = verify_text(description, "Description", 240) if description.strip() else ""
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            if db.execute("SELECT 1 FROM project WHERE name_key = ?", (name.casefold(),)).fetchone():
                raise ProjectConflict("A project with this name already exists.")
            if db.execute("SELECT count(*) FROM project").fetchone()[0] >= PROJECT_LIMIT:
                raise ProjectConflict("This workspace has reached its project limit.")
            identifier = str(uuid4())
            db.execute("INSERT INTO project (id,name,name_key,description,created_at) VALUES (?,?,?,?,?)",
                       (identifier, name, name.casefold(), description, self.now()))
            return self.project(db, identifier)

    @staticmethod
    def project(db, identifier):
        row = db.execute("""
            SELECT id,name,description,created_at,baseline_scan_id FROM project WHERE id = ?
        """, (identifier,)).fetchone()
        if row is None:
            raise UnknownResource("Project not found.")
        return dict(row)

    def get(self, identifier):
        with self.connect() as db:
            return self.project(db, identifier)

    def list(self):
        with self.connect() as db:
            return [dict(row) for row in db.execute("""
                SELECT p.id,p.name,p.description,p.created_at,p.baseline_scan_id,count(s.scan_id) AS scan_count
                FROM project p LEFT JOIN project_scan s ON s.project_id = p.id
                GROUP BY p.id ORDER BY p.name_key, p.id
            """)]

    def register_revision(self, db, project_id, revision, source_digest, manifest_hash):
        if not isinstance(revision, str) or not REVISION.fullmatch(revision):
            raise ValueError("Use a revision label of up to 120 characters, such as a commit SHA or release tag.")
        self.project(db, project_id)
        row = db.execute("SELECT source_digest FROM project_revision WHERE project_id = ? AND revision = ?",
                         (project_id, revision)).fetchone()
        if row is not None:
            if row["source_digest"] != source_digest:
                raise ProjectConflict("This revision already identifies different source. Use a new revision label.")
            return
        count = db.execute("SELECT count(*) FROM project_revision WHERE project_id = ?", (project_id,)).fetchone()[0]
        if count >= SNAPSHOT_LIMIT:
            raise ProjectConflict("This project has reached its revision limit.")
        db.execute("INSERT INTO project_revision VALUES (?,?,?,?)",
                   (project_id, revision, source_digest, manifest_hash))

    @staticmethod
    def scan_report(db, identifier):
        row = db.execute("""
            SELECT s.project_id,j.report
            FROM project_scan s JOIN scan_job j ON j.id = s.scan_id
            WHERE s.scan_id = ? AND j.state = 'succeeded'
        """, (identifier,)).fetchone()
        if row is None:
            raise UnknownResource("Completed project scan not found.")
        return row["project_id"], json.loads(row["report"])

    def set_baseline(self, project_id, identifier):
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            self.project(db, project_id)
            owner, report = self.scan_report(db, identifier)
            if owner != project_id:
                raise UnknownResource("Scan not found in this project.")
            if not complete(report):
                raise ProjectConflict("Use a complete report as the baseline.")
            db.execute("UPDATE project SET baseline_scan_id = ? WHERE id = ?", (identifier, project_id))
            return self.project(db, project_id)

    def review_view(self, identifier):
        with self.connect() as db:
            db.execute("BEGIN")
            project_id, report = self.scan_report(db, identifier)
            project = self.project(db, project_id)
            current = finding_index(report)
            baseline_id = project["baseline_scan_id"]
            comparison = None
            comparison_note = None
            resolved = []
            old = {}
            if baseline_id is not None:
                _, baseline = self.scan_report(db, baseline_id)
                revision = db.execute("""
                    SELECT s.scan_id,r.manifest_hash FROM project_scan s
                    JOIN project_revision r ON r.project_id = s.project_id AND r.revision = s.revision
                    WHERE s.scan_id IN (?, ?)
                """, (identifier, baseline_id)).fetchall()
                if not complete(report):
                    comparison_note = "Comparison needs a complete report."
                elif len({row["manifest_hash"] for row in revision}) != 1:
                    comparison_note = "Comparison needs the same file paths as the baseline."
                else:
                    old = finding_index(baseline)
                    resolved = [{"key": key, "rule": old[key]["rule"], "path": old[key]["path"],
                                 "title": old[key]["title"]} for key in old if key not in current]
                    comparison = {"new": len(current.keys() - old.keys()),
                                  "unchanged": len(current.keys() & old.keys()), "resolved": len(resolved)}
            decisions = {row["finding_key"]: dict(row) for row in db.execute("""
                SELECT finding_key, status, note, version, created_at FROM review_decision
                WHERE project_id = ? ORDER BY version
            """, (project_id,)) if row["finding_key"] in current}
        ordered = sorted(current.items(), key=lambda entry: (-entry[1]["score"], entry[1]["path"],
                                                             entry[1]["line"], entry[1]["rule"]))
        return {"project": project, "comparison": comparison, "comparison_note": comparison_note, "resolved": resolved,
                "findings": [{"key": key, "finding": finding, "decision": decisions.get(key),
                              "change": None if comparison is None else ("unchanged" if key in old else "new")}
                             for key, finding in ordered]}

    def decide(self, identifier, key, status, note, expected_version):
        if not isinstance(key, str) or not re.fullmatch(r"[0-9a-f]{64}", key):
            raise ValueError("Use a finding key from the review.")
        if not isinstance(status, str) or status not in DECISIONS:
            raise ValueError("Choose open, accepted, false_positive or fixed.")
        note = verify_text(note, "Review note", 400)
        if type(expected_version) is not int or expected_version < 0:
            raise ValueError("Expected version must be a nonnegative integer.")
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            project_id, report = self.scan_report(db, identifier)
            if key not in finding_index(report):
                raise UnknownResource("Finding not found in this scan.")
            version = db.execute("""
                SELECT coalesce(max(version),0) FROM review_decision WHERE project_id = ? AND finding_key = ?
            """, (project_id, key)).fetchone()[0]
            if version != expected_version:
                raise ProjectConflict("This finding changed. Reload the scan and try again.")
            if db.execute("SELECT count(*) FROM review_decision WHERE project_id = ?",
                          (project_id,)).fetchone()[0] >= DECISION_LIMIT:
                raise ProjectConflict("This project has reached its review history limit.")
            created_at = self.now()
            db.execute("INSERT INTO review_decision VALUES (?,?,?,?,?,?,?)",
                       (project_id, key, version + 1, status, note, identifier, created_at))
            return {"finding_key": key, "version": version + 1, "status": status,
                    "note": note, "created_at": created_at}

    def decision_history(self, identifier, key):
        with self.connect() as db:
            project_id, report = self.scan_report(db, identifier)
            if key not in finding_index(report):
                raise UnknownResource("Finding not found in this scan.")
            return [dict(row) for row in db.execute("""
                SELECT version,status,note,scan_id,created_at FROM review_decision
                WHERE project_id = ? AND finding_key = ? ORDER BY version DESC LIMIT 100
            """, (project_id, key))]


def preview_policy(report, source):
    if not isinstance(source, str):
        raise ValueError("Policy must be text.")
    program = compile_policy(source)
    results = []
    denied = False
    for key, finding in finding_index(report).items():
        context = {field: finding[field] for field in ("score", "rule", "nonproduction", "sensitive")}
        context["severity"] = SEVERITY[finding["severity"]]
        reasons = evaluate(program, context)
        denied = denied or bool(reasons)
        if reasons != finding["violations"]:
            results.append({"key": key, "rule": finding["rule"], "path": finding["path"],
                            "line": finding["line"], "before": finding["violations"], "after": reasons})
    unchanged = len(report["findings"]) - len(results)
    gate = "blocked" if denied else ("passed" if complete(report) else "incomplete")
    return {"gate": gate, "previous_gate": report["gate"], "changed": results, "unchanged": unchanged}
