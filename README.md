# Relay

A ticket-free subagent pipeline for [OpenCode](https://opencode.ai): a strong
planner designs a detailed implementation blueprint, a fast implementer fills
it in in one session, and the same strong model verifies — authoring tests
from the plan, reviewing, and polishing. No work items, no commits, no process
gate. Reports live in files; the orchestrator is a tiny router that parses
one-line protocol replies.

## Quick start

From the checkout root:

```bash
npm install
./scripts/install.sh
```

Relay's plugins provide OpenCode V1 1.18.29+ and V2 entrypoints. V2 loads the
stable-ID default definitions; the V1 `server` entrypoints remain available
for existing installations. Restart OpenCode after installing.

Then in any project:

```bash
opencode
/pipeline Add OAuth token refresh to the auth module
```

For interactive planning, use:

```bash
/refine Add OAuth token refresh to the auth module
/pipeline-from-plan
```

For an autonomous codebase-quality pass, use:

```bash
/improve-codebase
/improve-codebase src/auth, preserve the public API
```

## How a run works

```
/pipeline <task>          # or /pipeline with the brief in TASK.md

planner     → PLAN.md     → PLAN: ok / PLAN-FAIL
implementer → HANDOFF.md  → IMPL: ok / BLOCKED
verifier    → ISSUES.md   → VERIFY: pass changed=app|tests|none / VERIFY: fail
audit       → ISSUES.md   → AUDIT: pass / AUDIT: fail
polisher    → ISSUES.md   → FIXED: ok / BLOCKED
```

`/refine` uses the strong planner model interactively to produce or revise
`PLAN.md`. Your later `/pipeline-from-plan` command is the explicit approval:
it switches the current session to the orchestrator at implementation and
skips the one-shot planner. Start a new session first when you want the router
to begin without the planning conversation; `PLAN.md` remains on disk.

**Mailbox protocol.** Full reports live at fixed paths in the target root
(`PLAN.md`, `HANDOFF.md`, `ISSUES.md`); every subagent replies with a single
protocol line. The orchestrator never reads the artifacts and never carries
report content, so its context stays tiny and it works even on a weak, local
model. It is a 6-state router: plan → implement → verify → audit, with
fix/polish rounds (resuming the implementer or the polishing verifier) capped
at 5. An audit runs only when the verifier changed application code
(`changed=app`).

1. **plan** — a fresh `planner` writes `PLAN.md` (and `AGENTS.md` if missing).
2. **implement** — a fresh `implementer` follows the plan in one go, keeping
   `HANDOFF.md` current as it works.
3. **verify** — a fresh `verifier` authors tests from the plan's test plan,
   reviews, fixes small/medium findings itself and appends to `ISSUES.md`.
   `VERIFY: pass changed=app` means it touched application code.
4. **audit** — only after `changed=app`, a fresh read-only `verifier` checks
   the verifier's own application changes.
5. **fix / polish** — `VERIFY: fail` resumes the `implementer` for a fix
   round; `AUDIT: fail` resumes the polishing verifier. Both are capped at 5
   rounds and stopping at the cap is reported.

A reply with no protocol line means the child was interrupted; the orchestrator
resumes it once with a continuation brief, then stops if it repeats. One
subagent runs at a time (`serialize-task`).

## Usage

| What | How |
|---|---|
| Run the one-shot pipeline | `/pipeline <task>` in the project root; without a task, `/pipeline` reads `TASK.md`. |
| Refine a plan interactively | `/refine <task>`; without a task, `/refine` reads `TASK.md` or asks. |
| Run an approved plan | `/pipeline-from-plan`; starts from `<cwd>/PLAN.md` and skips planning. |
| Improve codebase quality autonomously | `/improve-codebase [scope]`; without a scope, audits the entire codebase. |
| Stop early | Any `PLAN-FAIL`, `BLOCKED`, a second malformed reply, or 5 fix/polish rounds. |

Every run ends with a short user-facing summary: what shipped, the last
verdict, fixes made, residual risk. The orchestrator only sees protocol lines
and task ids — never `PLAN.md`, `HANDOFF.md` or `ISSUES.md`.

## Command

| Command | Does |
|---|---|
| `/pipeline [task]` | Plan → implement → verify → audit, with the fix loop. Without a task, the brief is `TASK.md`; if neither exists, nothing runs. |
| `/refine [task]` | Interactively inspect and refine `PLAN.md` with the strong planner model. |
| `/pipeline-from-plan` | Run the approved `PLAN.md` starting at implementation; never dispatches the planner or rewrites the plan. |
| `/improve-codebase [scope]` | Autonomously audit for broad quality improvements, put all important ones in one milestone-based `PLAN.md`, then implement and verify. |

## Autonomous codebase quality

`/improve-codebase` reuses the normal mailbox pipeline with a quality-planning
brief. The planner audits correctness, security, reliability, architecture,
maintainability, evidence-based performance, and verification gaps. It answers
every design question from repository evidence, respects project conventions
and ADRs, and includes every important improvement in one plan without asking
the user to choose.

Priorities only order milestones. The plan starts with baseline build and test
commands, keeps each milestone buildable, and maps every finding to acceptance
criteria and the test plan. Tests remain the verifier's work. A healthy
repository gets an explicit no-change plan rather than invented cleanup. The
route creates no HTML, diagrams, or separate candidate report.

## Agents

| Agent | Mode | Model | Role |
|---|---|---|---|
| `orchestrator` | primary | own role | Zero-read router: parses one-line protocol replies and follows the state machine. Never reads artifacts or code; never edits. `read`/`bash` allowed for Zen free-tier compatibility. |
| `relay-planner` | primary | = planner | Interactive planning front end. Inspects the project, asks only blocking questions through OpenCode’s question UI, and updates `PLAN.md`; never dispatches or implements. |
| `planner` | subagent | good | Writes the blueprint (`PLAN.md`) with exact signatures, step logic, wiring, edge cases, acceptance criteria and a test plan; in quality mode audits and plans all important improvements autonomously. Creates `AGENTS.md` only if missing. Replies `PLAN: ok`. |
| `implementer` | subagent | fast | Fills in the entire blueprint in one session, writes `HANDOFF.md`. Never redesigns interfaces, never writes tests, never uses git. Resumed for fixes (`ISSUES.md`); replies `IMPL: ok` / `BLOCKED`. |
| `verifier` | subagent | = planner | Fresh session: tests from the plan first, then spec/quality review, then fixes small/medium findings itself, appending everything to `ISSUES.md`. Re-check, audit (read-only) and fix modes. Replies `VERIFY` / `AUDIT` / `FIXED`. |
| `watcher` | subagent | = verifier | Read-only supervisor for the running implementer. Answers `ask_supervisor` with ≤2 sentences of direction, and powers the passive advisories. Never edits. |

The four pipeline subagents are `hidden: true`, so ordinary `build`/`plan`
sessions do not see them in the subagent catalog and pick their own workflow.
The orchestrator still dispatches them by ID. `/pipeline` starts the one-shot
route; `/refine` and `/pipeline-from-plan` provide the approved-plan route.

All prompts end with the same terse voice contract.

## Features

All guards below run only in the pipeline's own agent roles (`orchestrator`,
`planner`, `implementer`, `verifier`, `watcher`); ordinary `build`/`plan`
sessions never see them. The supervisor is narrower still: it only ever acts
for the `implementer`. Scoping lives in `plugins/lib/agent-gate.js`.

