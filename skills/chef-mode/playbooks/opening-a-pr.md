### Opening a PR

Use this playbook when the task calls for a PR. Follow repository branch and worktree rules, keep unrelated changes out, and prepare small, ordered commits. Use **technical-writing** and **unslop** for the PR and run **no-comments** before review.

Use `type(scope): subject` for the title. Keep the body under 40 lines with `## Why`, `## What changed`, `## Scope`, `## Tradeoffs`, `## Blast Radius`, and `## Verification` in that order. Omit empty sections and link long verification evidence.

Open the PR ready for review unless the user asks for a draft. Use the Agent's PR tool when available and set `draft: false` for a ready PR. On GitHub, fall back to `gh pr create` and use `--base` for the parent branch of a dependent PR. Post the PR URL. Start Babysit when the user requests it or an authorized Autopilot brief assigns it.
