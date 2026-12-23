import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { useServer } from "../support/server.js";

const TOKEN = "test-mcp-token-0123456789";
const t = useServer({ secrets: { MCP_TOKEN: TOKEN } });

async function client(token = TOKEN) {
  const c = new Client({ name: "test", version: "1" });
  await c.connect(new StreamableHTTPClientTransport(new URL(`${t.base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
  return c;
}
const textOf = (r) => r.content.map((x) => x.text).join("\n");

test("mcp: needs the token, not Access; only POST", async () => {
  const init = { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }) };
  assert.equal((await fetch(`${t.base}/mcp`, init)).status, 401, "no token");
  assert.equal((await fetch(`${t.base}/mcp`, { ...init, headers: { ...init.headers, authorization: "Bearer wrong" } })).status, 401, "wrong token");
  const r = await fetch(`${t.base}/mcp`, { method: "GET", headers: { authorization: `Bearer ${TOKEN}` } });
  assert.equal(r.status, 405);
  // An Access token alone doesn't open /mcp.
  assert.equal((await t.get("/mcp", t.token, init)).status, 401);
});

test("mcp: lists the canvas tools, each with a canvas argument; creates and lists canvases", async () => {
  const c = await client();
  const { tools } = await c.listTools();
  const names = tools.map((x) => x.name);
  for (const n of ["list_canvases", "create_canvas", "get_scene", "add_elements", "add_image", "find_images", "edit_image", "get_image", "export_canvas", "import_scene", "library_list", "library_add"]) assert.ok(names.includes(n), n);
  for (const n of ["research", "update_agent_notes"]) assert.ok(!names.includes(n), `${n} is left out`);
  for (const x of tools.filter((x) => !["list_canvases", "create_canvas"].includes(x.name))) assert.ok(x.inputSchema.properties.canvas, `${x.name} takes canvas`);

  const made = textOf(await c.callTool({ name: "create_canvas", arguments: { name: "Chat notes" } }));
  const id = /id ([0-9a-f-]{36})/.exec(made)[1];
  assert.match(made, new RegExp(`/#${id}`));
  assert.match(textOf(await c.callTool({ name: "list_canvases", arguments: {} })), /Chat notes .*no tab open/);

  // Reads work without a tab, by name; writes say to open the canvas.
  const scene = await c.callTool({ name: "get_scene", arguments: { canvas: "chat notes" } });
  assert.ok(!scene.isError, textOf(scene));
  const add = await c.callTool({ name: "add_elements", arguments: { canvas: id, elements: [{ type: "rectangle", id: "r1", x: 0, y: 0, width: 10, height: 10 }] } });
  assert.equal(add.isError, true);
  assert.match(textOf(add), new RegExp(`No browser tab is open on canvas "Chat notes"\\. Ask the owner to open /#${id}`));
  assert.match(textOf(await c.callTool({ name: "get_scene", arguments: { canvas: "nope" } })), /No canvas "nope"/);
  await c.close();
});
