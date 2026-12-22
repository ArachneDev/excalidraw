// How a Claude session is started: its tools (a fixed list in a fixed order, so the
// prompt cache keeps hitting), the canvas tools' context, the path guard, the model,
// limits and the child environment with the subscription token.
import { query } from "@anthropic-ai/claude-agent-sdk";
import { makeCanvasServer, CANVAS_TOOL_NAMES, CANVAS_SERVER } from "./tools/index.js";
import { makeGuardHook } from "./guard.js";
import { childEnv } from "./claude-env.js";

const BUILTIN = ["Read", "Glob", "Grep", "WebSearch", "WebFetch"]; // fixed list and order: toggling web never changes the prompt

export function startQuery(agent, { model, input, abort, resume }) {
  const server = makeCanvasServer({
    canvas: () => agent.canvas(),
    op: (op, args, o) => agent.op(op, args, o),
    streamed: {
      wait: () => agent.run?.streamChain || Promise.resolve(),
      get applied() { return agent.run?.streamApplied || new Set(); },
      confirm: (ids) => { for (const id of ids) agent.run?.unconfirmed.delete(id); },
    },
    research: { start: (a) => agent.lookups.start(a), status: () => agent.lookups.status() },
    notes: { update: (edit) => agent.saveNote(edit) },
    library: agent.library,
    pointAt: (l) => agent.pointAt(l),
    root: () => agent.root(),
    webEnabled: () => agent.web,
    addFile: (f) => agent.addFile(f),
  });
  const allowed = [...BUILTIN, ...CANVAS_TOOL_NAMES];
  return query({
    prompt: input,
    options: {
      cwd: agent.root(),
      systemPrompt: agent.systemPrompt(),
      settingSources: [],
      tools: BUILTIN,
      allowedTools: allowed,
      permissionMode: "dontAsk",
      mcpServers: { [CANVAS_SERVER]: server },
      strictMcpConfig: true,
      hooks: { PreToolUse: [{ hooks: [makeGuardHook(() => ({ root: agent.root(), webEnabled: agent.web }), new Set(allowed))] }] },
      includePartialMessages: true,
      model,
      effort: "medium",
      maxTurns: agent.config.limits.maxTurns,
      resume,
      abortController: abort,
      env: childEnv({ token: agent.token, configDir: agent.config.dirs.claude }),
      stderr: (d) => { if (/error/i.test(d)) console.error(`claude[${agent.canvasId.slice(0, 8)}]: ${d.trim().slice(0, 500)}`); },
    },
  });
}
