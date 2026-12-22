// The HTTP/WebSocket server with a local Access key set and a local notes repo.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { generateKeyPair, exportJWK, SignJWT, createLocalJWKSet } from "jose";
import WebSocket from "ws";
import { loadConfig } from "../server/config.js";
import { makeAccessCheck } from "../server/access.js";
import { createApp } from "../server/app.js";

const TEAM = "team.example.com", AUD = "aud-1";
let app, base, port, token, badToken, remote, work;

before(async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), "srv-"));
  // A bare "misc_claude" with one project folder.
  remote = path.join(tmp, "remote.git");
  work = path.join(tmp, "seed");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", remote]);
  mkdirSync(path.join(work, "alpha"), { recursive: true });
  writeFileSync(path.join(work, "alpha", "README.md"), "# Alpha\n\nFacts about alpha.\n");
  writeFileSync(path.join(work, "alpha", "more.md"), "more\n");
  const g = (...a) => execFileSync("git", a, { cwd: work, env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
  g("init", "-q", "-b", "main"); g("add", "."); g("commit", "-qm", "seed"); g("push", "-q", remote, "main");

  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256" };
  const sign = (aud) => new SignJWT({ email: "owner@example.com" }).setProtectedHeader({ alg: "RS256", kid: "k1" }).setIssuer(`https://${TEAM}`).setAudience(aud).setIssuedAt().setExpirationTime("5m").sign(privateKey);
  token = await sign(AUD);
  badToken = await sign("other-app");

  const config = loadConfig({ PORT: "0", DATA_DIR: path.join(tmp, "data"), MISC_CLAUDE_REPO: remote, VERSION: "test" });
  const accessCheck = makeAccessCheck({ teamDomain: TEAM, aud: AUD, jwks: createLocalJWKSet({ keys: [jwk] }) });
  app = createApp({ config, secrets: { CLAUDE_CODE_OAUTH_TOKEN: "x", MISC_CLAUDE_DEPLOY_KEY: "" }, accessCheck });
  port = await app.start();
  await app.projects.lock;
  base = `http://127.0.0.1:${port}`;
});
after(() => app?.stop());

const get = (p, t = token, init = {}) => fetch(base + p, { ...init, headers: { ...(t ? { "cf-access-jwt-assertion": t } : {}), ...(init.headers || {}) } });
const send = (method, p, body) => get(p, token, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());

