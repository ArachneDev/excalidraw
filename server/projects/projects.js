// The misc_claude clone: one project per top-level folder. Git runs with the
// read/write deploy key written to /tmp (mode 0600), never to the data volume.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdirSync, writeFileSync, readdirSync, readFileSync, existsSync, statSync, chmodSync } from "node:fs";
import path from "node:path";

const run = promisify(execFile);
const KNOWN_HOSTS = new URL("./github_known_hosts", import.meta.url).pathname;
const CONTEXT_FILES = ["CLAUDE.md", "AGENTS.md", "README.md", "index.md"];
export const NOTES_FILE = "excalidraw-agent-notes.md";

export class Projects {
  constructor({ repoDir, repoUrl, branch, deployKey, author }) {
    this.dir = repoDir;
    this.url = repoUrl;
    this.branch = branch;
    this.author = author;
    this.ready = false;
    this.error = null;
    this.lock = Promise.resolve();
    const sshDir = "/tmp/ssh";
    mkdirSync(sshDir, { recursive: true, mode: 0o700 });
    this.keyFile = path.join(sshDir, "deploy_key");
    if (deployKey) {
      writeFileSync(this.keyFile, deployKey.endsWith("\n") ? deployKey : deployKey + "\n", { mode: 0o600 });
      chmodSync(this.keyFile, 0o600);
    }
  }

  env() {
    const [name, email] = this.author.match(/^(.*?)\s*<(.*)>$/)?.slice(1) || ["excalidraw agent", "noreply@example.com"];
    return {
      ...process.env,
      HOME: "/tmp",
      GIT_SSH_COMMAND: `ssh -i ${this.keyFile} -o IdentitiesOnly=yes -o UserKnownHostsFile=${KNOWN_HOSTS} -o StrictHostKeyChecking=yes`,
      GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email,
      GIT_TERMINAL_PROMPT: "0",
    };
  }

  git(args, opts = {}) {
    return run("git", args, { cwd: this.dir, env: this.env(), timeout: 60_000, maxBuffer: 4 << 20, ...opts });
  }

  /** Serialize git work so a fetch and a notes commit never overlap. */
  exclusive(fn) {
    const next = this.lock.then(fn, fn);
    this.lock = next.catch(() => {});
    return next;
  }

  init() {
    return this.exclusive(async () => {
      try {
        if (!this.url) throw new Error("MISC_CLAUDE_REPO is not set");
        if (!existsSync(path.join(this.dir, ".git"))) {
          mkdirSync(path.dirname(this.dir), { recursive: true });
          await run("git", ["clone", "--branch", this.branch, "--single-branch", this.url, this.dir], { env: this.env(), timeout: 120_000 });
        } else {
          await this.git(["fetch", "origin", this.branch]);
          await this.git(["rebase", `origin/${this.branch}`]);
        }
        this.ready = true;
        this.error = null;
      } catch (err) {
        this.error = `project repo: ${err.stderr?.trim() || err.message}`;
        console.error(this.error);
      }
    });
  }

  /** Bring the clone up to date before a new session. Local note commits are rebased on top. */
  refresh() {
    return this.exclusive(async () => {
      if (!existsSync(path.join(this.dir, ".git"))) return;
      try {
        await this.git(["fetch", "origin", this.branch]);
        await this.git(["rebase", `origin/${this.branch}`]);
        await this.pushPending();
      } catch (err) {
        await this.git(["rebase", "--abort"]).catch(() => {});
        console.error(`project refresh: ${err.stderr?.trim() || err.message}`);
      }
    });
  }

  async pushPending() {
    const { stdout } = await this.git(["rev-list", "--count", `origin/${this.branch}..HEAD`]);
    if (Number(stdout.trim()) > 0) await this.git(["push", "origin", `HEAD:${this.branch}`]);
  }

  list() {
    if (!existsSync(this.dir)) return [];
    return readdirSync(this.dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith("."))
      .map((d) => d.name)
      .sort((a, b) => a.localeCompare(b));
  }

  has(name) {
    return typeof name === "string" && this.list().includes(name);
  }

  folder(name) {
    if (!this.has(name)) throw new Error(`unknown project: ${name}`);
    return path.join(this.dir, name);
  }

  /** The project block: its context file(s) in full, plus a list of the other .md files. */
  contextBlock(name) {
    const dir = this.folder(name);
    const parts = [`# Project: ${name}`, `Your working directory is this project's folder. Read its notes with Read, Glob and Grep.`];
    const used = new Set();
    for (const f of CONTEXT_FILES) {
      const p = path.join(dir, f);
      if (existsSync(p) && statSync(p).size < 60_000) {
        parts.push(`## ${f}\n\n${readFileSync(p, "utf8").trim()}`);
        used.add(f);
      }
    }
    const others = listMarkdown(dir).filter((f) => !used.has(f) && f !== NOTES_FILE);
    parts.push(`## Other notes in this project (read on demand)\n${others.length ? others.map((f) => `- ${f}`).join("\n") : "(none)"}`);
    return parts.join("\n\n");
  }
}

function listMarkdown(dir, prefix = "", depth = 0, out = []) {
  if (depth > 3 || out.length > 300) return out;
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    if (d.name.startsWith(".")) continue;
    const rel = prefix ? `${prefix}/${d.name}` : d.name;
    if (d.isDirectory()) listMarkdown(path.join(dir, d.name), rel, depth + 1, out);
    else if (d.isFile() && d.name.toLowerCase().endsWith(".md")) out.push(rel);
  }
  return out.sort();
}
