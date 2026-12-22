// Starts the real server for a test file: a local Access key set, a local bare
// "misc_claude" with one project (alpha), and helpers to call it over HTTP and WebSocket.
import { before, after } from "node:test";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { generateKeyPair, exportJWK, SignJWT, createLocalJWKSet } from "jose";
import WebSocket from "ws";
import { loadConfig } from "../../server/config.js";
import { makeAccessCheck } from "../../server/http/access.js";
import { createApp } from "../../server/http/app.js";

/** Call at the top of a test file; read what you need from the result inside each test. */
export function useServer({ secrets: extraSecrets = {} } = {}) {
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
    app = createApp({ config, secrets: { CLAUDE_CODE_OAUTH_TOKEN: "x", MISC_CLAUDE_DEPLOY_KEY: "", ...extraSecrets }, accessCheck });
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
  // Getters, so tests always see the values set by the before() hook above.
  return {
    get app() { return app; }, get base() { return base; }, get port() { return port; },
    get token() { return token; }, get badToken() { return badToken; },
    get remote() { return remote; }, get work() { return work; },
    get, send, connect,
  };
}