function connect(id, t = token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?canvas=${id}`, { headers: t ? { "cf-access-jwt-assertion": t } : {} });
    const queue = [], waiters = [];
    ws.on("message", (d) => { const m = JSON.parse(d); const w = waiters.findIndex((x) => x.pred(m)); if (w >= 0) waiters.splice(w, 1)[0].res(m); else queue.push(m); });
    ws.next = (pred = () => true, ms = 3000) => {
      const i = queue.findIndex(pred);
      if (i >= 0) return Promise.resolve(queue.splice(i, 1)[0]);
      return new Promise((res, rej) => { waiters.push({ pred, res }); setTimeout(() => rej(new Error("timeout")), ms); });
    };
    ws.on("open", () => resolve(ws));
    ws.on("unexpected-response", (_req, res) => reject(Object.assign(new Error("refused"), { status: res.statusCode })));
    ws.on("error", reject);
  });
}

test("healthz answers without a token", async () => {
  const r = await get("/healthz", null);
  assert.equal(r.status, 200);
  assert.equal(await r.text(), "ok test\n");
});

test("Access: no token or a token for another app gives 403 on HTTP and WebSocket", async () => {
  assert.equal((await get("/api/canvases", null)).status, 403);
  assert.equal((await get("/api/canvases", badToken)).status, 403);
  assert.equal((await get("/", null)).status, 403);
  assert.equal((await get("/api/canvases", null, { headers: { cookie: `CF_Authorization=${token}` } })).status, 200);
  const c = await send("POST", "/api/canvases", { name: "x" });
  await assert.rejects(connect(c.id, null), (e) => e.status === 403);
  await assert.rejects(connect(c.id, badToken), (e) => e.status === 403);
});

test("security headers are set", async () => {
  const r = await get("/api/canvases");
  assert.match(r.headers.get("content-security-policy"), /default-src 'self'/);
  assert.equal(r.headers.get("x-frame-options"), "DENY");
  // The only outside address the page may fetch from: the official library site.
  assert.match(r.headers.get("content-security-policy"), /connect-src 'self' https:\/\/libraries\.excalidraw\.com;/);
});

test("library: saved whole, read back, bad input refused", async () => {
  const empty = await (await get("/api/library")).json();
  assert.deepEqual(empty.libraryItems, []);
  const items = [{ id: "i1", status: "unpublished", created: 1, name: "Box", elements: [{ id: "r", type: "rectangle", x: 0, y: 0, width: 10, height: 10 }] }];
  const put = await get("/api/library", token, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ libraryItems: items }) });
  assert.equal(put.status, 200);
  assert.equal((await (await get("/api/library")).json()).libraryItems[0].name, "Box");
  const bad = await get("/api/library", token, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ libraryItems: "x" }) });
  assert.equal(bad.status, 400);
  assert.equal((await get("/api/library", null)).status, 403);
});

test("canvases: create, list, rename, two tabs stay in sync, files saved", async () => {
  const c = await send("POST", "/api/canvases", { name: "Sync test" });
  assert.match(c.id, /^[a-z0-9-]{8,64}$/);
  const a = await connect(c.id), b = await connect(c.id);
  assert.equal((await a.next((m) => m.t === "init")).elements.length, 0);
  await b.next((m) => m.t === "init");
  a.send(JSON.stringify({ t: "elements", elements: [{ id: "r1", type: "rectangle", version: 1, versionNonce: 5, index: "a0", x: 0, y: 0, width: 10, height: 10 }] }));
  assert.equal((await b.next((m) => m.t === "elements")).elements[0].id, "r1");
  // An older version is ignored.
  a.send(JSON.stringify({ t: "elements", elements: [{ id: "r1", version: 0, versionNonce: 1 }] }));
  await send("PATCH", `/api/canvases/${c.id}`, { name: "Renamed" });
  assert.equal((await b.next((m) => m.t === "meta")).meta.name, "Renamed");
  app.store.save(app.store.open(c.id));
  const saved = JSON.parse(readFileSync(path.join(app.store.dirs.canvases, `${c.id}.excalidraw`), "utf8"));
  assert.equal(saved.elements[0].version, 1);
  const { canvases } = await (await get("/api/canvases")).json();
  assert.ok(canvases.some((x) => x.id === c.id && x.name === "Renamed"));
  a.close(); b.close();
});

test("projects: the clone is listed; unknown projects are refused", async () => {
  const { projects, ready } = await (await get("/api/projects")).json();
  assert.equal(ready, true);
  assert.deepEqual(projects, ["alpha"]);
  const c = await send("POST", "/api/canvases", { name: "p" });
  const r = await get(`/api/canvases/${c.id}`, token, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ project: "../etc" }) });
  assert.equal(r.status, 400);
});

test("prompt: same bytes for the same project and canvas; rules appear after saving a note", async () => {
  const c = await send("POST", "/api/canvases", { name: "Prompt", project: "alpha" });
  const agent = app.agentFor(c.id);
  const p1 = agent.systemPrompt(), p2 = agent.systemPrompt();
  assert.match(p1, /# Plugins[\s\S]*Collapse long text/);
  assert.equal(p1, p2);
  assert.match(p1, /Facts about alpha/);
  assert.match(p1, /more\.md/);
  const res = await agent.saveNote({ scope: "canvas", action: "add", text: "Use blue for risks" });
  assert.equal(res.ok, true, res.message);
  assert.equal(res.pushed, true, res.message);
  assert.match(agent.systemPrompt(), /Use blue for risks/);
  // The commit reached the remote and touched only the notes file.
  const files = execFileSync("git", ["--git-dir", remote, "show", "--name-only", "--format=", "main"]).toString().trim();
  assert.equal(files, "alpha/excalidraw-agent-notes.md");
  // Another canvas in the same project doesn't get the canvas rule.
  const other = await send("POST", "/api/canvases", { name: "Other", project: "alpha" });
  const agent2 = app.agentFor(other.id);
  assert.doesNotMatch(agent2.systemPrompt(), /Use blue for risks/);
});

