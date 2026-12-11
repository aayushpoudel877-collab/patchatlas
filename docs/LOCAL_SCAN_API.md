# Local scan API

This M0 slice runs on a single trusted workstation. Start it with `python -m patchatlas serve`. The browser dashboard and API use the same loopback address and SQLite workspace.

## Job lifecycle

```mermaid
stateDiagram-v2
    [*] --> queued
    queued --> running : worker claims job
    running --> succeeded : report stored
    running --> failed : analysis error
    running --> queued : process restarts
```

A scan with findings can succeed as a job and have a blocked release gate. Check `report.gate` for the policy decision and `report.diagnostics` for gaps in review coverage. Durable reviews retain at most 1,000 findings per report and produce a diagnostic when truncated.

| Request | Response |
| --- | --- |
| `POST /api/v1/scans` | **202 Accepted** with job `id`, resource `url` and the matching `Location` header. |
| `GET /api/v1/scans/{id}` | **200 OK** with job state, timestamps, optional summary and terminal report. Unknown or expired job IDs return **404**. |
| `GET /api/v1/scans` | **200 OK** with recent job summaries, newest first, up to 100. |

### Submit a review

```json
{
  "files": {
    "src/service.py": "import ssl\ncontext = ssl.create_default_context()\n"
  },
  "policy": "deny if severity >= high and nonproduction == false because \"Review high-severity findings.\""
}
```

Send JSON. Omit `policy` to use the built-in policy. Use the returned resource URL to poll for completion. Clients can supply an optional `Idempotency-Key` header. Reusing a key with the same normalized bundle and policy returns the same job while the job is retained. Reusing a key for different input returns **409**. A full queue returns **429** with `Retry-After`. Malformed input returns **400**, an oversized request returns **413**, and a non-JSON request returns **415**.

## Storage and limits

- Up to 12 active jobs, 250 UTF-8 Python files per job, 160 KB per file, and 3 MB total source per job. Paths must be unique and relative.
- SQLite stores submitted source and policy while each job is queued or running so work survives a restart. The terminal transaction clears the input payload and retains the result or a generic failure message. Results include source paths and may contain user-authored gate reasons. Protect the database, journal and backups as local review data.
- The store keeps the latest 100 terminal jobs and any older scans pinned as project baselines. Idempotency expires with the corresponding job. An OS-managed lock allows one worker process per workspace database.
- The loopback API is intended for a trusted local user. Team deployments and access to shared repositories follow the [planned architecture](ARCHITECTURE.md).
- The synchronous prototype endpoint `POST /api/scan` remains available for existing local clients.
