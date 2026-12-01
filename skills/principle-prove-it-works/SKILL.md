---
name: principle-prove-it-works
description: "Apply after completing a task, before declaring done. Verify against the real artifact (run the feature, read the actual value, inspect the diff), not a proxy, self-report, or 'it compiles.'"
disable-model-invocation: true
---

# Prove It Works

Verify every output by checking the real thing directly. Run the feature, read the actual value, or inspect the diff. When a check fails, question how you observed the result before diagnosing the system.

- When a condition must hold throughout an operation, exercise it through the real entry point and use a signal that can catch brief violations from the start until the system settles.

Script the check when you can. A deterministic script lets a reviewer rerun the comparison. Keep the output visible and commit it when the trail must be auditable later.
