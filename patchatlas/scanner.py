"""AST-based defensive checks. Source is parsed as data and is never executed."""
import ast
from dataclasses import dataclass
from pathlib import PurePosixPath
import re


@dataclass(frozen=True)
class Rule:
    title: str
    severity: str
    cwe: str
    fix: str


RULES = {
    "PA101": Rule("TLS certificate verification disabled", "high", "CWE-295",
                  "Use the default verifying HTTPS context or configure a trusted CA bundle."),
    "PA102": Rule("Credentials embedded in source", "high", "CWE-798",
                  "Use environment-based secret injection or a secret manager. Rotate exposed values."),
    "PA103": Rule("Predictable generator used for a token", "medium", "CWE-330",
                  "Use secrets.token_urlsafe() for credentials, reset tokens and session identifiers."),
    "PA104": Rule("Shell execution enabled", "high", "CWE-78",
                  "Pass a fixed executable and a list of arguments with shell disabled."),
    "PA105": Rule("Weak digest outside an explicit non-security context", "medium", "CWE-327",
                  "Use SHA-256 for ordinary digests, and a dedicated password KDF for passwords."),
    "PA106": Rule("Unsafe YAML loader selected", "high", "CWE-502",
                  "Use yaml.safe_load() or SafeLoader for configuration and untrusted YAML."),
    "PA107": Rule("Temporary filename created without reserving it", "medium", "CWE-377",
                  "Use tempfile.NamedTemporaryFile() or mkstemp() to create the file atomically."),
    "PA108": Rule("Application debug mode enabled", "medium", "CWE-489",
                  "Keep debug mode disabled in deployed services and configure it by environment."),
}
PATH_GROUPS = {
    "nonproduction": {"docs", "demo", "demos", "example", "examples", "test", "tests", "fixtures"},
    "sensitive": {"auth", "security", "payment", "payments", "session", "sessions", "accounts"},
}
SECRET_NAME = re.compile(r"(?:^|_)(password|passwd|api_key|secret|client_secret|access_token|auth_token)(?:$|_)")
TOKEN_NAME = re.compile(r"(?:^|_)(token|otp|nonce|session_id|reset_code)(?:$|_)")
PLACEHOLDER = re.compile(r"^(?:example|sample|dummy|placeholder|change[-_]?me|your[-_]|replace[-_]|test[-_]|<|\$\{|\*{3})", re.I)
SHELL = {"subprocess.run", "subprocess.Popen", "subprocess.call",
         "subprocess.check_call", "subprocess.check_output"}
WEB = {"requests", "httpx"}
RANDOM = {"random.random", "random.choice", "random.choices", "random.randrange",
          "random.randint", "random.getrandbits", "random.randbytes"}
MAX_FILE = 160_000
MAX_FILES = 250
MAX_TOTAL = 3_000_000


@dataclass(frozen=True)
class Finding:
    rule: str
    path: str
    line: int
    column: int
    kind: str
    nonproduction: bool
    sensitive: bool

    @property
    def severity(self):
        return RULES[self.rule].severity


def path_context(path):
    parts = PurePosixPath(path.replace("\\", "/")).parts
    stems = {part.lower().removesuffix(".py") for part in parts}
    name = parts[-1].lower()
    return (bool(stems & PATH_GROUPS["nonproduction"]) or name.startswith("test_")
            or name.endswith("_test.py"), bool(stems & PATH_GROUPS["sensitive"]))


def keyword_is(node, name, value):
    return any(kw.arg == name and isinstance(kw.value, ast.Constant)
               and kw.value.value is value for kw in node.keywords)


