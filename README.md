# PatchAtlas

**For everyone:** [Open Scam Check](https://aayushpoudel877-collab.github.io/patchatlas/) and paste an unexpected message or website address. The page checks common warning signs and offers next steps in English or Nepali. Text stays in your browser, and links are shown as text.

**For developers:** [18-month engineering plan](docs/PLAN.md) · [Architecture](docs/ARCHITECTURE.md) · [Evaluation](docs/EVALUATION.md) · [Contributing](CONTRIBUTING.md)

The platform roadmap builds on the runnable prototype described below. The roadmap tracks intended deliverables and release gates.

PatchAtlas is a local Python security review workbench for maintainers, developers and students. Paste or upload Python files in the dashboard, or scan a directory from the terminal. Review findings by file and line, open remediation sources, and apply a release gate.

## Quick start

Requires Python 3.11 or later. The core uses the Python standard library and runs without an API key.

```sh
python -m patchatlas serve
```

Open [Scam Check](http://127.0.0.1:8765) or the [developer workbench](http://127.0.0.1:8765/workbench). In the workbench, run the preloaded sample or add your Python source. Open a completed review from Scan history to revisit its findings or export JSON. History survives a server restart. Directory scans preserve relative paths and are available through the CLI.

The dashboard stores jobs in SQLite at `~/.patchatlas/scans.sqlite3`. Use `python -m patchatlas serve --database path/to/scans.sqlite3` for a separate workspace. See [the local scan API](docs/LOCAL_SCAN_API.md) for job states, retention and client examples.

Create a project to group reviews by revision, pin a baseline, track decisions, and preview a revised gate against a saved report. The [project review guide](docs/PROJECT_REVIEWS.md) explains the workflow and comparison rules.

```sh
python -m patchatlas scan examples --gate
python -m patchatlas scan path/to/python-project --format sarif --output review.sarif
python -m patchatlas scan path/to/python-project --policy examples/production.policy --gate
python -m patchatlas compile-policy examples/production.policy
python -m patchatlas explain PA101
python -m patchatlas benchmark
python -m unittest discover -s tests -v
```

The example intentionally triggers the release gate. CLI exit codes are `0` for a completed scan, `1` for invalid input or runtime errors, `2` for a gate block with `--gate`, and `3` when a scan is empty or incomplete. Incomplete scans take precedence over gate blocks in the exit code. A SARIF report includes findings, locations, scanner diagnostics and the gate status.

## How a review works

| Area | Implementation |
| --- | --- |
| Cybersecurity | Eight AST-based rules for TLS verification, hardcoded credentials, predictable tokens, subprocess shells, weak digests, unsafe YAML, temporary filenames and debug mode. |
| Machine learning | Logistic regression predicts review priority from rule identity, severity and repository path context. |
| Deep learning | A two-hidden-layer neural network learns the same task by backpropagation. The dashboard exposes both scores and their mean. The scores rank findings and have no role in detection. |
| Retrieval-augmented generation | A local BM25 index retrieves small, attributed remediation passages. An optional local Ollama model produces a cited checklist from those passages. Curated guidance is available offline. |
| Compiler | A tokenizer and recursive-descent parser type-check policy conditions and emit stack bytecode. A VM evaluates it against each finding. |

Enable optional generation by starting Ollama with an installed local model and passing its name to the CLI.

```sh
python -m patchatlas explain PA101 --model YOUR_INSTALLED_MODEL
```

The generation request contains the rule title and curated passages. Uploaded source and detected literals stay out of the request. The response must reference a valid passage number before display. Citation validation checks numbering, while reviewers should confirm the meaning against the linked guidance.

## Release policies

One statement per line. Use `#` at the beginning of a line for a comment. Operator precedence is parentheses, `not`, `and`, then `or`.

```text
deny if severity >= high and nonproduction == false because "Review high-severity production findings."
deny if (rule == "PA102" or score >= 0.85) and sensitive == true because "Review sensitive code."
```

Fields are `severity` (`low`, `medium`, `high`), `score` (`0` to `1`), `rule` (quoted ID), `nonproduction` and `sensitive` (booleans). Text and booleans support `==` and `!=`. An empty policy applies zero denial statements. Production and sensitive context are inferred from relative path names such as `tests`, `examples`, `auth` and `payments`.

## Reproducible benchmark

Leave-one-project-family-out evaluation on 48 authored triage cases across six groups.

| Model | Accuracy | F1 | Brier loss (lower is better) |
| --- | ---: | ---: | ---: |
| Logistic regression | 0.896 | 0.902 | 0.068 |
| Two-hidden-layer MLP | 0.896 | 0.902 | 0.063 |

BM25 achieved Recall@3 and MRR@3 of 1.0 on eight authored queries. These small, task-aligned datasets provide regression checks. Generalization to real repositories and model-generated answer quality still need evaluation.

## Scope and research

PatchAtlas performs local syntax-pattern checks and basic import alias matching. Findings require review. The initial release covers Python source and uses a bounded AST analysis. Dependency advisories, runtime behavior and cross-file data flow are outside the implemented scan. Use the loopback dashboard for local review.

| Reference | What informed PatchAtlas |
| --- | --- |
| [OWASP Secure Code Review](https://cheatsheetseries.owasp.org/cheatsheets/Secure_Code_Review_Cheat_Sheet.html) | Pair automated findings with human review and practical remediation. |
| [Bandit](https://bandit.readthedocs.io/en/latest/) | Use Python AST checks to report line-level evidence. |
| [Semgrep in the OWASP Developer Guide](https://devguide.owasp.org/en/05-implementation/05-static-analysis/01-semgrep/) | Keep rules explicit and integrate results into development workflows. |
| [CodeQL Python data flow](https://codeql.github.com/docs/codeql-language-guides/analyzing-data-flow-in-python/) | Use data flow as a reference point for the limits of syntax-pattern detection. |
| [Lewis et al., Retrieval-Augmented Generation](https://arxiv.org/abs/2005.11401) | Ground generated guidance in retrieved evidence that users can inspect. |
