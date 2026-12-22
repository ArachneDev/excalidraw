// HTTP and WebSocket server. Every request except /healthz passes the Access check.
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { WebSocketServer } from "ws";
import { Store } from "./store.js";
import { History } from "./history.js";
import { Hub } from "./hub.js";
import { Projects } from "./projects.js";
import { Notes } from "./notes.js";
import { Usage } from "./usage.js";
import { Library } from "./library.js";
import { CanvasAgent } from "./agent.js";
import { ordered } from "./reconcile.js";

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
  ".wasm": "application/wasm", ".txt": "text/plain; charset=utf-8",
};

// Same-origin only: no fonts, scripts or requests to third parties, no framing. The one
// exception is fetching a library the owner picked on libraries.excalidraw.com.
const CSP = [
  "default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:", "font-src 'self' data:", "connect-src 'self' https://libraries.excalidraw.com", "worker-src 'self' blob:",
  "frame-src 'none'", "frame-ancestors 'none'", "base-uri 'none'", "form-action 'self'", "object-src 'none'",
].join("; ");

const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin",
  "x-frame-options": "DENY",
  "content-security-policy": CSP,
};

export function createApp({ config, secrets, accessCheck, projects: projectsOverride }) {
  const store = new Store(config.dirs);
  const history = new History(config.dirs.history, config.limits.historyKeep);
  const hub = new Hub();
  const usage = new Usage(config.dataDir);
  const library = new Library(config.dirs.library);
  const projects = projectsOverride || new Projects({ repoDir: config.dirs.repo, repoUrl: config.repoUrl, branch: config.repoBranch, deployKey: secrets.MISC_CLAUDE_DEPLOY_KEY, author: config.gitAuthor });
  const notes = new Notes(projects);
  const agents = new Map();
  const agentFor = (id) => {
    let a = agents.get(id);
    if (!a) {
      a = new CanvasAgent({ config, token: secrets.CLAUDE_CODE_OAUTH_TOKEN, store, hub, history, projects, notes, usage, library, canvasId: id });
      agents.set(id, a);
    }
    return a;
  };

  const json = (res, code, body) => {
    res.writeHead(code, { ...SECURITY_HEADERS, "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(body));
  };

  async function readBody(req, limit = 1 << 20) {
    let size = 0;
    const chunks = [];
    for await (const c of req) {
      size += c.length;
      if (size > limit) throw new Error("body too large");
      chunks.push(c);
    }
    return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
  }

  function rulesOf(meta) {
    try { return meta.project && projects.has(meta.project) ? notes.rules(meta.project, meta) : { project: [], canvas: [] }; } catch { return { project: [], canvas: [] }; }
  }

  async function api(req, res, url) {
    const parts = url.pathname.split("/").filter(Boolean).slice(1); // after "api"
    const m = req.method;
    if (parts[0] === "projects" && m === "GET") return json(res, 200, { projects: projects.list(), ready: projects.ready, error: projects.error });
    if (parts[0] === "config" && m === "GET") return json(res, 200, { models: config.models, defaultModel: config.defaultModel, version: config.version });
    if (parts[0] === "library" && parts.length === 1) {
      if (m === "GET") return json(res, 200, { libraryItems: library.items });
      if (m === "PUT") {
        const b = await readBody(req, 16 << 20);
        try { return json(res, 200, { count: library.save(b.libraryItems).length }); } catch (err) { return json(res, 400, { error: err.message }); }
      }
    }
    if (parts[0] !== "canvases") return json(res, 404, { error: "not found" });
    if (parts.length === 1 && m === "GET") return json(res, 200, { canvases: store.list() });
    if (parts.length === 1 && m === "POST") {
      const b = await readBody(req);
      const project = b.project && projects.has(b.project) ? b.project : null;
      return json(res, 201, store.create(b.name, project, b.from || null));
    }
    const id = parts[1];
    if (!store.validId(id)) return json(res, 400, { error: "bad id" });
    if (parts[2] === "history" && m === "GET") return json(res, 200, { snapshots: history.list(id) });
    if (parts.length === 2 && m === "PATCH") {
      const b = await readBody(req);
      const fields = {};
      if (typeof b.name === "string" && b.name.trim()) fields.name = b.name.trim().slice(0, 120);
      if ("project" in b) {
        if (b.project !== null && !projects.has(b.project)) return json(res, 400, { error: "unknown project" });
        const meta = store.open(id).meta;
        if (meta.project !== b.project) {
          fields.project = b.project;
          await agentFor(id).newChat(); // a project change always starts a fresh session
        }
      }
      const meta = store.updateMeta(id, fields);
      hub.broadcast(id, { t: "meta", meta, rules: rulesOf(meta) });
      return json(res, 200, meta);
    }
    if (parts.length === 2 && m === "DELETE") {
      agents.get(id)?.shutdown();
      agents.delete(id);
      store.trash(id);
      hub.broadcast(id, { t: "deleted" });
      return json(res, 200, { ok: true });
    }
    return json(res, 404, { error: "not found" });
  }

  async function serveStatic(req, res, url) {
    let rel = decodeURIComponent(url.pathname);
    const fallback = rel.match(/^\/_esm\/.+?\/dist\/prod\/(fonts\/.+)$/); // see vite.config.js
    if (fallback) rel = `/${fallback[1]}`;
    if (rel === "/" || !path.extname(rel)) rel = "/index.html";
    const file = path.join(config.publicDir, path.normalize(rel));
    if (!file.startsWith(config.publicDir + path.sep)) return json(res, 404, { error: "not found" });
    try {
      const st = await stat(file);
      if (!st.isFile()) throw new Error("not a file");
      const body = await readFile(file);
      const immutable = rel.startsWith("/assets/") || rel.startsWith("/fonts/");
      res.writeHead(200, { ...SECURITY_HEADERS, "content-type": MIME[path.extname(file)] || "application/octet-stream", "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache" });
      res.end(body);
    } catch {
      json(res, 404, { error: "not found" });
    }
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/healthz") {
      res.writeHead(200, { "content-type": "text/plain" });
      return res.end(`ok ${config.version}\n`);
    }
    const access = await accessCheck(req);
    if (!access.ok) return json(res, 403, { error: access.reason });
    try {
      if (url.pathname.startsWith("/api/")) return await api(req, res, url);
      if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, { error: "method not allowed" });
      return await serveStatic(req, res, url);
    } catch (err) {
      console.error(`request ${req.method} ${url.pathname}: ${err.message}`);
      return json(res, 500, { error: err.message });
    }
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 32 << 20 });
  server.on("upgrade", async (req, socket, head) => {
    const url = new URL(req.url, "http://localhost");
    const id = url.searchParams.get("canvas");
    const access = await accessCheck(req);
    if (url.pathname !== "/ws" || !access.ok || !store.validId(id)) {
      socket.write(`HTTP/1.1 ${access.ok ? 400 : 403} ${access.ok ? "Bad Request" : "Forbidden"}\r\n\r\n`);
      return socket.destroy();
    }
    try { store.open(id); } catch { socket.write("HTTP/1.1 404 Not Found\r\n\r\n"); return socket.destroy(); }
    wss.handleUpgrade(req, socket, head, (ws) => onConnection(ws, id));
  });

  function onConnection(ws, id) {
    hub.add(id, ws);
    ws.on("pong", () => { ws.alive = true; });
    const c = store.open(id);
    const agent = agentFor(id);
    hub.send(ws, {
      t: "init", meta: c.meta, elements: ordered(c.elements), files: c.files, appState: c.appState,
      chat: store.readChat(id), rules: rulesOf(c.meta), state: agent.state(), snapshots: history.list(id),
    });
    ws.on("message", async (data) => {
      ws.alive = true;
      let msg;
      try { msg = JSON.parse(data.toString("utf8")); } catch { return; }
      try {
        await onMessage(ws, id, agent, msg);
      } catch (err) {
        hub.send(ws, { t: "error", message: err.message });
      }
    });
    ws.on("close", () => hub.remove(ws));
  }

  async function onMessage(ws, id, agent, msg) {
    switch (msg.t) {
      case "elements": {
        if (!Array.isArray(msg.elements)) return;
        ws.lastActive = Date.now();
        const accepted = store.applyElements(id, msg.elements);
        if (accepted.length) {
          hub.broadcast(id, { t: "elements", elements: accepted }, ws);
          const deleted = accepted.filter((e) => e.isDeleted).map((e) => e.id);
          if (deleted.length) agent.onDeleted(deleted);
        }
        return;
      }
      case "files": {
        if (store.addFiles(id, msg.files)) hub.broadcast(id, { t: "files", files: msg.files }, ws);
        return;
      }
      case "appState": return store.setAppState(id, msg.appState);
      case "opResult": return hub.answer(msg);
      case "send": return agent.send({ text: msg.text, selection: msg.selection, viewport: msg.viewport, model: msg.model, web: msg.web, ws });
      case "stop": return agent.stop();
      case "newChat": return agent.newChat();
      case "undoRun": {
        const r = agent.undoRun(msg.name);
        return hub.send(ws, { t: "notice", message: r.message });
      }
      case "history": return hub.send(ws, { t: "snapshots", snapshots: history.list(id) });
      case "pong": return;
      default: return;
    }
  }

  return {
    server, store, hub, projects, agents, agentFor, library,
    async start() {
      projects.init().then(() => {}); // clone in the background; the UI shows the state
      await new Promise((r) => server.listen(config.port, r));
      return server.address().port;
    },
    async stop() {
      for (const a of agents.values()) a.shutdown();
      store.flushAll();
      hub.close();
      wss.close();
      const closed = new Promise((r) => server.close(r));
      server.closeAllConnections();
      await closed;
    },
  };
}
