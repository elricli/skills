---
name: jj-rex-parallel-dev
description: Manage parallel multi-agent development in a single colocated jj + Git repo using sibling jj workspaces and Rex tabs. Use for /jj-rex-parallel-dev to spawn a parallel task tab, review and rebase changes back to main, or close and clean up a workspace.
disable-model-invocation: true
---

# jj + Rex parallel development

Coordinate parallel tasks in one colocated `jj` + Git repo using one Rex session per project. The main tab (`default` workspace) coordinates, reviews, integrates into `main`, and cleans up. Each task runs in a sibling `jj` workspace (`../<repo>-<task>`) with its own Rex tab.

Run the helper script beside this file from the main repository root:

```sh
node <skill-dir>/scripts/jj-rex.mjs <spawn|list|integrate|cleanup> [options]
```

## Role boundaries

- **Main tab (`default`).** Runs `spawn`, review (`jj log`, `jj diff`), `integrate`, `cleanup`, and remote `git`/`jj` sync.
- **Worker tab (`JJ_REX_ROLE=worker`).** Works only inside its own `jj workspace root`. Never moves `main`, edits sibling workspaces, or runs `rex window close` / `jj workspace remove`.

## Prerequisites

- The main repo uses `jj` (initialize a Git repo once with `jj --no-pager git init --colocate`).
- You are in a Rex session (`REX_BLOCK` is set and `rex whoami --json` succeeds).
- Always pass `--no-pager` when calling `jj` from an agent shell.

## Operations

### 1. Spawn a parallel task

Creates `../<repo>-<task>` from `main`, copies common ignored local files (`.env`, `.env.local`, `.env.development`, `.env.development.local`, `.env.test.local`), opens a background Rex tab, and saves metadata under `~/.local/state/elricli-skills/jj-rex/` (or `$XDG_STATE_HOME/elricli-skills/jj-rex/`).

**Naming (`<task>`):**

- GitHub issue: `#<number>-<short-english-slug>` (for example, `'#42-oauth-login'`). Single-quote `#...` in shell commands.
- Otherwise: short lowercase kebab-case (for example, `fix-login-redirect`).
- Pattern: `#?[a-zA-Z0-9][a-zA-Z0-9._-]*`, never `default`.

```sh
node <skill-dir>/scripts/jj-rex.mjs spawn '<task>'
```

Options:

- `--base <rev>`: branch from a revision other than `main`.
- `--copy <relpath>`: copy an extra ignored file from the main repo (repeatable).
- `--focus`: focus the new Rex tab immediately.
- `-- <cmd...>`: run a command in the new tab instead of an interactive shell.

In `jj 0.48+` colocated mode, `jj workspace add` creates a paired Git worktree, so both `jj` and `git` work in the sibling directory.

### 2. List active parallel workspaces

```sh
node <skill-dir>/scripts/jj-rex.mjs list [--json]
```

Shows each `jj` workspace, status (`empty`/`dirty`/`CONFLICT`), path, and tracked Rex tab state.

### 3. Temporary multi-workspace integration (megamerge)

To test multiple workspaces together before integrating into `main`, create a temporary merge commit in the main tab:

```sh
jj --no-pager new main "<ws1>"@ "<ws2>"@
```

Run tests in the main workspace, then abandon the temporary merge when finished:

```sh
jj --no-pager abandon @
```

### 4. Review and integrate back to `main`

Inspect the worker's commits and diff from the main tab first (double-quote `<task>` inside revsets):

```sh
jj --no-pager log -r 'main.."<task>"@'
jj --no-pager diff -r 'main.."<task>"@'
```

Integrate into `main`:

```sh
node <skill-dir>/scripts/jj-rex.mjs integrate '<task>' [--base <bookmark>] [--fetch]
```

What `integrate` does:

1. Snapshots the worker directory (if present and not stale) so recent disk edits are not missed.
2. Stays offline by default. Pass `--fetch` to run `jj git fetch` first. Fails fast if `<base>` is missing or conflicted, and warns if a tracked remote bookmark (such as `main@origin`) is already known to be ahead of `<base>`.
3. Fails fast before rebasing if the worker has multiple non-empty heads (`heads((<base>.."<task>"@) & ~empty())`).
4. Rebases the worker branch onto `<base>` with `jj rebase -b "<task>"@ -o bookmarks(exact:<base>) --simplify-parents`.
5. Exits with code 2 without moving `<base>` if rebasing creates conflicts.
6. Verifies a strict fast-forward descendant relationship and advances `<base>` with `jj bookmark move exact:<base> --to <commit_id>`.
7. Updates `default@`: runs `jj new <base>` when `default@` is empty and undescribed, or `jj rebase -s @ -o <base>` when `default@` has edits or a description.

If `integrate` exits with code 2 on conflicts (resolve from the main tab):

1. `jj --no-pager new <change_id>`
2. Run `jj --no-pager resolve` or edit conflict markers manually, then check `jj --no-pager diff`.
3. `jj --no-pager squash`
4. Re-run `node <skill-dir>/scripts/jj-rex.mjs integrate '<task>'`.

If you continue working in the worker tab after `integrate` (without running `cleanup`), run `jj --no-pager workspace update-stale` inside the worker directory because cross-workspace rebases make the worker copy stale.

### 5. Close the tab and clean up

```sh
node <skill-dir>/scripts/jj-rex.mjs cleanup '<task>' [--force]
```

Closes only the recorded worker Rex tab (by exact `window_id`, never the current or main window), removes the `jj` workspace and paired Git worktree, deletes `../<repo>-<task>`, and clears its state entry. Refuses to run when `<task>` still has unmerged non-empty commits unless `--force` is passed.

## Verification

From the main repo root, confirm:

- `jj --no-pager log -n 5` and `git log --oneline -n 5` show the integrated commits on `main` (in colocated mode, `git status -sb` showing `## HEAD (no branch)` is expected).
- `jj --no-pager workspace list` shows no leftover task workspace.
- `rex window ls --json` shows the worker tab closed and the main tab intact.
- `../<repo>-<task>` no longer exists on disk.
