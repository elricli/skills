---
name: pstack-diff
description: "Compare the local pstack baseline in this repo against upstream cursor/plugins pstack/ and summarize what changed, what is in scope, and what is excluded. Use for /pstack-diff or checking upstream pstack updates."
disable-model-invocation: true
---

# Upstream pstack diff

Compare this repository's imported `pstack` baseline against the latest upstream `cursor/plugins` `pstack/` directory, and report what changed without modifying repository files.

## Steps

1. Read the local baseline version, full commit SHA, and sync date from `README.md`.
2. Read the port boundaries (excluded skills/integrations and local name mappings such as `poteto-mode` → `chef-mode`, `poteto-help` → `elric-help`, `poteto-agent` → `elric-agent`) from `AGENTS.md`.
3. Fetch recent upstream commits touching `pstack/` via `gh api`:

```sh
gh api "repos/cursor/plugins/commits?path=pstack&per_page=30" \
  --jq '.[] | "\(.sha) \(.commit.committer.date[0:10]) \(.commit.message | split("\n")[0])"'
```

4. If the latest upstream SHA matches the README baseline, report that the repo is up to date and stop.
5. Otherwise, inspect the exact diff between `<baseline_sha>...<latest_sha>` filtered to `pstack/` and read the latest upstream `pstack/.cursor-plugin/plugin.json` version:

```sh
gh api "repos/cursor/plugins/compare/<baseline_sha>...<latest_sha>" \
  --jq '.files[] | select(.filename | startswith("pstack/")) | "\(.status)\t+\(.additions)/-\(.deletions)\t\(.filename)"'
gh api "repos/cursor/plugins/contents/pstack/.cursor-plugin/plugin.json?ref=<latest_sha>" \
  --jq '.content' | base64 -d | grep version
```

6. Read the changed upstream files that matter (new skills, modified `SKILL.md`, playbooks, or scripts) so the summary is grounded in actual diffs, not just commit titles.

## Output

Report in a concise summary:

- **Version & range**: `<local_version> (<short_sha>)` → `<upstream_version> (<short_sha>, <date>)`, commit count.
- **In-scope updates**: grouped by skill or area, with what changed, why it matters, and whether local adaptations (such as `chef-mode`, `elric-help`, runtime model selection, or `gh` paths) are affected.
- **Excluded / skipped changes**: changes touching excluded items per `AGENTS.md` (e.g. `make-bot-ui`, `ketchup-video`, `automations/benny/`, `setup-pstack`, or fixed model defaults).
- **Next step**: ask which in-scope changes the user wants to port. Do not edit files until the user confirms.
