// The edit_image steps: each turns checked parameters into fixed ImageMagick arguments.
// size: the picture's { w, h } in pixels where a step needs it (round_corners, crop) and
// the image's top-left colour (remove_background "auto"). keepsSize: the step leaves w and h.
// Options as in https://imagemagick.org/command-line-options/ and usage.imagemagick.org.

/** Pictures are edited at most this many pixels on a side (memory: 16 bytes a pixel here). */
export const MAX_SIDE = 3000;

const HEX = /^#[0-9a-f]{6}$/i;
const color = (c, what = "color") => {
  if (c === "none" || HEX.test(c)) return c;
  throw new Error(`${what} must be #rrggbb${what === "color" ? "" : ' or "none"'}, not ${JSON.stringify(c)}`);
};
const clamp = (v, lo, hi, d) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : d));
const px = (pct, total) => Math.max(0, Math.round((pct / 100) * total));
const flattenOn = (c) => ["-background", c, "-alpha", "remove", "-alpha", "off"];

export const STEPS = {
  remove_background: {
    keepsSize: true,
    args: (s, size) => {
      const c = color(s.color && s.color !== "auto" ? s.color : size.corner);
      const fuzz = `${clamp(s.fuzz, 0, 60, 12)}%`;
      const cut = s.everywhere
        ? ["-alpha", "set", "-fuzz", fuzz, "-transparent", c]
        : ["-alpha", "set", "-bordercolor", c, "-border", "1", "-fuzz", fuzz, "-fill", "none", "-draw", "alpha 0,0 floodfill", "-shave", "1x1"];
      const feather = clamp(s.feather, 0, 3, 0);
      // Clear the colour left in fully transparent pixels (masking guide), then soften the edge.
      return [...cut, "-fuzz", "0%", "-transparent", "none", ...(feather ? ["-channel", "A", "-blur", `0x${feather}`, "+channel"] : [])];
    },
  },
  trim: { args: () => ["-fuzz", "2%", "-trim", "+repage"] },
  crop: {
    needsSize: true,
    args: (s, { w, h }) => {
      // Percent of the picture, or pixels of the picture as edit_image reports its size.
      const at = s.unit === "px" ? (v, max) => Math.round(clamp(v, 0, max, 0)) : (v, max) => px(clamp(v, 0, 100, 0), max);
      const cw = at(s.width, w), ch = at(s.height, h);
      if (cw < 1 || ch < 1) throw new Error("crop leaves nothing");
      return ["-crop", `${cw}x${ch}+${at(s.x, w)}+${at(s.y, h)}`, "+repage"];
    },
  },
  resize: { args: (s) => ["-resize", `${Math.round(clamp(s.width, 8, MAX_SIDE, 400))}x`] },
  rotate: { args: (s) => ["-background", "none", "-rotate", String(clamp(s.degrees, -360, 360, 0))] },
  flip: { keepsSize: true, args: (s) => [s.direction === "vertical" ? "-flip" : "-flop"] },
  grayscale: { keepsSize: true, args: () => ["-colorspace", "Gray"] },
  round_corners: {
    needsSize: true,
    keepsSize: true,
    args: (s, { w, h }) => {
      const r = Math.max(1, Math.round((clamp(s.radius, 1, 50, 8) / 100) * Math.min(w, h)));
      // A rounded-rectangle mask, kept where both the picture and the mask are opaque.
      return ["-alpha", "set", "(", "-size", `${w}x${h}`, "xc:none", "-fill", "white", "-draw", `roundRectangle 0,0 ${w - 1},${h - 1} ${r},${r}`, ")", "-compose", "DstIn", "-composite", "-compose", "Over"];
    },
  },
  drop_shadow: {
    args: (s) => {
      const o = Math.round(clamp(s.opacity, 0, 100, 50)), b = clamp(s.blur, 0, 20, 4), d = Math.round(clamp(s.offset, 0, 50, 6));
      return ["-alpha", "set", "(", "+clone", "-background", "black", "-shadow", `${o}x${b}+${d}+${d}`, ")", "+swap", "-background", "none", "-layers", "merge", "+repage"];
    },
  },
  pad: {
    args: (s) => ["-compose", "Copy", "-bordercolor", color(s.color ?? "none", "pad color"), "-border", String(Math.round(clamp(s.pixels, 1, 500, 20))), "-compose", "Over"],
  },
  adjust: {
    keepsSize: true,
    args: (s) => {
      const b = Math.round(clamp(s.brightness, -100, 100, 0)), c = Math.round(clamp(s.contrast, -100, 100, 0)), sat = Math.round(clamp(s.saturation, 0, 300, 100));
      return [...(b || c ? ["-brightness-contrast", `${b}x${c}`] : []), ...(sat !== 100 ? ["-modulate", `100,${sat}`] : [])];
    },
  },
  auto_level: { keepsSize: true, args: () => ["-auto-level"] },
  invert: { keepsSize: true, args: () => ["-channel", "RGB", "-negate", "+channel"] },
  tint: { keepsSize: true, args: (s) => ["-fill", color(s.color), "-colorize", `${Math.round(clamp(s.amount, 0, 100, 30))}%`] },
  sharpen: { keepsSize: true, args: (s) => ["-unsharp", `0x${clamp(s.amount, 0.3, 3, 0.7)}`] },
  blur: { keepsSize: true, args: (s) => ["-blur", `0x${clamp(s.amount, 0.3, 20, 2)}`] },
  line_art: {
    keepsSize: true,
    args: (s) => [...flattenOn("white"), "-colorspace", "Gray", "-threshold", `${clamp(s.threshold, 1, 99, 50)}%`],
  },
  opacity: { keepsSize: true, args: (s) => ["-alpha", "set", "-channel", "A", "-evaluate", "multiply", String(clamp(s.percent, 0, 100, 100) / 100), "+channel"] },
  flatten: { keepsSize: true, args: (s) => flattenOn(color(s.color ?? "#ffffff")) },
};
