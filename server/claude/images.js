// Loading a picture for Claude to place: from the project folder, or from an https URL
// when web is on. Only PNG, JPEG, GIF and WebP (checked by content, not by name), at most
// 8 MB. No SVG: it can carry scripts. Returns an Excalidraw file record, or, for a web
// page, the pictures found on it (page-images.js) so Claude can pick one.
import { readFileSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { insideFolder } from "./guard.js";
import { findImages } from "./page-images.js";
import { fetchPublic, MAX_IMAGE_BYTES } from "./public-fetch.js";

export { MAX_IMAGE_BYTES };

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
