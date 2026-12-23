// Simple picture edits for edit_image, done by ImageMagick (`magick`) in a child process:
// no shell, fixed arguments built from checked steps, stdin in and PNG out. The policy in
// imagemagick/policy.xml (installed by the Containerfile) limits formats, memory and time.
// The steps themselves are in image-steps.js.
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { sniffImage, MAX_IMAGE_BYTES } from "./images.js";
import { STEPS, MAX_SIDE } from "./image-steps.js";

export const FORMAT = { "image/png": "png", "image/jpeg": "jpeg", "image/gif": "gif", "image/webp": "webp" };
const TMP = "/tmp/magick"; // the platform's writable tmpfs

export function magick(args, input) {
  mkdirSync(TMP, { recursive: true });
  return new Promise((resolve, reject) => {
    const p = spawn("magick", args, { env: { PATH: process.env.PATH, MAGICK_TEMPORARY_PATH: TMP }, stdio: ["pipe", "pipe", "pipe"] });
    const out = [], err = [];
    let size = 0;
    const timer = setTimeout(() => p.kill("SIGKILL"), 30_000);
    p.stdout.on("data", (d) => { size += d.length; if (size > MAX_IMAGE_BYTES * 2) p.kill("SIGKILL"); else out.push(d); });
    p.stderr.on("data", (d) => err.push(d));
    p.on("error", (e) => { clearTimeout(timer); reject(e.code === "ENOENT" ? new Error("ImageMagick isn't installed here.") : e); });
    p.on("close", (code, signal) => {
      clearTimeout(timer);
      if (code === 0) return resolve(Buffer.concat(out));
      let msg = Buffer.concat(err).toString().split("\n")[0].replace(/^magick: /, "").replace(/ @ .*$/, "");
      if (/resources exhausted|exceeds limit|memory allocation/i.test(msg)) msg = "the picture got too large to edit here; resize it smaller first";
      reject(new Error(signal ? "the edit took too long or got too large" : msg || `ImageMagick failed (${code})`));
    });
    p.stdin.on("error", () => {});
    p.stdin.end(input);
  });
}

/** Width, height and the top-left pixel's colour ("#rrggbb"). */
export async function inspect(buf, fmt) {
  const s = (await magick([`${fmt}:-[0]`, "-format", "%w %h %[hex:p{0,0}]", "info:"], buf)).toString().trim();
  const [w, h, hex] = s.split(/\s+/);
  return { w: Number(w), h: Number(h), corner: `#${(hex || "FFFFFF").slice(0, 6)}` };
}

// Upright and at most MAX_SIDE a side: the picture editImage works on. libjpeg can decode a large JPEG straight at reduced size.
export const FIT = ["-auto-orient", "-resize", `${MAX_SIDE}x${MAX_SIDE}>`];
export const fitRead = (mime) => (mime === "image/jpeg" ? ["-define", `jpeg:size=${MAX_SIDE}x${MAX_SIDE}`] : []);

/** Run the args on the picture; the result is always PNG. */
const pass = (buf, fmt, args, read = []) => magick([...read, `${fmt}:-[0]`, ...args, "-strip", "png:-"], buf);

/**
 * Apply steps to an Excalidraw file record. Returns { file, before: {w,h}, after: {w,h} };
 * the result is always PNG, so transparency survives. Camera photos are turned upright
 * first. Steps run in as few passes as possible: a new one starts when a step needs the
 * size or corner colour and an earlier step changed it.
 */
export async function editImage(file, steps) {
  const m = /^data:([^;]+);base64,(.*)$/s.exec(file?.dataURL || "");
  if (!m) throw new Error("that picture's data isn't readable");
  const buf = Buffer.from(m[2], "base64");
  const mime = sniffImage(buf);
  if (!mime) throw new Error("only PNG, JPEG, GIF and WebP pictures can be edited");
  let cur = await pass(buf, FORMAT[mime], FIT, fitRead(mime));
  let size = await inspect(cur, "png");
  const before = { w: size.w, h: size.h }; // the scale on the canvas is kept relative to this
  let args = [];
  for (const s of steps) {
    const def = STEPS[s.op];
    if (!def) throw new Error(`unknown step ${s.op}`);
    const needs = def.needsSize || (s.op === "remove_background" && (!s.color || s.color === "auto"));
    if (needs && !size) {
      cur = await pass(cur, "png", args);
      args = [];
      size = await inspect(cur, "png");
    }
    args.push(...def.args(s, size));
    if (!def.keepsSize) size = null;
  }
  const out = args.length ? await pass(cur, "png", args) : cur;
  if (out.length > MAX_IMAGE_BYTES) throw new Error("the edited picture is larger than 8 MB; resize it smaller");
  const after = await inspect(out, "png");
  const now = Date.now();
  const id = createHash("sha256").update(out).digest("hex").slice(0, 40);
  return { file: { id, mimeType: "image/png", dataURL: `data:image/png;base64,${out.toString("base64")}`, created: now, lastRetrieved: now }, before, after: { w: after.w, h: after.h } };
}
