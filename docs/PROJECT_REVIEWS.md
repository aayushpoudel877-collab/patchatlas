# Local project reviews

Start PatchAtlas with `python -m patchatlas serve`, then open [the local workbench](http://127.0.0.1:8765/workbench).

1. Open **New project**, name it and select it.
2. Enter a release tag or commit SHA as your revision label, add files and run the review.
3. Select **Set as baseline** on a complete report. Scan a second revision with the same file paths to see new, unchanged and resolved findings.
4. Expand **Record decision** on a finding. Save an explanation and open **Decision history** to review earlier decisions.
5. Edit the release policy and choose **Preview editor policy** from the completed scan. Expand **Remediation checklist** to see the local recommendation and its evidence.

Submit a whole directory from the CLI while the dashboard server is running. Copy the project ID from the workspace.

```sh
python -m patchatlas submit path/to/project --project PROJECT_ID --revision COMMIT_SHA
```

The command prints the queued job ID and URL. Project history displays the result after the scan finishes.

## API

The submission limits and queue behavior in the [local scan API](LOCAL_SCAN_API.md) still apply. For a project scan, include `project_id` and `revision` with `files` and optional `policy` in `POST /api/v1/scans`.

| Method and route | Contract |
| --- | --- |
| `GET /api/v1/projects` | Project summaries. |
| `POST /api/v1/projects` | Create from `name` and optional `description`. Returns 201. |
| `GET /api/v1/projects/{id}` | Project details and baseline ID. |
| `GET /api/v1/scans?project={id}` | Filter the scan history to a project. |
| `POST /api/v1/projects/{id}/baseline` | Set `scan_id` to a complete report from the same project. |
| `GET /api/v1/scans/{id}/review` | Review records, comparison and current decisions for a completed project scan. |
| `POST /api/v1/scans/{id}/decisions` | Record `finding_key`, `status`, `note` and `expected_version`. Returns 201; stale versions return 409. |
| `GET /api/v1/scans/{id}/decisions/{key}` | Up to 100 decision events, newest first. |
| `POST /api/v1/scans/{id}/policy-preview` | Compile submitted `policy` and report gate changes against saved evidence. |
| `POST /api/v1/guidance` | Return curated guidance and cited source passages for `rule`. |

## Design choices

- A revision label binds to a digest of normalized source. The same revision can be reanalyzed under a different policy. A different bundle requires a different revision label. Labels are supplied by the local user, so a commit-shaped label is not independently verified against a provider.
- Comparisons require complete reports with matching file path manifests. Within that scope, keys match each rule occurrence by relative path, rule ID, finding kind and its ordinal in the file. This tolerates line movement but can reassign a key when an identical occurrence is added earlier in the same file. Treat matches as review aids.
- Review decisions stay separate from the immutable scanner report and release gate. Marking an item fixed records the reviewer’s judgment. A new scan supplies evidence of removal.
- Baselines are retained while they are selected. Review decisions and revision digests persist independently from the rolling scan history.
- The local dashboard uses the current dependency-free frontend and loopback service. The team deployment boundary and planned React, PostgreSQL and provider integration are documented in the [architecture](ARCHITECTURE.md).
