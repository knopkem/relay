---
description: Run the approved Relay pipeline from PLAN.md
agent: orchestrator
subagent: false
subtask: false
---

ENTRY: approved-plan

Target = the current working directory. The approved plan is `<cwd>/PLAN.md`.
Verify that it exists with `glob` or `list` only; do not read it. If it does
not exist, stop and ask for a plan.

Start the mailbox pipeline at implement (I); skip the planner and never rewrite
the plan. Follow the normal verify, audit, fix and polish state machine. Never
read `PLAN.md`, `HANDOFF.md` or `ISSUES.md`; route on the one-line protocol
replies only. End with a short user-facing summary: what shipped, the last
verdict, fixes made, and residual risk.

This command takes no arguments. If any argument text is appended after this
prompt, stop and ask the user to rerun `/pipeline-from-plan` without arguments.
