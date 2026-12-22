// The shared library API.
import { test } from "node:test";
import assert from "node:assert/strict";
import { useServer } from "../support/server.js";

const t = useServer();

test("library: saved whole, read back, bad input refused", async () => {
  const { get, token } = t;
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
