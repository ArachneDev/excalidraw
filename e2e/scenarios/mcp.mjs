// The claude.ai connector: an MCP client draws on the open canvas through /mcp.
import { writeFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAEElEQVR4nGP4z8AARwzIHABvqgf5gNwAKAAAAABJRU5ErkJggg==";

export default async function ({ app, canvas, agent, port, path, stored, check }) {
  const c = new Client({ name: "e2e", version: "1" });
  await c.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), { requestInit: { headers: { authorization: "Bearer e2e-mcp-token" } } }));
  const historyBefore = (await fetch(`http://127.0.0.1:${port}/api/canvases/${canvas.id}/history`).then((r) => r.json())).snapshots.length;

  const r = await c.callTool({ name: "add_elements", arguments: { canvas: "E2E", elements: [{ type: "rectangle", id: "mcp1", x: 4000, y: 0, width: 200, height: 80, label: "From chat" }] } });
  check("mcp: add_elements draws in the open tab", !r.isError && stored().some((e) => e.id === "mcp1"), r.content?.[0]?.text);

  writeFileSync(path.join(agent.emptyDir, "chat.png"), Buffer.from(PNG, "base64"));
  const img = await c.callTool({ name: "add_image", arguments: { canvas: canvas.id, source: "chat.png", x: 4000, y: 150, width: 100 } });
  check("mcp: add_image places a picture", !img.isError && stored().some((e) => e.type === "image" && e.x === 4000), img.content?.[0]?.text);

  const historyAfter = (await fetch(`http://127.0.0.1:${port}/api/canvases/${canvas.id}/history`).then((r) => r.json())).snapshots.length;
  check("mcp: one snapshot per burst", historyAfter === historyBefore + 1, `${historyBefore} -> ${historyAfter}`);
  const lines = app.store.readChat(canvas.id).filter((e) => /Claude chat is drawing/.test(e.text || ""));
  check("mcp: one line in the canvas chat", lines.length === 1, String(lines.length));
  await c.close();
}
