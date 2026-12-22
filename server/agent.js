// One Claude session per canvas, started on the first Send and kept warm between
// messages (streaming input). Nothing runs without a Send: lookups and their
// follow-up turn belong to the run the owner started.
import { query } from "@anthropic-ai/claude-agent-sdk";
import { readFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { makeCanvasServer, toolName, CANVAS_TOOL_NAMES, CANVAS_SERVER, pluginPrompt } from "./tools.js";
import { makeGuardHook } from "./guard.js";
import { PartialArrayReader } from "./partial-json.js";
import { Lookups } from "./research.js";
import { viewContext, bounds, unionBounds } from "./scene.js";
import { childEnv } from "./claude-env.js";
import { restoreChanges } from "./history.js";
import { Usage } from "./usage.js";

const BUILTIN = ["Read", "Glob", "Grep", "WebSearch", "WebFetch"]; // fixed list and order: toggling web never changes the prompt
const STREAMED_TOOL = toolName("add_elements");

class InputQueue {
  constructor() { this.items = []; this.waiters = []; this.closed = false; }
  push(m) { if (this.closed) return; const w = this.waiters.shift(); if (w) w({ value: m, done: false }); else this.items.push(m); }
  close() { this.closed = true; for (const w of this.waiters.splice(0)) w({ value: undefined, done: true }); }
  [Symbol.asyncIterator]() {
    return { next: () => (this.items.length ? Promise.resolve({ value: this.items.shift(), done: false }) : this.closed ? Promise.resolve({ value: undefined, done: true }) : new Promise((r) => this.waiters.push(r))) };
  }
}

const userMessage = (text) => ({ type: "user", message: { role: "user", content: text }, parent_tool_use_id: null });

export class CanvasAgent {
  constructor({ config, token, store, hub, history, projects, notes, usage, library, canvasId }) {
    Object.assign(this, { config, token, store, hub, history, projects, notes, usage, library, canvasId });
    this.basePrompt = [readFileSync(path.join(config.promptsDir, "excalidraw-agent.md"), "utf8").trim(), pluginPrompt()].filter(Boolean).join("\n\n");
    this.session = null;
    this.run = null;
    this.web = false;
    this.idleTimer = null;
    this.emptyDir = path.join(config.dirs.claude, "no-project");
    mkdirSync(this.emptyDir, { recursive: true });
  }

  canvas() { return this.store.open(this.canvasId); }
  meta() { return this.canvas().meta; }
  root() { const p = this.meta().project; return p && this.projects.has(p) ? this.projects.folder(p) : this.emptyDir; }

  broadcast(msg) { this.hub.broadcast(this.canvasId, msg); }
  state() {
    return { running: !!this.run, lookups: this.lookups ? this.lookups.pending() : 0, sessionActive: !!this.session, model: this.session?.model || null, usage: this.run?.tokens || null, today: this.usage.today() };
  }
  pushState() { this.broadcast({ t: "runState", ...this.state() }); }
  log(entry) { this.store.appendChat(this.canvasId, entry); this.broadcast({ t: "chat", entry: { ...entry, at: Date.now() } }); }

  /** Run something in the owner's tab; elements it returns are stored and sent to other tabs at once. */
  async op(op, args, { slow = false } = {}) {
    const timeoutMs = slow ? this.config.limits.slowOpTimeoutMs : this.config.limits.opTimeoutMs;
    const result = await this.hub.request(this.canvasId, op, args, { preferred: this.run?.driver, timeoutMs });
    if (result?.elements?.length) {
      const accepted = this.store.applyElements(this.canvasId, result.elements);
      if (accepted.length) this.hub.broadcast(this.canvasId, { t: "elements", elements: accepted }, this.hub.driver(this.canvasId, this.run?.driver));
    }
    return result;
  }

  pointAt(list) {
    const b = unionBounds((list || []).map((e) => ("w" in e ? e : bounds(e))));
    if (!b) return;
    this.broadcast({ t: "collab", claude: { x: b.x + b.w / 2, y: b.y + b.h / 2, ids: (list || []).map((e) => e.id).slice(0, 200) } });
  }

  systemPrompt() {
    const meta = this.meta();
    const parts = [this.basePrompt.trim()];
    if (meta.project && this.projects.has(meta.project)) {
      parts.push(this.projects.contextBlock(meta.project));
      const rules = this.notes.rules(meta.project, meta);
      parts.push(`# Saved rules\n\nFor every canvas in this project:\n${rules.project.map((r) => `- ${r}`).join("\n") || "(none)"}\n\nFor this canvas ("${meta.name}"):\n${rules.canvas.map((r) => `- ${r}`).join("\n") || "(none)"}`);
    } else {
      parts.push("# Project\n\nNo project is chosen for this canvas, so there are no notes to read. Work from the canvas and the owner's messages, and suggest picking a project when facts are needed.");
    }
    return parts.join("\n\n");
  }

  startSession(model) {
    clearTimeout(this.idleTimer);
    const meta = this.meta();
    const input = new InputQueue();
    const abort = new AbortController();
    const self = this;
    this.lookups = new Lookups({
      config: this.config, token: this.token, root: this.root(),
      webEnabled: () => this.web,
      op: (op, args) => this.op(op, args),
      deliver: (job) => this.deliverLookup(job),
      onChange: () => this.pushState(),
    });
    const server = makeCanvasServer({
      canvas: () => this.canvas(),
      op: (op, args, o) => this.op(op, args, o),
      streamed: {
        wait: () => self.run?.streamChain || Promise.resolve(),
        get applied() { return self.run?.streamApplied || new Set(); },
        confirm: (ids) => { for (const id of ids) self.run?.unconfirmed.delete(id); },
      },
      research: { start: (a) => this.lookups.start(a), status: () => this.lookups.status() },
      notes: { update: (edit) => this.saveNote(edit) },
      library: this.library,
      pointAt: (l) => this.pointAt(l),
    });
    const allowed = [...BUILTIN, ...CANVAS_TOOL_NAMES];
    const q = query({
      prompt: input,
      options: {
        cwd: this.root(),
        systemPrompt: this.systemPrompt(),
        settingSources: [],
        tools: BUILTIN,
        allowedTools: allowed,
        permissionMode: "dontAsk",
        mcpServers: { [CANVAS_SERVER]: server },
        strictMcpConfig: true,
        hooks: { PreToolUse: [{ hooks: [makeGuardHook(() => ({ root: this.root(), webEnabled: this.web }), new Set(allowed))] }] },
        includePartialMessages: true,
        model,
        effort: "medium",
        maxTurns: this.config.limits.maxTurns,
        resume: meta.sessionId || undefined,
        abortController: abort,
        env: childEnv({ token: this.token, configDir: this.config.dirs.claude }),
        stderr: (d) => { if (/error/i.test(d)) console.error(`claude[${this.canvasId.slice(0, 8)}]: ${d.trim().slice(0, 500)}`); },
      },
    });
    this.session = { q, input, abort, model, project: meta.project, readers: new Map() };
    this.pump(this.session);
  }

  closeSession() {
    clearTimeout(this.idleTimer);
    const s = this.session;
    if (!s) return;
    this.session = null;
    s.input.close();
    setTimeout(() => s.abort.abort(), 5000).unref?.();
    this.pushState();
  }

  async pump(s) {
    try {
      for await (const m of s.q) {
        if (this.session !== s) break;
        this.handle(s, m);
      }
    } catch (err) {
      if (this.session === s) {
        this.log({ role: "error", text: `Claude stopped: ${err.message}` });
        // A resume of a session that no longer exists: start fresh next time.
        if (/session|resume/i.test(err.message)) this.store.updateMeta(this.canvasId, { sessionId: null });
      }
    } finally {
      if (this.session === s) {
        this.session = null;
        if (this.run) this.endRun("the session ended");
      }
    }
  }

  handle(s, m) {
    if (m.type === "system" && m.subtype === "init" && m.session_id) {
      if (this.meta().sessionId !== m.session_id) this.store.updateMeta(this.canvasId, { sessionId: m.session_id });
      return;
    }
    if (m.type === "stream_event" && !m.parent_tool_use_id) return this.onStreamEvent(s, m.event);
    if (m.type === "assistant" && !m.parent_tool_use_id) {
      const text = (m.message?.content || []).filter((b) => b.type === "text").map((b) => b.text).join("").trim();
      if (text) this.log({ role: "assistant", text });
      for (const b of m.message?.content || []) {
        if (b.type === "tool_use") this.log({ role: "tool", text: describeToolUse(b) });
      }
      return;
    }
    if (m.type === "result") {
      if (this.run) {
        this.run.outstanding = Math.max(0, this.run.outstanding - 1);
        this.run.tokens = addUsage(this.run.tokens, m.usage);
        if (m.subtype !== "success" && !this.run.stopping) this.log({ role: "error", text: `The run ended early: ${m.subtype}${m.errors?.length ? ` (${m.errors.join("; ")})` : ""}` });
        this.maybeEndRun();
      }
    }
  }

  onStreamEvent(s, ev) {
    if (!ev || !this.run) return;
    if (ev.type === "content_block_start") {
      if (ev.content_block?.type === "tool_use" && ev.content_block.name === STREAMED_TOOL) s.readers.set(ev.index, new PartialArrayReader("elements"));
    } else if (ev.type === "content_block_delta") {
      if (ev.delta?.type === "text_delta") this.broadcast({ t: "chatDelta", text: ev.delta.text });
      else if (ev.delta?.type === "input_json_delta") {
        const reader = s.readers.get(ev.index);
        if (reader) for (const el of reader.push(ev.delta.partial_json || "")) this.applyStreamed(el);
      }
    } else if (ev.type === "content_block_stop") {
      s.readers.delete(ev.index);
    } else if (ev.type === "message_start") {
      this.broadcast({ t: "chatDelta", reset: true });
    }
  }

  /** Draw one element while Claude is still writing the call; the tool handler later skips it. */
  applyStreamed(el) {
    const run = this.run;
    if (!run || typeof el?.id !== "string" || run.streamApplied.has(el.id)) return;
    run.streamChain = run.streamChain.then(async () => {
      if (this.run !== run || run.stopping) return;
      try {
        const res = await this.op("add", { elements: [el], streaming: true });
        if (res.created?.length && !res.errors?.length) {
          run.streamApplied.add(el.id);
          run.unconfirmed.add(el.id);
          this.pointAt(res.created);
        }
      } catch { /* the tool call itself will report problems */ }
    });
  }

  async send({ text, selection, viewport, model, web, ws }) {
    if (typeof text !== "string" || !text.trim()) return;
    const meta = this.meta();
    model = this.config.models.includes(model) ? model : meta.model || this.config.defaultModel;
    this.web = !!web;
    if (meta.model !== model || meta.web !== this.web) this.store.updateMeta(this.canvasId, { model, web: this.web });
    if (this.session && (this.session.model !== model || this.session.project !== meta.project)) this.closeSession();
    const isNewRun = !this.run;
    if (isNewRun) {
      const snapshot = this.history.snapshot(this.canvas(), text);
      this.run = { driver: ws, snapshot, outstanding: 0, tokens: null, started: Date.now(), streamChain: Promise.resolve(), streamApplied: new Set(), unconfirmed: new Set(), stopping: false };
      this.run.timer = setTimeout(() => this.stop("the 10-minute limit was reached"), this.config.limits.runTimeoutMs);
      this.broadcast({ t: "historyChanged" });
    } else {
      this.run.driver = ws;
    }
    ws.lastActive = Date.now();
    if (!this.session) this.startSession(model);
    if (isNewRun) this.lookups.newRun();
    this.log({ role: "user", text });
    const context = viewContext(this.canvas().elements, { viewport, selection: Array.isArray(selection) ? selection.slice(0, 500) : [] });
    const body = `[Web search: ${this.web ? "on" : "off"}]\n[Canvas: ${meta.name}]\n${context}\n\nRequest:\n${text}`;
    this.run.outstanding++;
    this.session.input.push(userMessage(body));
    this.pushState();
  }

  deliverLookup(job) {
    if (this.run) this.run.tokens = addUsage(this.run.tokens, job.usage);
    if (job.fill === "auto" && job.state === "done") return this.maybeEndRun();
    if (!this.session || !this.run) return;
    const msg = job.state === "done"
      ? `Lookup ${job.id} is done (placeholder ${job.placeholderId}, fill "${job.fill}"). Result:\n${job.answer}`
      : `Lookup ${job.id} failed (placeholder ${job.placeholderId}): ${job.error}`;
    this.run.outstanding++;
    this.session.input.push(userMessage(msg));
  }

  maybeEndRun() {
    if (this.run && this.run.outstanding === 0 && this.lookups.pending() === 0) this.endRun();
    else this.pushState();
  }

  async endRun(reason) {
    const run = this.run;
    if (!run) return;
    this.run = null;
    clearTimeout(run.timer);
    await run.streamChain.catch(() => {});
    if (run.unconfirmed.size) {
      // Elements drawn from a call that was never completed or was refused.
      await this.hub.request(this.canvasId, "delete", { ids: [...run.unconfirmed] }, { preferred: run.driver, timeoutMs: this.config.limits.opTimeoutMs })
        .then((r) => r?.elements?.length && this.store.applyElements(this.canvasId, r.elements))
        .catch(() => {});
    }
    this.usage.add(run.tokens);
    if (reason) this.log({ role: "system", text: `Run ended: ${reason}.` });
    this.broadcast({ t: "collab", claude: null });
    this.broadcast({ t: "runDone", tokens: run.tokens, ms: Date.now() - run.started });
    this.pushState();
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.closeSession(), this.config.limits.sessionIdleMs);
    this.idleTimer.unref?.();
  }

  async stop(reason = "stopped by the owner") {
    if (!this.run) return;
    this.run.stopping = true;
    this.lookups?.cancel();
    try { await this.session?.q.interrupt(); } catch { /* already finished */ }
    await this.endRun(reason);
  }

  newChat() {
    this.stopSilently();
    this.closeSession();
    this.store.updateMeta(this.canvasId, { sessionId: null });
    this.store.clearChat(this.canvasId);
    this.broadcast({ t: "chatCleared" });
    return this.projects.refresh();
  }

  stopSilently() {
    if (this.run) this.stop("a new chat was started");
  }

  /** Put back the scene as it was before the last run (or a chosen snapshot). */
  undoRun(name) {
    const list = this.history.list(this.canvasId);
    const snap = name ? list.find((s) => s.name === name) : list[0];
    if (!snap) return { ok: false, message: "No snapshot to go back to." };
    const data = this.history.read(this.canvasId, snap.name);
    const changes = restoreChanges(this.canvas().elements, data.elements);
    const accepted = this.store.applyElements(this.canvasId, changes);
    this.broadcast({ t: "elements", elements: accepted });
    return { ok: true, message: `Restored the canvas to ${new Date(snap.at).toLocaleString("sv-SE")} (${accepted.length} elements changed).` };
  }

  async saveNote(edit) {
    const meta = this.meta();
    if (!meta.project) return { ok: false, message: "This canvas has no project, so there is nowhere to save rules. Ask the owner to pick a project." };
    const res = await this.notes.update(meta.project, meta, edit);
    if (res.ok) this.broadcast({ t: "rules", rules: this.notes.rules(meta.project, meta) });
    return res;
  }

  /** The owner deleted elements: cancel lookups whose placeholder went. */
  onDeleted(ids) {
    if (this.lookups && ids.length) this.lookups.cancelForDeleted(ids);
  }

  shutdown() {
    this.lookups?.cancel();
    this.closeSession();
  }
}

function describeToolUse(b) {
  const name = String(b.name || "").replace(`mcp__${CANVAS_SERVER}__`, "");
  const i = b.input || {};
  const n = i.elements?.length ?? i.changes?.length ?? i.ids?.length ?? i.nodes?.length;
  const detail = i.question ? `: ${String(i.question).slice(0, 80)}` : i.file_path ? `: ${path.basename(i.file_path)}` : i.pattern ? `: ${i.pattern}` : i.query ? `: ${String(i.query).slice(0, 80)}` : n != null ? ` (${n})` : "";
  return `${name}${detail}`;
}

function addUsage(a, u) {
  if (!u) return a;
  const t = a || { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  return {
    input: t.input + (u.input_tokens || 0),
    output: t.output + (u.output_tokens || 0),
    cacheRead: t.cacheRead + (u.cache_read_input_tokens || 0),
    cacheWrite: t.cacheWrite + (u.cache_creation_input_tokens || 0),
  };
}
