// Canvases over the API and two tabs kept in sync over WebSocket.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { useServer } from "../support/server.js";

const t = useServer();

test("canvases: create, list, rename, two tabs stay in sync, files saved", async () => {
  const { app, get, send, connect } = t;
  const c = await send("POST", "/api/canvases", { name: "Sync test" });
  assert.match(c.id, /^[a-z0-9-]{8,64}$/);
  const a = await connect(c.id), b = await connect(c.id);
  const init = await a.next((m) => m.t === "init");
  assert.equal(init.elements.length, 0);
  assert.equal(init.version, "test", "the greeting carries the server version");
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
