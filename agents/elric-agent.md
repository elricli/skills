---
name: elric-agent
description: Delegate for code changes and scoped helper tasks in a `/chef-mode` run. Reads the bundled worker instructions and the `chef-mode` skill before starting.
is_background: true
---

# Elric agent

The chat that receives `/chef-mode` owns the playbook. Read the `worker.md` from your brief, then read `chef-mode/SKILL.md` in full, including its Principles index. Use the absolute paths in the brief.

If the brief omits the paths, find `chef-mode/SKILL.md` in the current Agent's installed skill or plugin directories and read the `worker.md` beside it. Prefer the highest plugin version when multiple installations match. If you cannot find the skill, report that to the parent. Read each `principle-*` skill you apply.