### Parallel supervision — `plugins/supervise.js`

A read-only `watcher` on the good model steers the fast implementer mid-task:

- **`ask_supervisor`** — the implementer pulls ≤2 sentences of direction when
  stuck (budget 10, one ask per minute).
- **Canned advisories** — deterministic nudges after 15+ edits with no
  build/test run, 40+ exploration steps, or the same failing command twice.
- **Prereview** — every 25 tool calls the watcher reviews progress in the
  background; the note is injected only if still fresh.

Modes: `RELAY_SUPERVISE=off` (disable), `advisory` (canned nudges only),
`pull` (ask only, no escalation or prereview), `full` (default).
`RELAY_SUPERVISE_DEBUG=1` logs every event to
`.relay/supervise.jsonl`. Notes arrive in the implementer session as
`[supervisor] …` synthetic parts. Details:
[docs/supervision-v2.md](docs/supervision-v2.md).

### Loop breaker — `plugins/loop-breaker.js`

Aborts near-duplicate tool calls — same action 3× in a row, identical failure
output 3×, or 15 consecutive edits to one file without running a command — so the fast
model cannot loop indefinitely. Aborts accumulate per session: after 10 aborts
the session is locked (every tool call is rejected with an instruction to reply
`BLOCKED`), and the first call after the lock also aborts the session via the
client, so a model that ignores the errors is stopped instead of spinning.
Thresholds are constants at the top of the file. Disable with
`RELAY_LOOP_BREAKER=off`.

### Write guard — `plugins/write-guard.js`

Language-agnostic: reroutes bash file writes to a direct write. Simple heredoc
writes inside the project (`cat > f <<'EOF'`, `cat >> f <<'EOF'`,
`tee [-a] f <<'EOF'`) are applied and the bash command is replaced with a
success note; inline interpreter writes (`python3 - <<…`, `node -e …`) and
in-place editors (`sed -i`, `perl -i`) are rejected with a pointer to the
write/edit tools; writes outside the project and unrelated commands are left
untouched. Disable with `RELAY_WRITE_GUARD=off`.

### One task per model — `plugins/serialize-task.js`

A `task`/`subagent` may start only when its model provider, its agent type,
and its Relay parent session are free. Background V2 subagents keep their locks
until the child session finishes or delivers its result.

### Compaction ledger — `plugins/compaction-ledger.js`

