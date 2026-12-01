### Multi-phase or multi-PR plan

1. Skip the plan when the change has an obvious approach across one or two files.
2. Settle questions you can test using the [Prototype playbook](prototype.md). Bring the operator decisions that need their preference or judgment.
3. Write the plan at the requested path, or under `docs/` in the Agent's store when available. Open with the goal, PRs in landing order, and a dependency graph. Show which PRs can start independently, which need a parent, and the files each owns. Give each PR its own checklist for dependencies, files, the change, the expected result, and verification.
4. Define unit, live, and performance verification for each PR. A live check names the real surface, scenario, and pass condition. A performance check names the metric, probe, measured trunk baseline, and failing threshold. UI interaction changes wait for the operator's review before merge.
5. Hand back the plan path and dependencies. Start execution when the operator gives the go.

**Reply.** Give the plan path, each PR's dependencies, the PRs that need review, and what remains unproven.
