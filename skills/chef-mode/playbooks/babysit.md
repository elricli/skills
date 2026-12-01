### Babysit

- Declare the mode before polling. Use `drive` to reach merge-ready, `threads-only` for a review-thread pass, and `check` for a status report.
- Use the current Agent's PR and watch tools when available. For GitHub, the fallback is `gh` and [`watch-pr`](../scripts/watch-pr/watch-pr). Pass `--status-only` for `check`. In queued mode keep the same bottom-to-top `--stack-prs` list across restarts. End `drive` at `READY`, a queued `WAITING` for `merge-queue`, or `COMPLETE`.
- In `drive`, work on the lowest unmerged PR in the stack. Check conflicts, then threads, then CI. Report conflicts or a stale base with the owning branch and let its owner rebase. When reporting a rebase, flag any new callers of code the patch moves or removes.
- Classify CI failures before retrying. Give a confirmed flake one fresh build. Fix failures caused by the patch on the branch that owns it.
- Use [review triage](../references/review-triage.md) to verify bot findings against the code. Push authorized fixes before replying with evidence. Use the Agent's review tools, or GitHub's `gh api --input <payload.json>` fallback, with the comment and reply kept as data.
- Wait for any required owner approval. Hand a merge-ready PR back for an authorized [Shipping](shipping.md) run.
