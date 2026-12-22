// Builds the app: the services, the HTTP server (Access check on everything but
// /healthz and /mcp, which has its own token) and the WebSocket. Routes live in api.js, static.js and ws.js.
import { createServer } from "node:http";
import { Store } from "../canvas/store.js";
import { History } from "../canvas/history.js";
import { Hub } from "../canvas/hub.js";
import { Projects } from "../projects/projects.js";
import { Notes } from "../projects/notes.js";
import { Usage } from "../claude/usage.js";
import { Library } from "../canvas/library.js";
import { CanvasAgent } from "../claude/agent.js";
import { json } from "./respond.js";
import { makeApi } from "./api.js";
import { makeStatic } from "./static.js";
import { attachWebSocket } from "./ws.js";
import { makeMcpRoute } from "./mcp.js";
import { makeMcpServer } from "../mcp/tools.js";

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


  function rulesOf(meta) {
    try { return meta.project && projects.has(meta.project) ? notes.rules(meta.project, meta) : { project: [], canvas: [] }; } catch { return { project: [], canvas: [] }; }
  }

  const api = makeApi({ config, store, history, hub, projects, library, agents, agentFor, rulesOf });
  const serveStatic = makeStatic(config);
  const mcp = makeMcpRoute({ token: secrets.MCP_TOKEN, build: makeMcpServer({ config, store, history, hub, library, agentFor }) });

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/healthz") {
      res.writeHead(200, { "content-type": "text/plain" });
      return res.end(`ok ${config.version}\n`);
    }
    if (url.pathname === "/mcp") {
      // The claude.ai connector: its own token check instead of Cloudflare Access.
      try { return await mcp(req, res); } catch (err) {
        console.error(`mcp: ${err.message}`);
        if (!res.headersSent) return json(res, 500, { error: "internal error" });
        return res.end();
      }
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

  const wss = attachWebSocket(server, { store, history, hub, accessCheck, agentFor, rulesOf, version: () => config.version });

  return {
    server, config, store, hub, projects, agents, agentFor, library,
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
