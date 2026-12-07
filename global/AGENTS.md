# Global Agent Rules

## Version Control (jj / Git)

- If the repository has a `.jj` directory (Jujutsu VCS enabled), prefer `jj --no-pager` for managing changes, commits, diffs, logs, and rebases instead of mutating commits or working-tree state directly with `git`.
- Keep the current workspace or branch isolated; do not create or switch branches without explicit authorization. Before merging or pushing, verify that only commits for the current task are included, and stop immediately if unrelated history is found.
