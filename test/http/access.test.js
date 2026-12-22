// The HTTP edge: /healthz, the Access check on HTTP and WebSocket, security headers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { useServer } from "../support/server.js";

const t = useServer();

test("healthz answers without a token", async () => {
  const { get } = t;
  const r = await get("/healthz", null);
  assert.equal(r.status, 200);
  assert.equal(await r.text(), "ok test\n");
});

test("Access: no token or a token for another app gives 403 on HTTP and WebSocket", async () => {
  const { get, send, connect, token, badToken } = t;
  assert.equal((await get("/api/canvases", null)).status, 403);
  assert.equal((await get("/api/canvases", badToken)).status, 403);
  assert.equal((await get("/", null)).status, 403);
  assert.equal((await get("/api/canvases", null, { headers: { cookie: `CF_Authorization=${token}` } })).status, 200);
  const c = await send("POST", "/api/canvases", { name: "x" });
  await assert.rejects(connect(c.id, null), (e) => e.status === 403);
  await assert.rejects(connect(c.id, badToken), (e) => e.status === 403);
});

test("security headers are set", async () => {
  const { get } = t;
  const r = await get("/api/canvases");
  assert.match(r.headers.get("content-security-policy"), /default-src 'self'/);
  assert.equal(r.headers.get("x-frame-options"), "DENY");
  // The only outside address the page may fetch from: the official library site.
  assert.match(r.headers.get("content-security-policy"), /connect-src 'self' https:\/\/libraries\.excalidraw\.com;/);
});
