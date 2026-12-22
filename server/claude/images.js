// Loading a picture for Claude to place: from the project folder, or from an https URL
// when web is on. Only PNG, JPEG, GIF and WebP (checked by content, not by name), at most
// 8 MB. No SVG: it can carry scripts. Returns an Excalidraw file record, or, for a web
// page, the pictures found on it (page-images.js) so Claude can pick one.
import { readFileSync, statSync } from "node:fs";
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { createHash } from "node:crypto";
import path from "node:path";
import { insideFolder } from "./guard.js";
import { findImages } from "./page-images.js";

export const MAX_IMAGE_BYTES = 8 << 20;

const SIGNATURES = [
  ["image/png", (b) => b.length > 8 && b.readUInt32BE(0) === 0x89504e47],
  ["image/jpeg", (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ["image/gif", (b) => b.length > 6 && b.toString("latin1", 0, 4) === "GIF8"],
  ["image/webp", (b) => b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP"],
];

/** The MIME type from the first bytes, or null if it isn't a supported picture. */
export function sniffImage(buf) {
  return SIGNATURES.find(([, test]) => test(buf))?.[0] ?? null;
}

// Addresses a fetch must never reach: this host, the LAN, link-local, metadata services.
const PRIVATE = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.168.0.0", 16], ["224.0.0.0", 3]]) PRIVATE.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]]) PRIVATE.addSubnet(net, bits, "ipv6");

/** The IPv4 address inside an IPv4-mapped IPv6 address (::ffff:1.2.3.4 or ::ffff:102:304). */
function mappedV4(addr) {
  const dotted = addr.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (dotted) return dotted[1];
  const hex = addr.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (!hex) return null;
  const [hi, lo] = [parseInt(hex[1], 16), parseInt(hex[2], 16)];
  return [hi >> 8, hi & 255, lo >> 8, lo & 255].join(".");
}

export async function assertPublicHost(hostname) {
  const host = hostname.replace(/^\[|\]$/g, "");
  const addrs = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host, { all: true });
  for (const a of addrs) {
    const v4 = mappedV4(a.address);
    const [addr, type] = v4 ? [v4, "ipv4"] : [a.address, a.family === 6 ? "ipv6" : "ipv4"];
    if (PRIVATE.check(addr, type)) throw new Error(`${hostname} is a private address; only public https sites are allowed.`);
  }
}

/** GET an https URL on a public address, following and re-checking redirects; at most 8 MB. */
export async function fetchPublic(url, accept = "image/png,image/jpeg,image/gif,image/webp,text/html;q=0.8") {
  let target = new URL(url);
  for (let hop = 0; hop < 4; hop++) {
    if (target.protocol !== "https:") throw new Error("Only https:// image URLs are allowed.");
    await assertPublicHost(target.hostname);
    const res = await fetch(target, { redirect: "manual", signal: AbortSignal.timeout(15_000), headers: { accept, "user-agent": "excalidraw-claude/1.1 (self-hosted whiteboard)" } });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) { target = new URL(res.headers.get("location"), target); continue; }
    if (!res.ok) throw new Error(`${target.host} answered HTTP ${res.status}.`);
    if (Number(res.headers.get("content-length")) > MAX_IMAGE_BYTES) throw new Error("It is larger than 8 MB.");
    const chunks = [];
    let size = 0;
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > MAX_IMAGE_BYTES) throw new Error("It is larger than 8 MB.");
      chunks.push(chunk);
    }
    return { buf: Buffer.concat(chunks), type: res.headers.get("content-type") || "", url: target.href };
  }
  throw new Error("Too many redirects.");
}

function readProjectImage(root, rel) {
  if (!root) throw new Error("No project is open, so there is no folder to read pictures from.");
  if (!insideFolder(root, rel)) throw new Error(`${rel} is outside the project folder.`);
  const abs = path.isAbsolute(rel) ? rel : path.join(root, rel);
  let st;
  try { st = statSync(abs); } catch { throw new Error(`${rel} doesn't exist in the project folder.`); }
  if (!st.isFile()) throw new Error(`${rel} isn't a file.`);
  if (st.size > MAX_IMAGE_BYTES) throw new Error(`${rel} is larger than 8 MB.`);
  return readFileSync(abs);
}

/**
 * Load a picture. source: a path in the project folder, or an https URL (web on only).
 * A URL that gives a web page returns { page, candidates } instead of a file.
 */
export async function loadImage({ source, root, webEnabled }) {
  const isUrl = /^[a-z][a-z0-9+.-]*:/i.test(source);
  if (isUrl && !webEnabled) throw new Error("Web is off for this chat, so pictures from the internet can't be loaded. The owner can turn on Web in the sidebar.");
  let buf;
  if (isUrl) {
    const res = await fetchPublic(source);
    if (!sniffImage(res.buf) && /html/i.test(res.type)) return { page: res.url, candidates: findImages(res.buf.toString("utf8"), res.url) };
    buf = res.buf;
  } else buf = readProjectImage(root, source);
  const mimeType = sniffImage(buf);
  if (!mimeType) throw new Error("That isn't a PNG, JPEG, GIF or WebP picture (SVG and other formats aren't supported).");
  const id = createHash("sha256").update(buf).digest("hex").slice(0, 40);
  const now = Date.now();
  return { id, mimeType, dataURL: `data:${mimeType};base64,${buf.toString("base64")}`, created: now, lastRetrieved: now };
}
