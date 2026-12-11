# PatchAtlas Platform engineering plan

**Status:** Proposed delivery scope. Initial implementation begins in M0. Dates are relative to team kickoff.  
**Planning horizon:** 18 months with 15 expert engineers.  
**Current baseline:** A local Python prototype with AST checks, a CLI and dashboard, two triage models, curated retrieval, a policy interpreter and a synthetic benchmark.

## Product

The public entry point is Scam Check, a browser-only tool for reviewing suspicious messages and links in plain language. The repository workbench is the developer entry point. Each has a separate workflow and privacy boundary, with a direct link between the public page and the developer project.

PatchAtlas gives software teams a shared place to review security findings before code ships. A repository owner enrolls a repository, chooses a policy and starts a scan on an immutable revision. Reviewers triage evidence, compare baselines, request sourced remediation and record a decision. Maintainers see the release check and can explain every decision later. Security leads see trends, exceptions and ownership across projects. Students and maintainers can use the same workflow in a single-user installation.

**Chosen direction.** A repository review platform joins compilers, security engineering, ML and retrieval around one verifiable decision. A standalone scanner would overlap with existing tools. A standalone coding assistant would make ground truth, permissions and release decisions much harder to verify. PatchAtlas uses existing report formats and compatible scanners where practical and invests in normalization, evidence, safe policy execution, prioritization and team workflows.

### First-class workflows

| User | Workflow | Completion signal |
| --- | --- | --- |
| Developer | Open a pull-request check, inspect new findings and review a cited remediation checklist | Understand file, line, rule, source and why the release gate changed |
| Maintainer | Enroll and configure a repository, choose a scan profile, set a baseline and enable a policy in preview mode | A matching commit receives a reproducible, explainable check |
| Security reviewer | Assign owners, label false positives, track fixes and approve a time-limited exception | The decision and its evidence appear in an audit timeline |
| Organization administrator | Manage roles, repository access, retention and integration status | Permissions are enforced at query, job, artifact and retrieval boundaries |
| Analyzer or policy author | Add a defensive detector, develop a policy, test it on fixtures and publish a signed version | Compatibility, fixture coverage and a rollback path are visible |
| ML/retrieval researcher | Promote a model or corpus snapshot after an offline and shadow evaluation | Frozen data, code, parameters, run lineage and rollback metadata are reproducible |

### v1 product boundary

- Team and self-hosted installations for repositories installed or uploaded by their owners, with a local single-user mode.
- Native defensive analyzers for Python and TypeScript/JavaScript. Approved SARIF reports extend language coverage via an import adapter.
- GitHub App integration, pull-request and full scans, dependency inventory and matched advisory guidance, diff-aware baselines, finding review, approvals, exception expiry, audit exports and dashboards.
- Human-reviewed remediation guidance, bounded compiler execution and deterministic release checks. Candidate ML prioritization runs in shadow mode until it beats an agreed baseline.
- Restore drills, accessibility verification, contributor docs and operational ownership before stable release.

## Team and capacity

| Workstream | Engineers | Ownership |
| --- | ---: | --- |
| Web and UX engineering | 3 | Application shell, review workspace, policy lab, accessibility, browser tests |
| Platform and integrations | 4 | API/data, job lifecycle, identity, GitHub App and tenant lifecycle |
| Compilers and defensive security | 4 | Two language frontends, intermediate representation, analyzers, policy compiler and safe execution |
| ML and retrieval | 3 | Data/labels, baselines and neural reranking, citation quality and evaluations |
| Reliability and release | 1 | Delivery, telemetry, performance, incident drills and release coordination |
| **Total** | **15** | Staff-level technical leadership rotates among workstream leads |

18 months × 15 engineers gives **270 gross engineer-months**. Budget approximately 189 engineer-months for planned delivery, 54 for integration, review and operational work, and 27 for schedule risk. Workstream leads own capacity and dates. Every milestone needs engineering, security and product sign-off. Project governance and recurring ownership are in [Contributing](../CONTRIBUTING.md).

## Delivery phases

| Milestone | Months | Outcomes | Exit criteria |
| --- | --- | --- | --- |
| M0 · Foundation | 1–2 | Threat boundaries, data contracts, local durable jobs, dashboard history, CI fixtures and architecture decisions | Job IDs and results survive restart. Source lifecycle, failure paths and local-only boundary are verified. First timed review demo runs from a clean checkout. |
| M1 · Private developer preview | 3–5 | React UI, versioned service API, PostgreSQL and isolated workers, GitHub read-only ingestion, basic roles, immutable revision scans | Two pilot repositories complete scan → review → export; duplicate deliveries collapse; tenant permission, worker failure and restore tests pass. |
| M2 · Practitioner alpha | 6–9 | Python/TS analyzers, common analysis IR, dependency inventory, finding lifecycle, policy compiler v1, audit and policy preview | Findings explained with stable locations and rule IDs; analyzer precision and coverage gates met; offline compiler parity and audit replay demonstrated. |
| M3 · Guarded beta | 10–13 | Team dashboards, checks, time-limited exceptions, hybrid retrieval and labeled evaluation, model shadow rollouts, signed release artifacts | Five consenting teams complete pilot workflows; inter-tenant, secret-redaction, citation and restore suites pass; feature flags for model and retrieval share a rollback runbook. |
| M4 · Stable 1.0 | 14–18 | Reliability hardening, self-hosted upgrade paths, operations guides, policy compatibility, public documentation and migration | Two consecutive upgrade/restore drills, accessibility review, reproducible scan evidence, product support ownership and all critical security sign-offs. |

