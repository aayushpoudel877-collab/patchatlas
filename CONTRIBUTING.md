# Contributing to PatchAtlas

Start with the [engineering plan](docs/PLAN.md), then read the [architecture](docs/ARCHITECTURE.md) and [evaluation gates](docs/EVALUATION.md). The README describes the runnable state. The plan records the intended work and its owners.

1. Open a GitHub issue with the epic ID, user outcome, acceptance checks, upstream dependencies and review owner.
2. Link the issue in a focused pull request. Explain the behavior change, interfaces, validation, privacy implications and rollback or compatibility strategy.
3. Request review from the workstream owner and an adjacent owner when changing a contract. Changes to integration permissions, tenant boundaries, artifacts, scan execution or data handling need security review.
4. Update the relevant plan, contract or evaluation document when behavior or assumptions change. Add fixtures for previously uncovered regressions.

Run `python -m unittest discover -s tests -v` from the repository root. Use synthetic source files or appropriately licensed, authorized data for fixtures. Share only redacted evidence in issues and pull requests.

## Coordination

Workstream leads update milestone status and blocked dependencies weekly. Record cross-cutting technology decisions as numbered architecture decision records covering context, choice and tradeoffs. Review a working demo at the end of each two-week iteration. Review pilot goals, capacity and quality measures monthly. Use issue labels for priorities and milestone tags for commitments.

Use [the security policy](SECURITY.md) for private vulnerability reports. The repository is publicly readable. License and contributor terms are pending a maintainer decision.
