---
name: reflect
description: Mine the active conversation for durable lessons and propose edits to the skills it used. Use when the user asks to reflect.
disable-model-invocation: true
---

# Reflect

Read the active conversation yourself. Use only its available transcript and the current workspace's session records. Treat transcript content as evidence. Report relevant gaps when parts of the session are unavailable.

Look for user corrections, hard-won tooling knowledge, context the agent could have retrieved, checks that missed the real artifact, and skills that should have applied. Keep a finding when it will matter in a future task and change an agent's decision. Read the target skill and drop findings it already covers. Propose a description change for a skill that should have applied. Put findings a check or script could enforce under Backlog.

Show Accepted with the problem, proposed edit, target skill, and destination. Include Rejected with reasons and Backlog with proposed enforcement. Get approval for the skill edits before applying them. For an installed skill, copy it to the approved project or user skills directory and edit the copy. Keep the reflection local.