### Dependency order and the first eight weeks

1. Weeks 1–2 · publish the charter, establish contributor workflow, document the threat boundaries, record ownership and decide first adapter contracts. The first code slice implements local durable requests and review history using the existing defensive scanner.
2. Weeks 3–4 · add job recovery, durable audit transitions, redaction checks, result provenance and integration-fixture coverage. Specify result fingerprint migration before changing finding identity.
3. Weeks 5–6 · ship the first API-owned project inventory and worker contract. Exercise the browser workflow and document a complete local demo. Design GitHub installation and confirm repository ownership before adding integration.
4. Weeks 7–8 · run a replay and restore drill, review dependency decisions and architecture notes, benchmark the demo workload and publish M1 acceptance issues.

The critical path is **snapshot identity → normalized finding evidence → review state and policy preview → provider status**. Model training requires consent, labels and corpus provenance. Multi-user operation requires identity, tenant checks and worker isolation. A new rollout depends on passing the corresponding security and evaluation gates.

## Work packages and acceptance

| Epic | Owner | First deliverables | Acceptance |
| --- | --- | --- | --- |
| WEB-01 Review UX | Web | Scan history, evidence drawer, finding filters, review queue, issue detail, keyboard navigation | Desktop/mobile flows verified. Keyboard-only completion and accessible status announcements. |
| WEB-02 Policy and administration | Web | Policy editor with line diagnostics, dry-run diff, settings, role and audit views | Compiler errors map back to source spans. Role-limited UI matches API enforcement. |
| API-01 Scan lifecycle | Platform | Snapshots, jobs, versioned contracts, idempotency, cancellation, retention | Replayed requests are stable. Crashes leave a recoverable job and an auditable record. |
| API-02 Repository integration | Platform | Installation and uninstall lifecycle, webhook verification, signed event ingress and check publication | Delivery replay, stale commits, least-privilege authorization and disabled integrations verified. |
| SEC-01 Evidence | Security | Normalized findings, stable fingerprints, spans and redacted evidence | Leading positive/negative rule fixtures plus remediation verification by a reviewer. |
| SEC-02 Analyzer suite | Security | Python and TS frontends, symbol resolution and scoped flow to explain defensive findings | Rule execution is bounded. Safe configuration examples and known false-positive patterns have fixtures. |
| SEC-03 Supply chain | Security | CycloneDX SBOM import/export, package identity, advisory matching and provenance | Fixtures cover transitive paths, ecosystems, conflicting identities and stale advisory feeds. |
| CMP-01 Policy toolchain | Compiler | Grammar, typed IR, diagnostics, deterministic bytecode, versioned bundles | Determinism, compatibility and resource-bound evaluation verified using golden tests. |
| ML-01 Triage | ML | Label rubric, data registry, group/temporal holdouts and calibrated baseline | Ranking gains and label agreement measured with confidence bounds. Raw code absent from default ranker features. |
| ML-02 Deep learning | ML | Encoder/reranker candidate, model cards, shadow evaluation and drift workflow | Beats baseline on defined cohort and latency criteria before promotion. |
| RAG-01 Remediation | Retrieval | Allowlisted corpus, document provenance, BM25+dense retrieval, reranking, evidence citations and abstention | Retrieval respects permissions and source versions. Unsupported claims abstain; fixture redaction checks pass. |
| REL-01 Reliability | Reliability | CI matrix, fixtures, observability, restoration, signed releases and rollbacks | Failure drills exercise retries, quarantine, backups and model/provider rollback. |

## Release scorecard

The [evaluation plan](EVALUATION.md) defines test data, thresholds and required evidence. [Architecture](ARCHITECTURE.md) specifies system boundaries and planned interfaces. [Security reporting](../SECURITY.md) describes disclosure expectations.

| Risk | Owner | Mitigation and trigger |
| --- | --- | --- |
| Sparse or biased triage labels | ML lead | Keep heuristic ranking as baseline. Pause learned rollout if reviewer agreement or cohort coverage misses the gate. |
| Provider permissions or event changes | Platform lead | Pin integration contracts. Verify webhook fixtures and observe a pilot before enabling writes. |
| Excessive false positives in new languages | Security lead | Publish rule-level evidence and keep new rules advisory until validated. |
| Dataset or corpus rights unclear | ML/retrieval lead | Record provenance and rights at intake. Hold questionable artifacts out of builds. |
| Scope expands faster than team capacity | Technical lead | Move lower-value integrations after 1.0, preserve product and safety gates. |
| Public adoption before hardened deployment | Reliability lead | Label preview operating boundaries and gate team hosting behind threat and restore reviews. |

## Research references

- [NIST SSDF 1.1](https://csrc.nist.gov/pubs/sp/800/218/final) for secure development and release practices.
- [OWASP Secure Code Review](https://cheatsheetseries.owasp.org/cheatsheets/Secure_Code_Review_Cheat_Sheet.html) for evidence-centered review.
- [GitHub SARIF support](https://docs.github.com/en/code-security/reference/code-scanning/sarif-files/sarif-support) for interoperable finding export and deduplication.
- [CodeQL Python data-flow documentation](https://codeql.github.com/docs/codeql-language-guides/analyzing-data-flow-in-python/) for analysis design tradeoffs.
- [Lewis et al., Retrieval-Augmented Generation](https://arxiv.org/abs/2005.11401) and [grouped validation](https://scikit-learn.org/stable/modules/generated/sklearn.model_selection.GroupKFold.html) for the research baselines.

This plan expands the prototype. Milestones and target measurements describe future release criteria and require the stated team capacity.
