// The built client from dist/, with long caching for hashed assets and fonts.
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { SECURITY_HEADERS, json } from "./respond.js";

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
  ".wasm": "application/wasm", ".txt": "text/plain; charset=utf-8",
};

export function makeStatic(config) {
  async function serveStatic(req, res, url) {
    let rel = decodeURIComponent(url.pathname);
    // EXCALIDRAW-INTERNAL: the path Excalidraw's font fallback requests (see vite.config.js).
    const fallback = rel.match(/^\/_esm\/.+?\/dist\/prod\/(fonts\/.+)$/); // see vite.config.js
    if (fallback) rel = `/${fallback[1]}`;
    if (rel === "/" || !path.extname(rel)) rel = "/index.html";
    const file = path.join(config.publicDir, path.normalize(rel));
    if (!file.startsWith(config.publicDir + path.sep)) return json(res, 404, { error: "not found" });
    try {
      const st = await stat(file);
      if (!st.isFile()) throw new Error("not a file");
      const body = await readFile(file);
      const immutable = rel.startsWith("/assets/") || rel.startsWith("/fonts/");
      res.writeHead(200, { ...SECURITY_HEADERS, "content-type": MIME[path.extname(file)] || "application/octet-stream", "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache" });
      res.end(body);
    } catch {
      json(res, 404, { error: "not found" });
    }
  }
  return serveStatic;
}
