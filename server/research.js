// Background lookups: each one is its own short Agent SDK query with read-only tools
// in the project folder. The main agent keeps working; results either fill the
// placeholder directly ("auto") or come back to the main agent as a message ("agent").
import { query } from "@anthropic-ai/claude-agent-sdk";
import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { makeGuardHook } from "./guard.js";
import { childEnv } from "./claude-env.js";

const FILE_TOOLS = ["Read", "Glob", "Grep"];
const WEB_TOOLS = ["WebSearch", "WebFetch"];

export class Lookups {
  /**
   * opts: { config, token, root, webEnabled(), op(op,args), deliver(job), onChange() }
   */
  constructor(opts) {
    this.o = opts;
    this.jobs = new Map();
    this.startedThisRun = 0;
    this.prompt = readFileSync(path.join(opts.config.promptsDir, "research-agent.md"), "utf8");
  }

  pending() {
    return [...this.jobs.values()].filter((j) => j.state === "running").length;
  }

  newRun() {
    this.startedThisRun = 0;
  }

  status() {
    return [...this.jobs.values()].map((j) => `${j.id} ${j.state}: ${j.question}`).join("\n");
  }

  async start({ question, placeholder, fill, maxChars = 600 }) {
    const { limits } = this.o.config;
    if (this.pending() >= limits.lookupsConcurrent) throw new Error(`At most ${limits.lookupsConcurrent} lookups can run at once. Wait for one to finish (research_status).`);
    if (this.startedThisRun >= limits.lookupsPerRun) throw new Error(`The limit of ${limits.lookupsPerRun} lookups per run is reached.`);
    const id = `lookup-${randomUUID().slice(0, 8)}`;
    const short = question.length > 60 ? question.slice(0, 57) + "…" : question;
    const ph = await this.o.op("placeholder", { jobId: id, text: `⏳ Looking up: ${short}`, ...placeholder });
    const job = { id, question, fill, maxChars, placeholderId: ph.id, state: "running", abort: new AbortController() };
    this.jobs.set(id, job);
    this.startedThisRun++;
    this.o.onChange();
    this.run(job);
    return job;
  }

  async run(job) {
    const { config, token, root } = this.o;
    const timer = setTimeout(() => job.abort.abort(), config.limits.lookupTimeoutMs);
    const web = this.o.webEnabled();
    let answer = "", error = null, usage = null;
    try {
      const tools = web ? [...FILE_TOOLS, ...WEB_TOOLS] : FILE_TOOLS;
      const q = query({
        prompt: `Question: ${job.question}\nCharacter limit: ${job.maxChars}\nWeb search: ${web ? "available" : "not available"}`,
        options: {
          cwd: root,
          systemPrompt: this.prompt,
          settingSources: [],
          tools,
          allowedTools: tools,
          permissionMode: "dontAsk",
          strictMcpConfig: true,
          mcpServers: {},
          hooks: { PreToolUse: [{ hooks: [makeGuardHook(() => ({ root, webEnabled: web }), new Set(tools))] }] },
          model: config.researchModel,
          effort: "low",
          maxTurns: config.limits.lookupMaxTurns,
          persistSession: false,
          abortController: job.abort,
          env: childEnv({ token, configDir: config.dirs.claude }),
        },
      });
      for await (const m of q) {
        if (m.type === "result") {
          usage = m.usage || null;
          if (m.subtype === "success") answer = String(m.result || "").trim();
          else error = (m.errors && m.errors.join("; ")) || m.subtype;
        }
      }
    } catch (err) {
      error = job.abort.signal.aborted ? (job.state === "cancelled" ? "cancelled" : "timed out") : err.message;
    } finally {
      clearTimeout(timer);
    }
    if (job.state === "cancelled") return;
    job.usage = usage;
    if (!error && !answer) error = "no answer";
    job.state = error ? "failed" : "done";
    job.answer = answer.slice(0, job.maxChars + 200);
    job.error = error;
    try {
      if (error) await this.o.op("fill", { id: job.placeholderId, text: `⚠ Lookup failed: ${error}`, failed: true });
      else if (job.fill === "auto") await this.o.op("fill", { id: job.placeholderId, ...splitSource(job.answer) });
    } catch (err) {
      console.error(`lookup ${job.id}: couldn't update the placeholder: ${err.message}`);
    }
    this.o.deliver(job);
    this.o.onChange();
  }

  /** Cancel one (placeholder deleted) or all (Stop). */
  cancel(filter = () => true) {
    for (const j of this.jobs.values()) {
      if (j.state === "running" && filter(j)) {
        j.state = "cancelled";
        j.abort.abort();
      }
    }
    this.o.onChange();
  }

  cancelForDeleted(deletedIds) {
    const set = new Set(deletedIds);
    this.cancel((j) => set.has(j.placeholderId));
  }
}

/** "answer…\nSource: a.md" -> { text, source } */
export function splitSource(answer) {
  const m = answer.match(/\n\s*Source:\s*(.+)\s*$/i);
  return m ? { text: answer.slice(0, m.index).trim(), source: m[1].trim() } : { text: answer.trim() };
}
