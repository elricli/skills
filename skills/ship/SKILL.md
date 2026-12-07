---
name: ship
description: >-
  Commit and push repository changes, automatically create an annotated SemVer
  tag or publish a GitHub/GitLab Release when the repo or CI uses tags/releases
  to deploy, and watch triggered CI runs to completion by default. Use whenever
  the user asks to "ship", "commit and push", "release it", "发布", "提交推送",
  or deliver current changes upstream.
disable-model-invocation: true
---

# Ship

Deliver the current repository state end to end: inspect and verify changes, commit and push, automatically tag or publish a release when the repository's release flow requires it, and watch triggered CI/CD runs by default.

## Modes

Select one delivery mode based on repository signals (explicit user instructions always override auto-detection):

- **`push-only`**: commit (if dirty) and push the current branch.
- **`push + tag`**: commit, push the branch, create and push an annotated tag.
- **`push + tag + release`**: commit, push the branch, create and push an annotated tag, and publish a Release on the remote host.

CI watching defaults to **on**. Skip waiting only when the user explicitly opts out (for example, `--no-watch`, "don't watch CI", or "不用监听").

## Release Trigger Detection

Inspect signals in priority order:

1. **Repo docs (`AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md`)**: follow explicit versioning, tagging, validation, and post-push rules first (for example, running a version-bump script without tagging).
2. **CI/CD and release configs** (`.github/workflows/*.yml`, `.gitlab-ci.yml`, `.goreleaser.yml`, `.circleci/config.yml`, `cloudbuild.yaml`):
   - `on.release` (`published` / `created`) -> `push + tag + release`.
   - `on.push.tags` (such as `v*`, `release-*`) -> `push + tag`, or `push + tag + release` if the repo also publishes Releases for tags.
   - Only `on.push.branches` or no release workflow -> `push-only`.
3. **Tag and release history**: inspect `git tag --sort=-v:refname | head -20` and `gh release list --limit 5` (when `gh` is available) to infer the tag format (`vX.Y.Z`, `X.Y.Z`, `<pkg>@X.Y.Z`) and whether tags normally get paired with Releases.
4. **Branch guard**: on a non-default branch (not `main`/`master`/repo default), default to `push-only` unless the user explicitly asks to tag or release from that branch.

## VCS Detection (`jj` First, `git` Fallback)

Check whether `.jj` exists and `jj` is installed (`[ -d .jj ] && command -v jj >/dev/null 2>&1`):

- **With `jj`**: use `jj --no-pager` for status, diff, log, commit, bookmark update (`jj --no-pager bookmark set <branch> -r @-`), and branch push (`jj --no-pager git push --bookmark <branch>`).
- **Without `jj`**: use standard `git` commands (`git status --short`, `git diff`, `git add`, `git commit`, `git push -u origin HEAD`).
- **Annotated tags**: always create and push annotated tags with `git tag -a <tag> <commit> -F <file>` and `git push origin <tag>`. In colocated `.jj` + `.git` repos, resolve the exact shipped commit via `jj --no-pager log -r '<branch>' --no-graph -T 'commit_id'` so Git tags that exact commit.

## Stop-and-Ask Gates

Stop and confirm with the user before mutating history or publishing if you hit any of these:

- Secrets, `.env` files, runtime databases, build artifacts, or unrelated working-tree changes.
- A breaking change that requires bumping `MAJOR`.
- First-ever tag in a repository with no tag history.
- Ambiguous multi-package or monorepo tag conventions.
- Remote divergence (non-fast-forward) or unrelated commits in the outgoing push range.
- No CI tag/release trigger exists, yet the repo has manual release history and it is unclear whether this push should cut a release.

## Workflow

1. **Inspect state, rules, and triggers**
   - Check working tree, current branch/bookmark, recent commits, remotes, and outgoing commit range (`jj --no-pager status`, `jj --no-pager bookmark list`, `jj --no-pager log -r 'ancestors(@, 8)'`, or `git status --short`, `git branch --show-current`, `git log -n 8 --oneline`, `git remote -v`).
   - Read repo rules (`AGENTS.md` etc.), CI/release configs, and recent tags/releases to pick the delivery mode.

2. **Audit diffs**
   - Review all modified and untracked files. Never blindly `git add -A` when unrelated or sensitive files are present.

3. **Run verification**
   - Run checks defined in `AGENTS.md` first; otherwise run project checks matching the changed surface (tests, lint, typecheck, build). Do not skip failing checks.

4. **Bump version files (if required) and commit**
   - If repo rules or release tooling require bumping manifest/package versions before shipping, update them and re-run affected checks.
   - If the working tree has changes, commit with a clear message matching the repo's style (include concise `Summary`, `Rationale`, and `Tests` sections when appropriate; omit `Co-authored-by` trailers unless requested).
   - If the working tree is clean and local commits are already ahead of the remote, skip committing and proceed to push/release.

5. **Resolve the next tag (for `push + tag` and `push + tag + release`)**
   - Match the repo's tag prefix/format (default `vMAJOR.MINOR.PATCH`).
   - Default SemVer rules: features increment `MINOR` and reset `PATCH` to `0`; fix/chore/docs/skill-only changes increment `PATCH`; breaking changes require confirmation for `MAJOR`.
   - Confirm the tag does not already exist locally or on `origin`. Never move or reuse an existing tag unless explicitly instructed.

6. **Push in strict order: branch -> tag -> release**
   - Push the branch/bookmark first and verify it succeeded.
   - If tagging: create an annotated tag pointing to the shipped commit with concise update notes and verification commands, then push the tag to `origin`.
   - If releasing: publish the release with matching notes (`gh release create <tag> --title "<tag> · <short title>" --notes-file <file>` on GitHub; `glab release create` on GitLab when available; otherwise note that only the tag was pushed).

7. **Watch triggered CI/CD runs (default on)**
   - Wait briefly (5-10 seconds) for remote workflows to register, then look up runs for the shipped commit/tag (`gh run list --commit <sha> --limit 10` on GitHub; `glab ci status` on GitLab).
   - **Default (watch enabled)**: watch all triggered runs to completion (`gh run watch <run-id> --exit-status`). If a run fails, inspect failing logs (`gh run view <run-id> --log-failed`) and summarize the cause.
   - **Opt-out (`--no-watch`)**: report any detected run URL(s) and initial state without waiting.
   - If no workflow was triggered, state that explicitly.

8. **Verify and honor post-push rules**
   - Confirm worktree state, shipped commit SHA, remote ref/tag (`git ls-remote`), release URL (if created), and CI results.
   - Execute any post-push instructions documented in `AGENTS.md`.

## Final Response

Report only verified facts:

- Delivery mode chosen and why (for example, `push-only`, `push + tag`, or `push + tag + release` based on detected workflow/rules)
- Commit SHA and subject (or note that existing commits were pushed)
- Branch push status, tag name, and Release URL (when applicable)
- Validation commands that passed
- CI/CD run status and URLs (or confirmation that watching was skipped / no runs triggered)
- Any remaining untracked/modified files or post-push follow-ups
