// Reading a stored picture for Claude at its own resolution, scaled down to fit a tool
// result. Changing pictures is image-edit.js.
import { sniffImage } from "./images.js";
import { magick, inspect, FIT, fitRead, FORMAT } from "./image-edit.js";

/** The size of that working picture, which px crop coordinates refer to. */
async function editSize(buf, mime) {
  const s = (await magick([...fitRead(mime), `${FORMAT[mime]}:-[0]`, ...FIT, "-format", "%w %h", "info:"], buf)).toString();
  const [w, h] = s.trim().split(/\s+/).map(Number);
  return { w, h };
}

/**
 * A stored picture for Claude to look at: the original when its base64 fits in maxChars,
 * otherwise a smaller PNG (or JPEG, for a photo that stays too large). Returns
 * { mimeType, base64, original: {w,h,bytes,mimeType}, sent: {w,h}, edit: {w,h} };
 * edit is the size editImage works at.
 */
export async function imageForReading(file, maxChars) {
  const m = /^data:([^;]+);base64,(.*)$/s.exec(file?.dataURL || "");
  if (!m) throw new Error("that picture's data isn't readable");
  const buf = Buffer.from(m[2], "base64");
  const mime = sniffImage(buf);
  if (!mime) throw new Error("only PNG, JPEG, GIF and WebP pictures can be read");
  const size = await inspect(buf, FORMAT[mime]);
  const original = { w: size.w, h: size.h, bytes: buf.length, mimeType: mime };
  const edit = await editSize(buf, mime);
  if (m[2].length <= maxChars) return { mimeType: mime, base64: m[2], original, sent: { w: size.w, h: size.h }, edit };
  for (let side = Math.min(2000, Math.max(size.w, size.h)); side >= 64; side = Math.floor(side * 0.7)) {
    for (const [fmt, mimeType, extra] of [["png", "image/png", []], ["jpeg", "image/jpeg", ["-background", "white", "-flatten", "-quality", "85"]]]) {
      const out = await magick([`${FORMAT[mime]}:-[0]`, "-auto-orient", "-resize", `${side}x${side}>`, ...extra, "-strip", `${fmt}:-`], buf);
      const b64 = out.toString("base64");
      if (b64.length <= maxChars) {
        const got = await inspect(out, fmt);
        return { mimeType, base64: b64, original, sent: { w: got.w, h: got.h }, edit };
      }
    }
  }
  throw new Error("the picture is too large to send even scaled down");
}
