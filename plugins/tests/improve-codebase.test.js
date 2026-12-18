import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..")

function read(path) {
  return readFileSync(join(ROOT, path), "utf8")
}

function command(name) {
  const text = read(`command/${name}.md`)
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

test("/improve-codebase starts the autonomous quality route", () => {
  const { meta, body } = command("improve-codebase")
  assert.equal(meta.agent, "orchestrator")
  assert.equal(meta.subagent, "false")
  assert.equal(meta.subtask, "false")
  assert.equal(body.split("\n")[0], "ENTRY: improve-codebase")
  assert.match(body, /Scope = \$ARGUMENTS/)
  assert.match(body, /quality-planning brief \(Q\)/)
  assert.match(body, /all important improvements/i)
  assert.match(body, /Do not ask the user\s+questions/)
  assert.match(body, /present candidates for selection/)
  assert.match(body, /create HTML, diagrams, or a\s+separate report/)
  assert.match(body, /Follow the normal implement, verify, audit, fix and polish/)
  assert.match(body, /Never\s+read `PLAN\.md`, `HANDOFF\.md` or `ISSUES\.md`/)
})

test("the orchestrator recognizes quality mode only from its initial marker", () => {
  const orchestrator = read("agent/orchestrator.md")
  assert.match(orchestrator, /first non-empty line is exactly `ENTRY: improve-codebase`/)
  assert.match(orchestrator, /dispatch the planner with the quality brief \(Q\)/)
  assert.match(orchestrator, /Do not require\s+`TASK\.md`; empty scope means the entire codebase/)
  assert.match(orchestrator, /marker has no meaning\s+anywhere else in the prompt/)
  assert.match(orchestrator, /## Mode: codebase-quality/)
  assert.match(orchestrator, /## Scope: <the arguments verbatim, or "the entire codebase">/)
  assert.match(orchestrator, /Decide every\s+question yourself and include all important improvements/)
})

test("the planner audits broadly and plans all important work autonomously", () => {
  const planner = read("agent/planner.md")
  assert.match(planner, /## Codebase-quality mode \(`## Mode: codebase-quality` in the brief\)/)
  assert.match(planner, /^\s+question: deny$/m)
  assert.match(planner, /answer every\s+design question yourself, never ask the user/)
  assert.match(planner, /No HTML, diagrams, or separate candidate report/)
  assert.match(planner, /\*\*Correctness and security\*\*/)
  assert.match(planner, /\*\*Architecture\*\*/)
  assert.match(planner, /\*\*Reliability\*\*/)
  assert.match(planner, /\*\*Maintainability\*\*/)
  assert.match(planner, /\*\*Evidence-based performance\*\*/)
  assert.match(planner, /\*\*Verification gaps\*\*/)
  assert.match(planner, /Include \*\*all important improvements\*\* in this one plan/)
  assert.match(planner, /Do not cap the count or stop at a top recommendation/)
  assert.match(planner, /Exclude speculative abstractions, cosmetic churn/)
  assert.match(planner, /Start the implementation order with a baseline milestone/)
  assert.match(planner, /Never put test-case authoring in a milestone/)
  assert.match(planner, /If no important findings exist, write a short no-change `PLAN\.md`/)
})

test("the normal pipeline route remains separate from quality mode", () => {
  const { body } = command("pipeline")
  assert.doesNotMatch(body, /ENTRY:\s*improve-codebase/)
  assert.match(body, /planner\s*\(P\)/)
})
