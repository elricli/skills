---
name: jj-rex-parallel-dev
description: Manage parallel multi-agent development in a single colocated jj + Git repo using sibling jj workspaces and Rex tabs. Use for /jj-rex-parallel-dev to spawn a parallel task tab, review and rebase changes back to main, or close and clean up a workspace.
disable-model-invocation: true
---

# jj + Rex parallel development

Coordinate parallel tasks in a single colocated `jj` + Git repository using one Rex session per project. The main tab stays in the primary repository (`default` workspace) to coordinate, review, integrate into `main`, and clean up. Each parallel task runs in a sibling `jj` workspace (`../<repo>-<task>`) with its own Rex tab.

The helper script lives at `scripts/jj-rex.mjs` beside this `SKILL.md`. Run it with `node <skill-dir>/scripts/jj-rex.mjs` from the main repository root.

## Role boundaries

- **Main tab (`default` workspace).** Owns `spawn`, review (`jj log` and `jj diff`), `integrate`, `cleanup`, and remote `git`/`jj` sync.
- **Worker tab (`JJ_REX_ROLE=worker`).** Works only inside its own workspace root (`jj workspace root`). Never moves `main`, never edits the main repository or sibling workspaces, and never runs `rex window close` or `jj workspace remove`.

## Prerequisites

- The main repository is a `jj` repo (either pure `jj` or colocated `jj` + Git). If only `.git` exists, initialize `jj` once with `jj --no-pager git init --colocate`.
- You are running inside a Rex session (`REX_BLOCK` is set and `rex whoami --json` succeeds).
- Always pass `--no-pager` when calling `jj` directly from an agent shell.

## Operations

### 1. Spawn a parallel task

Create a sibling `jj` workspace at `../<repo>-<task>` based on `main`, copy common ignored local files (`.env`, `.env.local`, `.env.development`, `.env.development.local`, `.env.test.local`), open a new Rex tab in the same session without stealing focus, and record the tab metadata under `~/.local/state/elricli-skills/jj-rex/` (or `$XDG_STATE_HOME/elricli-skills/jj-rex/`).

**Workspace naming (`<task>`):**

- When the task corresponds to a GitHub issue, use `#<number>-<short-english-slug>` (lowercase English kebab-case, for example, `'#42-oauth-login'` or `'#128-export-csv'`). Always single-quote `#...` names in shell commands so `#` is not treated as a comment.
- Otherwise, use a short lowercase English kebab-case description of the task (for example, `fix-login-redirect`).
- Use an optional leading `#`, then letters, digits, dots, underscores, or hyphens (`#?[a-zA-Z0-9][a-zA-Z0-9._-]*`), and never `default`.

```sh
node <skill-dir>/scripts/jj-rex.mjs spawn '<task>'
```

Optional flags:

- `--base <rev>`: branch from a revision other than `main`.
- `--copy <relpath>`: copy an additional ignored file from the main repo (repeatable).
- `--focus`: switch focus to the new Rex tab immediately.
- `-- <cmd...>`: run a command in the new tab instead of leaving it at an interactive shell.

Because `jj 0.48+` creates a paired Git worktree in colocated mode, both `jj` and `git` (`git status`, `git diff`) work natively inside the sibling directory.

### 2. List active parallel workspaces

Show every `jj` workspace, its commit status (`empty`/`dirty`/`CONFLICT`), its sibling path, and whether its tracked Rex tab is still open:

```sh
node <skill-dir>/scripts/jj-rex.mjs list
```

Pass `--json` for structured output.

### 3. Review and integrate back to `main`

Always inspect the worker's commits and diff from the main tab before integrating (double-quote `<task>` inside revsets so names starting with `#` parse correctly):

```sh
jj --no-pager log -r 'main.."<task>"@'
jj --no-pager diff -r 'main.."<task>"@'
```

When the changes look ready, rebase the task's unmerged commits onto `main`, advance the `main` bookmark to the non-empty tip, and rebase `default@` onto the new `main` (which preserves any uncommitted edits in the main workspace):

```sh
node <skill-dir>/scripts/jj-rex.mjs integrate '<task>'
```

If rebasing introduces conflicts, `integrate` exits with code 2 and does **not** move `main`. Resolve conflicts before re-running `integrate`:

1. Create a resolution commit on top of the conflicted change: `jj --no-pager new <change_id>`.
2. Resolve conflict markers in the affected files and inspect with `jj --no-pager diff`.
3. Squash the resolution into the conflicted commit: `jj --no-pager squash`.
4. Re-run `node <skill-dir>/scripts/jj-rex.mjs integrate <task>`.

### 4. Close the tab and clean up

After `integrate` succeeds (or when discarding a task with `--force`), close only the recorded worker Rex tab, remove the `jj` workspace and its paired Git worktree, delete the sibling directory, and clear the state entry:

```sh
node <skill-dir>/scripts/jj-rex.mjs cleanup '<task>'
```

Safety guards built into `cleanup`:

- Refuses to run when `<task>` still has unmerged non-empty commits unless `--force` is passed.
- Refuses to close the current Rex window or the recorded `mainWindowId`.
- Closes only by exact full `window_id` from the state file under `~/.local/state/elricli-skills/jj-rex/`, never by fuzzy label and never by closing the session.

## Verification before reporting done

After integrating and cleaning up, confirm the final state from the main repository root:

- `jj --no-pager log -n 5` and `git log --oneline -n 5` show the integrated commits on `main`.
- `jj --no-pager workspace list` shows no leftover task workspace.
- `rex window ls --json` confirms the worker tab is closed and the main tab is intact.
- The sibling directory `../<repo>-<task>` no longer exists on disk.
