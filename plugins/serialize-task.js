// One task per Relay parent. Each LLM provider serves a single session at a
// time, an agent type serves one task at a time, and a Relay parent session
// (such as the orchestrator) may have only one active subagent, so the state
// machine cannot dispatch verify/audit before the previous result arrives.
//
// The provider comes from the subagent's rendered frontmatter
// (`model: provider/model-id`) in the opencode config agent directory, so
// set-models.py changes are picked up without touching this file.
//
// Locks are acquired in `tool.execute.before` and released in
// `tool.execute.after`, but opencode skips `tool.execute.after` when a task
// call fails before executing (e.g. "Subagent depth limit reached", an abort,
// or a cancel). The `event` hook therefore also releases on tool parts that
// reach a terminal state; without it those calls leak their lock until the
// stale sweep and block every later task on the same provider.
//
// V2 subagent launches are backgrounded: `tool.execute.after` fires as soon as
// the child is started, with result metadata `{ sessionID, status: "running" }`.
// Keep the locks in that case until the child session reaches a terminal
// event, idle, or delivers its background result to the parent.

import fs from "node:fs"
import os from "node:os"
import path from "node:path"

import {
  isRelaySession,
  rememberAgent,
  withAgentTracking,
} from "./lib/agent-gate.js"
import { defineRelayPlugin, registerV2Base } from "./lib/plugin-entrypoint.js"

const STALE_MS = 2 * 60 * 60 * 1000
const running = new Map()
const calls = new Map()
const childCalls = new Map()

const CHILD_DONE_EVENTS = new Set([
  "session.execution.succeeded",
  "session.execution.failed",
  "session.execution.interrupted",
  "session.idle",
  "session.deleted",
])

function configDir() {
  if (process.env.OPENCODE_CONFIG_DIR) return process.env.OPENCODE_CONFIG_DIR
  const base = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config")
  return path.join(base, "opencode")
}

function providerOf(agent) {
  try {
    const text = fs.readFileSync(
      path.join(configDir(), "agent", `${agent}.md`),
      "utf8",
    )
    const match = text.match(/^model:\s*(\S+)/m)
    return match ? match[1].split("/")[0] : "unknown"
  } catch {
    return "unknown"
  }
}

function keysFor(agent, sessionID) {
  const name = agent || "unknown"
  const keys = [`model:${providerOf(name)}`, `agent:${name}`]
  if (sessionID) keys.push(`session:${sessionID}`)
  return keys
}

function release(keys, callID) {
  for (const key of keys) {
    const entry = running.get(key)
    if (!entry) continue
    // Never release a lock that a newer call already owns.
    if (callID != null && entry.callID !== callID) continue
    if (callID == null && calls.has(entry.callID)) continue
    running.delete(key)
  }
}

function forgetChild(record, callID) {
  if (!record?.childSessionID) return
  if (childCalls.get(record.childSessionID) === callID) {
    childCalls.delete(record.childSessionID)
  }
}

function releaseCall(callID) {
  if (!callID) return
  const record = calls.get(callID)
  if (!record) return
  release(record.keys, callID)
  forgetChild(record, callID)
  calls.delete(callID)
}

function sweep() {
  const cutoff = Date.now() - STALE_MS
  for (const [key, entry] of running) {
    if (entry.at < cutoff) running.delete(key)
  }
  for (const [callID, record] of calls) {
    if (!record.keys.some((key) => running.has(key))) {
      forgetChild(record, callID)
      calls.delete(callID)
    }
  }
}

function label(key) {
  if (key.startsWith("model:")) return `model "${key.slice(6)}"`
  if (key.startsWith("agent:")) return `agent "${key.slice(6)}"`
  return `parent session "${key.slice(8)}"`
}

function backgroundChild(metadata, text = "") {
  if (!metadata || typeof metadata !== "object") return null
  if (metadata.status !== "running") return null
  if (typeof metadata.sessionID === "string" && metadata.sessionID) {
    return metadata.sessionID
  }
  const match = String(text).match(/sessionID:\s*([A-Za-z0-9_]+)/)
  return match ? match[1] : null
}

