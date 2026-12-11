"""Local BM25 retrieval and optional Ollama generation over curated evidence."""
from collections import Counter
from dataclasses import asdict, dataclass
import json
from math import log
import re
from urllib.error import URLError
from urllib.request import ProxyHandler, HTTPRedirectHandler, build_opener

from .scanner import RULES


@dataclass(frozen=True)
class Passage:
    id: str
    title: str
    text: str
    url: str


PASSAGES = (
    Passage("tls", "Verify HTTPS peer identity",
            "Leave TLS certificate verification enabled. For private infrastructure, configure a trusted CA bundle. Test that a certificate from an untrusted CA is rejected.",
            "https://docs.python-requests.org/en/latest/user/advanced/#ssl-cert-verification"),
    Passage("secrets", "Manage credentials outside the codebase",
            "Load credentials from secret storage or deployment configuration. Rotate potentially exposed credentials. Verify that a missing credential causes the application to fail closed.",
            "https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html"),
    Passage("random", "Generate unpredictable security tokens",
            "Generate reset tokens, session identifiers and other credentials with the secrets module. Keep expiration and single-use checks in the consuming service.",
            "https://docs.python.org/3/library/secrets.html"),
    Passage("shell", "Pass subprocess arguments as a list",
            "Use a fixed executable with shell disabled and pass each argument separately. Validate arguments according to the target program's supported options.",
            "https://docs.python.org/3/library/subprocess.html#security-considerations"),
    Passage("hash", "Choose hashes according to their purpose",
            "Use SHA-256 for ordinary file integrity checks. For stored passwords, use a purpose-built password hashing algorithm such as Argon2id. Document legacy non-security checksums.",
            "https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html"),
    Passage("yaml", "Load YAML with a safe parser",
            "Use yaml.safe_load for untrusted configuration. Validate the parsed document against an expected schema and reject unfamiliar or malformed records.",
            "https://pyyaml.org/wiki/PyYAMLDocumentation"),
    Passage("temp", "Create temporary files atomically",
            "Create and open temporary files in one step with NamedTemporaryFile or mkstemp. Close file handles and clean up temporary files on success and error paths.",
            "https://docs.python.org/3/library/tempfile.html"),
    Passage("debug", "Disable production debugging",
            "Ensure deployed services run with their debugger disabled. Keep local debug settings scoped to development and verify production deployment configuration.",
            "https://flask.palletsprojects.com/en/stable/debugging/"),
)
RULE_PASSAGE = dict(zip(RULES, ["tls", "secrets", "random", "shell", "hash", "yaml", "temp", "debug"]))
TERMS = re.compile(r"[a-z0-9]+")


def terms(text):
    return TERMS.findall(text.lower())


INDEX = [Counter(terms(f"{doc.title} {doc.text}")) for doc in PASSAGES]
LENGTHS = [sum(c.values()) for c in INDEX]
AVERAGE = sum(LENGTHS) / len(LENGTHS)


def retrieve(query, limit=3):
    scores = []
    for token in set(terms(query)):
        frequency = sum(token in doc for doc in INDEX)
        inverse = log(1 + (len(INDEX) - frequency + 0.5) / (frequency + 0.5))
        scores.append((token, inverse))
    ranked = []
    for passage, bag, length in zip(PASSAGES, INDEX, LENGTHS):
        norm = 1.2 * (0.25 + 0.75 * length / AVERAGE)
        score = sum(inverse * (bag[token] * 2.2) / (bag[token] + norm)
                    for token, inverse in scores)
        if score > 0:
            ranked.append((score, passage.id, passage))
    return [passage for _, _, passage in sorted(ranked, reverse=True)[:limit]]


def evidence_for(rule):
    details = RULES[rule]
    preferred = next(doc for doc in PASSAGES if doc.id == RULE_PASSAGE[rule])
    retrieved = retrieve(f"{details.title} {details.fix}")
    return [preferred, *[doc for doc in retrieved if doc != preferred][:1]]


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def generate(rule, model):
    details = RULES[rule]
    evidence = evidence_for(rule)
    result = {"mode": "curated", "answer": f"{details.fix} {evidence[0].text} [1]",
              "sources": [asdict(doc) for doc in evidence]}
    if not model:
        return result
    from urllib.request import Request
    passages = "\n".join(f"[{i}] {doc.text}" for i, doc in enumerate(evidence, 1))
    prompt = (f"Write a concise defensive remediation checklist for: {details.title}. "
              f"Use only these passages and cite their bracket numbers. Do not suggest attack payloads.\n{passages}")
    request = Request("http://127.0.0.1:11434/api/generate",
                      json.dumps({"model": model, "prompt": prompt, "stream": False,
                                  "options": {"num_predict": 256, "temperature": 0}}).encode(),
                      {"Content-Type": "application/json"}, method="POST")
    try:
        with build_opener(ProxyHandler({}), NoRedirect()).open(request, timeout=30) as response:
            answer = json.loads(response.read(131_073))["response"]
        if (not isinstance(answer, str) or not answer.strip()
                or not re.search(r"\[1\]", answer)
                or any(int(i) > len(evidence) or int(i) < 1 for i in re.findall(r"\[(\d+)\]", answer))):
            raise ValueError("invalid citations")
        result.update(mode="ollama", answer=answer.strip())
    except (OSError, URLError, ValueError, KeyError, TypeError):
        result["note"] = "Local generation was unavailable or returned invalid citations. Showing curated guidance."
    return result


def benchmark():
    queries = {
        "tls": "reject an HTTPS peer from an untrusted certificate authority",
        "secrets": "rotate exposed credentials and use secret storage",
        "random": "unpredictable reset tokens with expiration",
        "shell": "fixed executable with shell disabled and separate arguments",
        "hash": "choose Argon2id for stored passwords",
        "yaml": "yaml safe_load and validate a configuration schema",
        "temp": "atomically create files with mkstemp",
        "debug": "disable the production service debugger",
    }
    ranks = [[doc.id for doc in retrieve(text)].index(key) + 1
             if key in {doc.id for doc in retrieve(text)} else 0
             for key, text in queries.items()]
    return {"queries": len(ranks), "recall_at_3": round(sum(rank > 0 for rank in ranks) / len(ranks), 3),
            "mrr_at_3": round(sum(1 / rank for rank in ranks if rank) / len(ranks), 3)}

