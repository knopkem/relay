---
description: Autonomously audit and improve codebase quality through Relay
agent: orchestrator
subagent: false
subtask: false
---

ENTRY: improve-codebase

Target = the current working directory. Scope = $ARGUMENTS; when empty, audit
the entire codebase.

Run the mailbox pipeline with the quality-planning brief (Q) at step 1. The
planner decides every design question from repository evidence and includes
all important improvements in one milestone-based PLAN.md. Do not ask the user
questions, present candidates for selection, or create HTML, diagrams, or a
separate report.

Follow the normal implement, verify, audit, fix and polish state machine. Never
read `PLAN.md`, `HANDOFF.md` or `ISSUES.md`; route on the one-line protocol
replies only. End with a short user-facing summary: what shipped, the last
verdict, fixes made, and residual risk.
