---
description: Interactively refine PLAN.md before the Relay pipeline
agent: relay-planner
---

Interactively refine the implementation plan for: $ARGUMENTS

Target = the current working directory. If the task above is empty or
whitespace, use `<cwd>/TASK.md` when it exists; otherwise ask for the task.
Inspect the project first, then ask only blocking decisions through the native
question tool. Update `PLAN.md` as decisions settle, but do not dispatch the
pipeline subagents. When the plan is ready, tell the user that
`/pipeline-from-plan` can start implementation after explicit approval.