function rememberBackground(callID, childSessionID) {
  if (!callID || !childSessionID) return false
  const record = calls.get(callID)
  if (!record) return false
  record.childSessionID = childSessionID
  childCalls.set(childSessionID, callID)
  return true
}

function eventSessionID(event) {
  return (
    event?.data?.sessionID ??
    event?.properties?.sessionID ??
    event?.properties?.info?.id ??
    event?.properties?.info?.sessionID
  )
}

function isTerminalTaskPart(part) {
  return (
    part?.type === "tool" &&
    part.tool === "task" &&
    (part.state?.status === "completed" || part.state?.status === "error")
  )
}

const OneTaskPerModel = async () =>
  withAgentTracking({
    "tool.execute.before": async (input, output) => {
      if (input?.tool !== "task") return
      if (!isRelaySession(input?.sessionID)) return
      const agent = output?.args?.subagent_type ?? output?.args?.agent ?? ""
      const keys = keysFor(agent, input?.sessionID)
      sweep()
      const busy = keys.filter((key) => running.has(key))
      if (busy.length) {
        throw new Error(
          `Task blocked: ${busy.map(label).join(" and ")} already running a task. Each model serves one session at a time — wait for it to finish.`,
        )
      }
      const now = Date.now()
      for (const key of keys) running.set(key, { at: now, callID: input.callID })
      if (input.callID) {
        calls.set(input.callID, { keys, childSessionID: null })
      }
    },
    "tool.execute.after": async (input, output) => {
      if (input?.tool !== "task") return
      const callID = input?.callID
      const record = callID ? calls.get(callID) : undefined
      if (!record) {
        const agent =
          input?.args?.subagent_type ??
          output?.args?.subagent_type ??
          output?.args?.agent
        if (agent) {
          release(keysFor(agent, input?.sessionID), callID)
        }
        return
      }
      const child = backgroundChild(output?.metadata, output?.output)
      if (child && rememberBackground(callID, child)) return
      releaseCall(callID)
    },
    event: async ({ event } = {}) => {
      const type = event?.type
      if (CHILD_DONE_EVENTS.has(type)) {
        const sessionID = eventSessionID(event)
        const callID = sessionID ? childCalls.get(sessionID) : undefined
        if (callID) releaseCall(callID)
        return
      }
      if (type === "session.synthetic") {
        const childSessionID = event.data?.metadata?.childID
        const callID = childSessionID
          ? childCalls.get(childSessionID)
          : undefined
        if (callID) releaseCall(callID)
        return
      }
      if (type === "session.tool.success" || type === "session.tool.failed") {
        const callID = event.data?.id
        if (!callID) return
        if (type === "session.tool.failed") {
          releaseCall(callID)
          return
        }
        const child = backgroundChild(event.data?.metadata)
        if (child && rememberBackground(callID, child)) return
        if (calls.get(callID)?.childSessionID) return
        releaseCall(callID)
        return
      }
      if (type !== "message.part.updated") return
      const part = event.properties?.part
      if (!isTerminalTaskPart(part)) return
      const callID = part.callID
      if (!callID) return
      const child = backgroundChild(part.state?.metadata)
      if (child && rememberBackground(callID, child)) return
      if (calls.get(callID)?.childSessionID) return
      releaseCall(callID)
    },
  })

export default defineRelayPlugin({
  id: "relay.serialize-task",
  server: OneTaskPerModel,
  setup: async (ctx) => {
    const plugin = await OneTaskPerModel()
    const activeCalls = new Set()
    const v2Plugin = {
      ...plugin,
      event: async ({ event }) => {
        await plugin.event({ event })
        for (const callID of activeCalls) {
          if (!calls.has(callID)) activeCalls.delete(callID)
        }
      },
    }
    const cleanup = await registerV2Base(
      ctx,
      v2Plugin,
      rememberAgent,
      {
        onBefore: (_event, input) => {
          if (input.tool === "task" && input.callID) {
            activeCalls.add(input.callID)
          }
        },
        onAfter: (_event, input) => {
          if (input.callID && !calls.has(input.callID)) {
            activeCalls.delete(input.callID)
          }
        },
      },
    )
    return () => {
      cleanup()
      for (const callID of activeCalls) releaseCall(callID)
      activeCalls.clear()
    }
  },
})
