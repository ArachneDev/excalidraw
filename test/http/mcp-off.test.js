import { test } from "node:test";
import assert from "node:assert/strict";
import { useServer } from "../support/server.js";

const t = useServer();

test("mcp: off without the MCP_TOKEN secret", async () => {
  const r = await fetch(`${t.base}/mcp`, { method: "POST", headers: { authorization: "Bearer anything" }, body: "{}" });
  assert.equal(r.status, 404);
});