Injects the existing `PLAN.md` / `AGENTS.md` / `HANDOFF.md` / `ISSUES.md` into
compaction prompts so long sessions re-read their durable memory instead of a
lossy summary.

## Models

Agent files carry placeholders (`__ORCHESTRATOR_MODEL__`, `__PLANNER_MODEL__`,
`__VERIFIER_MODEL__`, `__IMPLEMENTER_MODEL__`, `# __<ROLE>_OPTIONS__`);
`scripts/set-models.py` resolves them from gitignored `models.local.json` into
gitignored `agent.local/` and links it into `~/.config/opencode/agent`.
Defaults: verifier → planner, orchestrator → planner, watcher → verifier;
planner/verifier/watcher think at effort `medium`, implementer and
orchestrator think off (`reasoningEffort: none`, `enable_thinking: false`).
`relay-planner.md` reuses the planner model and reasoning selection.

```bash
python3 scripts/set-models.py                   # interactive picker (models + thinking)
python3 scripts/set-models.py --orchestrator M  # change one role, re-render
python3 scripts/set-models.py --render          # after editing models.local.json
python3 scripts/set-models.py --implementer-think on   # per-role thinking
python3 scripts/set-models.py --planner-effort high    # per-role effort
```

The orchestrator only routes on one-line protocol replies, so any model that
can tool-call works; a small local one is enough. Sharing the planner model is
fine and is the default.

## Install and uninstall

`npm install` installs the official `@opencode/plugin` runtime used by the
native V2 entrypoints. `./scripts/install.sh` renders the agents, links
`command/` and links every `plugins/*.js` into
`~/.config/opencode/plugins/`. It is idempotent, never clobbers real files,
prunes only its own dead links, and supports `--dry-run`. After changing Relay
sources, run `./scripts/reload.sh` to re-render/link and restart OpenCode's
background service (plugins are loaded by that persistent process, not the
TUI). Manual install and flag reference: [INSTALL.md](INSTALL.md).

To uninstall, remove the symlinks under `~/.config/opencode/{agent,command,
plugins}` that point into this repo, then restart OpenCode.

**Do not delete** `agent.local/` or `models.local.json` while
`~/.config/opencode/agent` points at `agent.local` — that removes every agent
from OpenCode. Remove both only together, when uninstalling.

## Verifying this repo

```bash
python3 -m py_compile scripts/set-models.py
node --check plugins/*.js
node --test plugins/tests/*.test.js
npm ls @opencode/plugin
python3 scripts/set-models.py --render --no-link   # re-render from models.local.json
grep -R "__.*_MODEL__\|_OPTIONS__\|__IF" agent.local   # must print nothing
```

`node --test` covers V1 and V2 plugin behavior with mock contexts — no models or
network. After changing OpenCode versions, verify the real plugin loader in a
scratch project: run `opencode`, then `/pipeline <task>`, and inspect
`PLAN.md`, `HANDOFF.md` and `ISSUES.md`. Also verify `/refine <task>` asks only
when needed and `/pipeline-from-plan` starts at the implementer.

## Design notes

- **Mailbox orchestrator.** Reports are files, replies are one-line statuses,
  briefs are templates with a `<T>` slot. The router's whole context is a round
  counter and two task ids — no compaction, no prefill spiral, safe on a 9B
  local model.
- **No step caps, durable state.** Agents have no `steps:` limit; the
  implementer keeps `HANDOFF.md` current so an interrupted dispatch resumes
  from disk. A reply without a protocol line gets one continuation prompt
  before the orchestrator stops the run.
- **Plan is the contract.** The implementer treats PLAN.md as authoritative
  and reports any deviation with the exact plan line instead of improvising.
- **Tests are independent.** The implementer never writes tests; the verifier
  authors them from the plan's test plan before fixing anything, and must
  justify any test it changes. A conditional fresh audit checks the
  verifier's own app-code changes.
- **Fix where it is cheap.** Small/medium findings are fixed by the verifier
  directly; only rewrite-scale blockers go back to the implementer, so
  ping-pong rounds stay rare.
- **Zen free-tier compatible.** OpenCode Zen free-tier models refuse requests
  where `read` or `bash`/`shell` is denied
  ([#51241](https://github.com/anomalyco/opencode/issues/51241),
  [#51315](https://github.com/anomalyco/opencode/issues/51315)), so the
  orchestrator allows both. Assign free-tier models only to roles without
  denied `read`/`bash` (the planner denies `bash`).
- **Parallel supervision.** A read-only watcher on the good model steers the
  fast implementer mid-task: pull via `ask_supervisor`, failure-aware canned
  advisories (same failing command, edits since the last passing command), a
  watcher escalation when a trigger fires, and an async prereview. A
  loop-breaker abort also queues a "write HANDOFF.md, then reply BLOCKED"
  nudge. When the watcher model equals the implementer's, supervision drops
  to `pull`: `ask_supervisor` stays (fresh context still helps), escalation
  and prereview are off.
