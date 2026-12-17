import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..")

function commandFile(name) {
  return readFileSync(join(ROOT, "command", `${name}.md`), "utf8")
}

function command(name) {
  const text = commandFile(name)
  const match = text.match(/^---\n([\s\S]*?)\n---\n/)
  assert.ok(match, `${name}.md has frontmatter`)
  const meta = Object.fromEntries(
    match[1]
      .split("\n")
      .filter((line) => /^[a-z_]+:/.test(line))
      .map((line) => {
        const index = line.indexOf(":")
        return [line.slice(0, index), line.slice(index + 1).trim()]
      }),
  )
  return { meta, body: text.slice(match[0].length).trimStart() }
}

test("/pipeline remains the one-shot planning route", () => {
  const { meta, body } = command("pipeline")
  assert.equal(meta.agent, "orchestrator")
  assert.equal(meta.subagent, undefined)
  assert.match(body, /^Run the mailbox pipeline on:/)
  assert.doesNotMatch(body, /ENTRY:\s*approved-plan/)
  assert.match(body, /planner\s*\(P\)/)
})

test("/refine uses the interactive planner without dispatching the pipeline", () => {
  const { meta, body } = command("refine")
  assert.equal(meta.agent, "relay-planner")
  assert.equal(meta.subagent, undefined)
  assert.match(body, /native\s+question\s+tool/i)
  assert.match(body, /only blocking decisions/i)
  assert.match(body, /do not dispatch the\s+pipeline subagents/i)
  assert.match(body, /\/pipeline-from-plan/)
})

test("/pipeline-from-plan switches the current session to implementation", () => {
  const { meta, body } = command("pipeline-from-plan")
  assert.equal(meta.agent, "orchestrator")
  assert.equal(meta.subagent, "false")
  assert.equal(meta.subtask, "false", "V1 must also stay in the current session")
  assert.equal(
    body.split("\n")[0],
    "ENTRY: approved-plan",
    "the current-session command needs no subagent preamble",
  )
  assert.match(body, /Verify that it exists with `glob` or `list` only/)
  assert.match(body, /do not read it/)
  assert.match(body, /Start the mailbox pipeline at implement \(I\); skip the planner/)
  assert.match(body, /This command takes no arguments/)
})

test("the approved-plan route adds no command-child nesting level", () => {
  const { meta } = command("pipeline-from-plan")
  for (const field of ["subagent", "subtask"]) {
    assert.notEqual(
      meta[field],
      "true",
      `${field}: a command-child orchestrator cannot dispatch at V2's default depth`,
    )
  }
})

test("the orchestrator accepts only an initial approved-plan marker", () => {
  const orchestrator = readFileSync(join(ROOT, "agent", "orchestrator.md"), "utf8")
  assert.match(orchestrator, /first non-empty line is exactly `ENTRY: approved-plan`/)
  assert.match(orchestrator, /`<T>\/PLAN\.md` exists with `glob` or `list` only/)
  assert.match(orchestrator, /start at\s*\n\s*2\. Never dispatch the planner or rewrite `PLAN\.md`/)
  assert.match(orchestrator, /Otherwise start at 1 and run the planner normally/)
  assert.match(orchestrator, /marker has no meaning\s*\n\s*anywhere else in the prompt/)
})

test("the orchestrator waits for background subagent results", () => {
  const orchestrator = readFileSync(join(ROOT, "agent", "orchestrator.md"), "utf8")
  assert.match(orchestrator, /`<background-result>`\s*\n?message/)
  assert.match(orchestrator, /make no further tool calls and end your turn/)
  assert.match(orchestrator, /Never dispatch another subagent until/)
  assert.match(orchestrator, /never infer a verdict from the launch acknowledgement/)
})

test("set-models renders relay-planner from the reused planner role", () => {
  const python = `
import importlib.util
import os
import tempfile
from pathlib import Path

repo = Path(os.environ["RELAY_REPO"])
spec = importlib.util.spec_from_file_location(
    "set_models",
    repo / "scripts" / "set-models.py",
)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

with tempfile.TemporaryDirectory() as tmp:
    out = Path(tmp) / "agent.local"
    module.OUT_DIR = out
    module.LINK = Path(tmp) / "unused-link"
    selection = {role: "provider/model" for role in module.ROLES}
    selection["planner"] = "provider/strong"
    selection["implementer"] = "provider/fast"
    module.render(selection, link=False)

    rendered = (out / "relay-planner.md").read_text()
    assert "__PLANNER_MODEL__" not in rendered
    assert "__PLANNER_OPTIONS__" not in rendered
    assert "model: provider/strong" in rendered
    assert "reasoningEffort: medium" in rendered
`
  const result = spawnSync(
    "python3",
    ["-c", python],
    { cwd: ROOT, encoding: "utf8", env: { ...process.env, RELAY_REPO: ROOT } },
  )
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
})
