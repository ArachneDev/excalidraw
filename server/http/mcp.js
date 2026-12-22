// POST /mcp: the claude.ai connector (Streamable HTTP, stateless). Cloudflare Access
// can't log in Anthropic's servers, so this path skips the Access check and needs the
// MCP_TOKEN secret as "Authorization: Bearer <token>" instead. Off (404) without the secret.
import { createHash, timingSafeEqual } from "node:crypto";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { json, readBody } from "./respond.js";

const digest = (s) => createHash("sha256").update(s).digest();

export function makeMcpRoute({ token, build }) {
  const want = token ? digest(token) : null;
  let lastWarn = 0;

  return async function mcp(req, res) {
    if (!want) return json(res, 404, { error: "not found" });
    const m = /^Bearer\s+(\S+)\s*$/i.exec(req.headers.authorization || "");
    if (!m || !timingSafeEqual(digest(m[1]), want)) {
      if (Date.now() - lastWarn > 60_000) { lastWarn = Date.now(); console.warn("mcp: request refused (missing or wrong token)"); }
      res.writeHead(401, { "content-type": "application/json", "www-authenticate": 'Bearer realm="excalidraw"' });
      return res.end(JSON.stringify({ error: "unauthorized" }));
    }
    if (req.method !== "POST") {
      res.writeHead(405, { allow: "POST", "content-type": "application/json" });
      return res.end(JSON.stringify({ error: "method not allowed" }));
    }
    let body;
    try {
      body = await readBody(req, 8 << 20);
    } catch (err) {
      return json(res, 400, { error: `bad request: ${err.message}` });
    }
    const server = build();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => { transport.close(); server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  };
}
