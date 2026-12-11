# Evaluation and release gates

All numbers below are **proposed release targets**. The prototype results in the README use a small synthetic dataset.

## Dataset and governance

- Benchmark analyzers on labeled positive and negative defensive fixtures, clean regression repositories and revision snapshots from consenting pilots. Record language, rule, repository, commit, license or consent, author, review status and known limitations.
- Label triage priority independently of scanner severity. Two reviewers label ambiguous cases and an adjudicator records the rationale. Track agreement by cohort with a target Cohen’s kappa of at least 0.70.
- Hold out repository owners/project families and later time windows where feasible. Deduplicate forks and near-identical snapshots before splitting. Freeze snapshots and compare each candidate against the same commit, corpus and labels.
- Evaluate on language, repository size, rule family, false positive history and withheld teams. Remove accidentally included sensitive data before dataset or artifact publication.
- Track a versioned remediation set of relevant passages, answerable/unanswerable questions, expected citations and redaction or permission regression fixtures.

## Gates

| Area | Target for pilot or stable release | Evidence |
| --- | --- | --- |
| Detection | At least 85% precision and 70% recall per supported high-severity rule family on the frozen defensive benchmark, or keep the rule advisory | Confusion matrices, sample sizes, coverage, qualitative false-positive analysis |
| Triage | At least 0.05 absolute NDCG@10 above severity baseline on holdouts, no material regression in high-priority Recall@10, reported 95% bootstrap intervals | Baseline comparison, calibration, cohort slices and model card |
| Deep learning | Beats the approved non-neural model within the agreed resource budget before default adoption | Shadow logs, runtime/size requirements, license and rollback evidence |
| Retrieval | Recall@5 ≥ 0.85; cited-claim support ≥ 0.95 in human review; zero unauthorized passage exposures in isolation suite | Blind review, inter-rater agreement, abstention and citation checks |
| Compiler | Deterministic compilation across repeat runs; intended compatibility for supported bytecode versions; resource bounds and golden diagnostic fixtures | Bytecode hashes, version matrix, compiler corpus and decision replay logs |
| Pipeline | At least 99% completed or explicitly failed jobs over a 7-day pilot window; no lost jobs across replay/restore drills | Job state audit and remaining failure accounting |
| Performance | Within a fixed pilot environment, p95 < 500 ms for cached API reads at 20 users and p95 < 3 min end-to-end for a 20k LOC, 10-file diff in warm workers | Load-test profile, quotas, hardware, memory and concurrency results |
| Operations | Restore metadata within 4 hours and lose at most 24 hours of data in two exercises; verify rollback of policy, models and corpus independently | Restore procedures, timestamped drills and incident owners |
| Frontend | WCAG 2.2 AA review, keyboard and screen-reader validation of review and policy flows, tested supported browsers | Automated accessibility check plus manual checklist and screenshots |

## CI and promotion

Pull requests run unit tests, contract fixtures, compiler golden files, integration smoke paths and browser tests as they become available. Nightly jobs run larger frozen benchmark suites. A release candidate records the commit, test results, dataset/corpus versions, policy compatibility and deployment notes. Promote a candidate in shadow mode, then opt-in pilots, then a measured rollout. Document how it is disabled and how the previous version is restored. Missing or failed safety evidence blocks a promotion.
