# Platform architecture

## Modes

| Mode | Shape | Operations |
| --- | --- | --- |
| Local prototype and M0 | Browser UI and loopback HTTP API, SQLite job store, local scanner | One trusted workstation user. Existing CLI and report formats remain available. |
| Team preview | React and TypeScript UI, Python API with OpenAPI, PostgreSQL, separate worker, private artifact storage | Tenant-scoped identities, repository credentials, queues and evidence retention. |
| Stable self-hosted | Same application contracts with packaged database migrations, worker isolation and backup/restore guides | Upgrades and recovery supported by documented version policies. |

Start with a modular backend and independent worker boundary. Split orchestration and integrations into independently deployed services only after measuring load or ownership requirements.

```mermaid
flowchart TD
    Web["Review workspace"] --> API["Versioned API"]
    GitHub["GitHub App events"] --> API
    API --> DB["Tenant data and job outbox"]
    DB --> Worker["Isolated scan workers"]
    Worker --> Analyze["Analyzer and policy VM"]
    Analyze --> Evidence["Normalized findings and evidence"]
    Evidence --> API
    API --> Guidance["Authorized evidence retrieval"]
```

## Application boundaries

| Component | Responsibilities | Stored data |
| --- | --- | --- |
| Web | Project list, revision and scan history, file evidence, policy preview, reviewer queue, settings, accessible navigation | UI session state and ephemeral input |
| API | Identity and role checks, validation, pagination, correlation IDs, rate limits, jobs and immutable report access | Metadata and explicit actor decisions |
| Worker | Claim a job, load an authorized snapshot, normalize data, evaluate policies, publish terminal status | Bounded temporary checkout and report artifacts |
| Connectors | Verify and deduplicate deliveries, map installations, read approved revisions, publish checks for matching revisions | Installation IDs, delivery IDs, encrypted credentials and sync state |
| Analyzer | Language frontends, AST and scoped flow, rule execution, SBOM/advisory matching, deterministic evidence | Versioned rule metadata and defensive test fixtures |
| Policy compiler | Tokenize, parse, bind typed fields, lower to IR and stack bytecode, verify and evaluate | Signed policy revisions, build settings, source maps and replay traces |
| Triage | Feature extraction, baseline and neural scoring, model promotion, optional feedback capture | Feature schemas, model artifacts, consent and evaluation lineage |
| Retrieval | Source normalization, permission filtering, hybrid query, rerank, answer assembly and verification | Versioned attributed passages, hashes, ACL labels and generation lineage |

## Core types and transitions

| Entity | Principal identity and invariants |
| --- | --- |
| Workspace | Owns projects, members, credentials, retention and permission policy. |
| Project | Workspace scoped. Provider binding uses immutable provider IDs and records consent. |
| Snapshot | Project + immutable commit/content digest + input manifest. |
| Scan | Snapshot + profile + engine version. Stores timestamps, worker ownership, retry count and terminal result reference. |
| Finding | Report identity + rule revision + defensive evidence. Stable fingerprints support cross-revision review. |
| Review | Actor, timestamp, finding fingerprint, decision, reasoning and optional expiry. |
| Policy version | Content hash, DSL version and compatibility flags. Gate records the exact applied policy and finding-set digest. |
| Document passage | Source URI, immutable version, rights, ACL, retrieval metadata and evidence hash. |
| Model run | Dataset snapshot, code hash, feature schema, model digest, metrics and promotion state. |

M0 uses `queued → running → succeeded/failed` with process restart recovery. Team preview adds lease tokens, lease expiry, retries, a dead-letter path and cancellation. Start/finish updates use transactional compare-and-set. Audit deliveries through an outbox and allow either idempotent replay or explicit source re-submission after expiration. Runtime SQL queries are parameterized. Online migrations need a rollback or compatibility period.

## API outline

| Endpoint | Purpose |
| --- | --- |
| `POST /api/v1/scans` | Submit a bounded local source bundle in M0. Team mode later accepts an authorized project snapshot. |
| `GET /api/v1/scans` | List recent scans. Team mode adds authorization and cursor pagination. |
| `GET /api/v1/scans/{id}` | Read job state and terminal review. |
| `POST /api/v1/projects` | Register authorized project metadata. |
| `POST /api/v1/findings/{id}/decisions` | Record reviewer classification with optimistic concurrency. |
| `POST /api/v1/policies/preview` | Compile a policy and preview its decisions against a selected report. |
| `POST /api/v1/guidance` | Retrieve or generate sourced remediation for a permitted finding. |
| `POST /integrations/github/events` | Verify event signatures and enqueue documented event types idempotently. |

M0 uses same-origin requests and loopback binding. A public host requires the team security controls below. The synchronous prototype route remains available during migration.

## Compiler and evidence design

1. Parse Python and TypeScript into language-specific trees. Preserve UTF-8 byte spans and expose line/column mappings.
2. Resolve symbol references and lower relevant functions to a common bounded IR for defensive checks. Treat dynamic behavior as unknown; mark analysis coverage and keep scope visible.
3. Normalize findings with rule revision, evidence, confidence metadata and source snapshot identity. Normalize external reports through a validated SARIF adapter.
4. Compile release policy separately. Produce a typed intermediate form, diagnostics and a verified bytecode stream. A VM executes finite instructions over fixed fields under step and memory budgets. Keep a source map and a stable decision trace.
5. Use an immutable scan result and versioned policy to reproduce gate decisions. AI ranking and retrieval outcomes are advisory evidence.

## Security and privacy controls

- Authorization is checked both by the API and at worker/artifact/retrieval boundaries. Test explicit workspace and repository identifiers for isolation.
- Scan enrolled or user-provided source as data inside job boundaries. Use immutable revisions, bounded parsing, resource limits, offline worker networks and explicit permission for outbound integrations.
- Store provider credentials only in the platform’s secret store and issue short-lived credential access. Redact secrets from findings, logs, exports and model prompts.
- Apply allowlisted corpus provenance and authorization before ranking results. Treat embedded document instructions as data and validate citations against admitted passages.
- Adopt configurable source/result retention, audit role and policy changes, and exercise replay and restoration against published objectives.
- Expose releases through reproducible builds, dependency policy, SBOMs and signed provenance. Assign incident and vulnerability-report owners before pilot launch.
