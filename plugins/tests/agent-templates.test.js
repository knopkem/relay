import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { RELAY_AGENTS } from "../lib/agent-gate.js"

const AGENT_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "agent")

function agentText(name) {
  return readFileSync(join(AGENT_DIR, `${name}.md`), "utf8")
}

function frontmatter(name) {
  const text = agentText(name)
  const match = text.match(/^---\n([\s\S]*?)\n---/)
  assert.ok(match, `${name}.md has frontmatter`)
  return Object.fromEntries(
    match[1]
      .split("\n")
      .filter((line) => /^[a-z_]+:/.test(line))
      .map((line) => {
        const index = line.indexOf(":")
        return [line.slice(0, index), line.slice(index + 1).trim()]
      }),
  )
}

test("relay subagents stay out of the global subagent catalog", () => {
  for (const role of ["planner", "implementer", "verifier", "watcher"]) {
    const meta = frontmatter(role)
    assert.equal(meta.mode, "subagent", `${role} is a subagent`)
    assert.equal(meta.hidden, "true", `${role} must be hidden from regular sessions`)
  }
})

test("the orchestrator stays selectable", () => {
  const meta = frontmatter("orchestrator")
  assert.equal(meta.mode, "primary")
  assert.notEqual(meta.hidden, "true")
})

test("the interactive planner is selectable, question-capable, and docs-only", () => {
  const meta = frontmatter("relay-planner")
  const text = agentText("relay-planner")
  assert.equal(meta.mode, "primary")
  assert.notEqual(meta.hidden, "true")
  assert.match(text, /^model: __PLANNER_MODEL__$/m)
  assert.match(text, /^# __PLANNER_OPTIONS__$/m)
  assert.match(text, /^\s+question: allow$/m)
  assert.match(text, /^\s+task: deny$/m)
  assert.match(text, /^\s+bash: deny$/m)
  assert.match(text, /never run mandatory interview\s*\n\s*rounds or checklists/)
  assert.match(text, /treat `PLAN\.md` as frozen/)
  assert.doesNotMatch(text, /^\s+hidden: true$/m)
  assert.equal(
    RELAY_AGENTS.has("relay-planner"),
    false,
    "interactive planning must not receive one-shot pipeline guards",
  )
})
