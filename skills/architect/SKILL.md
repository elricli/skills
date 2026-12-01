---
name: architect
description: Sketch types, signatures, and module boundaries before implementation. Use for /architect or a design choice that affects the shape of the code.
disable-model-invocation: true
---

# Architect

Trace the systems the change touches before you write code. Sketch two plausible designs for the types, signatures, and module boundaries. Choose the one with clear ownership of state, one way to do each task, and the least for callers to know. Revisit the design when the same workaround keeps appearing.

For a large or contested design, use [arena](../arena/SKILL.md) when the current Agent supports the required delegation. Compare the candidates in the current conversation when delegation is unavailable.
