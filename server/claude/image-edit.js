// Simple picture edits for edit_image, done by ImageMagick (`magick`) in a child process:
// no shell, fixed arguments built from checked steps, stdin in and PNG out. The policy in
// imagemagick/policy.xml (installed by the Containerfile) limits formats, memory and time.
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { sniffImage, MAX_IMAGE_BYTES } from "./images.js";

const FORMAT = { "image/png": "png", "image/jpeg": "jpeg", "image/gif": "gif", "image/webp": "webp" };
const TMP = "/tmp/magick"; // the platform's writable tmpfs
const HEX = /^#[0-9a-f]{6}$/i;

function magick(args, input) {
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
      const msg = Buffer.concat(err).toString().split("\n")[0].replace(/^magick: /, "").replace(/ @ .*$/, "");
      reject(new Error(signal ? "the edit took too long or got too large" : msg || `ImageMagick failed (${code})`));
    });
    p.stdin.on("error", () => {});
    p.stdin.end(input);
  });
}

/** Width, height and the top-left pixel's colour ("#rrggbb"). */
async function inspect(buf, fmt) {
  const s = (await magick([`${fmt}:-[0]`, "-format", "%w %h %[hex:p{0,0}]", "info:"], buf)).toString().trim();
  const [w, h, hex] = s.split(/\s+/);
  return { w: Number(w), h: Number(h), corner: `#${(hex || "FFFFFF").slice(0, 6)}` };
}

const px = (pct, total) => Math.max(0, Math.round((pct / 100) * total));

/** ImageMagick arguments for the steps. Sizes are tracked so crop can be given in percent. */
function stepArgs(steps, size) {
  const args = [];
  let { w, h } = size;
  for (const s of steps) {
    switch (s.op) {
      case "remove_background": {
        const color = s.color && s.color !== "auto" ? s.color : size.corner;
        if (!HEX.test(color)) throw new Error(`color must be #rrggbb or "auto", not ${s.color}`);
        const fuzz = `${Math.min(60, Math.max(0, s.fuzz ?? 12))}%`;
        if (s.everywhere) args.push("-alpha", "set", "-fuzz", fuzz, "-transparent", color);
        else args.push("-alpha", "set", "-bordercolor", color, "-border", "1", "-fuzz", fuzz, "-fill", "none", "-draw", "alpha 0,0 floodfill", "-shave", "1x1");
        break;
      }
      case "trim":
        args.push("-fuzz", "2%", "-trim", "+repage");
        w = h = null; // unknown until done
        break;
      case "crop": {
        if (w == null) throw new Error("crop can't follow trim in the same edit; do it in a second edit_image call");
        const cw = px(s.width, w), ch = px(s.height, h);
        if (cw < 1 || ch < 1) throw new Error("crop leaves nothing");
        args.push("-crop", `${cw}x${ch}+${px(s.x, w)}+${px(s.y, h)}`, "+repage");
        [w, h] = [Math.min(cw, w - px(s.x, w)), Math.min(ch, h - px(s.y, h))];
        break;
      }
      case "resize":
        args.push("-resize", `${Math.round(s.width)}x`);
        if (w != null) [w, h] = [Math.round(s.width), Math.round((h * s.width) / w)];
        break;
      case "rotate":
        args.push("-background", "none", "-rotate", String(Number(s.degrees)));
        w = h = null;
        break;
      case "flip":
        args.push(s.direction === "vertical" ? "-flip" : "-flop");
        break;
      case "grayscale":
        args.push("-colorspace", "Gray");
        break;
      default:
        throw new Error(`unknown step ${s.op}`);
    }
  }
  return args;
}

/**
 * Apply steps to an Excalidraw file record. Returns { file, before: {w,h}, after: {w,h} };
 * the result is always PNG, so transparency survives.
 */
export async function editImage(file, steps) {
  const m = /^data:([^;]+);base64,(.*)$/s.exec(file?.dataURL || "");
  if (!m) throw new Error("that picture's data isn't readable");
  const buf = Buffer.from(m[2], "base64");
  const mime = sniffImage(buf);
  if (!mime) throw new Error("only PNG, JPEG, GIF and WebP pictures can be edited");
  const fmt = FORMAT[mime];
  const before = await inspect(buf, fmt);
  const out = await magick([`${fmt}:-[0]`, ...stepArgs(steps, before), "-strip", "png:-"], buf);
  if (out.length > MAX_IMAGE_BYTES) throw new Error("the edited picture is larger than 8 MB; resize it smaller");
  const after = await inspect(out, "png");
  const now = Date.now();
  const id = createHash("sha256").update(out).digest("hex").slice(0, 40);
  return { file: { id, mimeType: "image/png", dataURL: `data:image/png;base64,${out.toString("base64")}`, created: now, lastRetrieved: now }, before: { w: before.w, h: before.h }, after: { w: after.w, h: after.h } };
}
