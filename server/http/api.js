// The JSON API under /api: config, projects, the shared library and canvases.
import { json, readBody } from "./respond.js";

export function makeApi({ config, store, history, hub, projects, library, agents, agentFor, rulesOf }) {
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
  return api;
}