class Visitor(ast.NodeVisitor):
    def __init__(self, path):
        self.path = path
        self.scopes = [{}]
        self.findings = []
        self.nonproduction, self.sensitive = path_context(path)

    def name(self, node):
        if isinstance(node, ast.Name):
            for scope in reversed(self.scopes):
                if node.id in scope:
                    return scope[node.id]
            return node.id
        if isinstance(node, ast.Attribute):
            parent = self.name(node.value)
            return f"{parent}.{node.attr}" if parent else ""
        return ""

    def visit_Import(self, node):
        for item in node.names:
            first = item.name.partition(".")[0]
            self.scopes[-1][item.asname or first] = item.name if item.asname else first

    def visit_ImportFrom(self, node):
        if node.module and node.level == 0:
            for item in node.names:
                self.scopes[-1][item.asname or item.name] = f"{node.module}.{item.name}"

    def visit_FunctionDef(self, node):
        for expression in [*node.decorator_list, *node.args.defaults, *node.args.kw_defaults,
                           node.returns]:
            if expression is not None:
                self.visit(expression)
        self.scopes[-1][node.name] = ""
        args = [*node.args.posonlyargs, *node.args.args, *node.args.kwonlyargs,
                node.args.vararg, node.args.kwarg]
        self.scopes.append({arg.arg: "" for arg in args if arg})
        for statement in node.body:
            self.visit(statement)
        self.scopes.pop()

    visit_AsyncFunctionDef = visit_FunctionDef

    def visit_ClassDef(self, node):
        for expression in [*node.decorator_list, *node.bases, *node.keywords]:
            self.visit(expression)
        self.scopes[-1][node.name] = ""
        self.scopes.append({})
        for statement in node.body:
            self.visit(statement)
        self.scopes.pop()

    def add(self, rule, node, kind="call"):
        self.findings.append(Finding(rule, self.path, node.lineno, node.col_offset + 1,
                                     kind, self.nonproduction, self.sensitive))

    def check_assignment(self, target, value):
        name = (target.id if isinstance(target, ast.Name) else
                target.attr if isinstance(target, ast.Attribute) else "")
        name = name.lower()
        if SECRET_NAME.search(name) and isinstance(value, ast.Constant):
            literal = value.value
            if isinstance(literal, str) and len(literal.strip()) >= 5 and not PLACEHOLDER.match(literal.strip()):
                self.add("PA102", target, "assignment")
        if TOKEN_NAME.search(name) and isinstance(value, ast.Call) and self.name(value.func) in RANDOM:
            self.add("PA103", target, "assignment")

    def visit_Assign(self, node):
        self.visit(node.value)
        for target in node.targets:
            self.check_assignment(target, node.value)
            if isinstance(target, ast.Name):
                self.scopes[-1][target.id] = ""

    def visit_AnnAssign(self, node):
        if node.value is not None:
            self.visit(node.value)
            self.check_assignment(node.target, node.value)
            if isinstance(node.target, ast.Name):
                self.scopes[-1][node.target.id] = ""
        self.visit(node.annotation)

    def visit_Call(self, node):
        name = self.name(node.func)
        if name == "ssl._create_unverified_context" or (
                name.split(".")[0] in WEB and keyword_is(node, "verify", False)):
            self.add("PA101", node)
        if name in SHELL and keyword_is(node, "shell", True):
            self.add("PA104", node)
        if name in {"hashlib.md5", "hashlib.sha1"} and not keyword_is(node, "usedforsecurity", False):
            self.add("PA105", node)
        if name in {"yaml.unsafe_load", "yaml.unsafe_load_all"} or (
                name in {"yaml.load", "yaml.load_all"} and (
                    (len(node.args) >= 2 and self.name(node.args[1]) in {"yaml.Loader", "yaml.UnsafeLoader"}) or
                    any(kw.arg == "Loader" and self.name(kw.value) in {"yaml.Loader", "yaml.UnsafeLoader"}
                        for kw in node.keywords))):
            self.add("PA106", node)
        if name == "tempfile.mktemp":
            self.add("PA107", node)
        if name.endswith(".run") and keyword_is(node, "debug", True):
            self.add("PA108", node)
        self.generic_visit(node)


def scan(files):
    findings, diagnostics = [], []
    if len(files) > MAX_FILES:
        raise ValueError(f"Scan accepts up to {MAX_FILES} Python files.")
    total = 0
    for path, source in sorted(files.items()):
        if not path.lower().endswith(".py"):
            diagnostics.append({"path": path, "message": "Unsupported extension. Use Python .py files."})
            continue
        size = len(source.encode("utf-8", errors="replace"))
        total += size
        if total > MAX_TOTAL:
            raise ValueError("Scan exceeds the 3 MB source budget.")
        if size > MAX_FILE:
            diagnostics.append({"path": path, "message": "File exceeds the 160 KB source limit."})
            continue
        try:
            tree = ast.parse(source, filename=path)
            visitor = Visitor(path)
            visitor.visit(tree)
        except SyntaxError as error:
            diagnostics.append({"path": path, "line": error.lineno, "message": "Python syntax error."})
            continue
        except (ValueError, RecursionError, UnicodeError):
            diagnostics.append({"path": path, "message": "Source could not be parsed within scanner limits."})
            continue
        findings.extend(visitor.findings)
    return findings, diagnostics

