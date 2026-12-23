// Needs ImageMagick (`magick`) with our policy; skipped where it isn't installed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { editImage, imageForReading } from "../../server/claude/image-edit.js";
import { boxPng, makePng } from "../support/png.js";

const hasMagick = spawnSync("magick", ["-version"]).status === 0;
const opts = { skip: !hasMagick };
const file = (buf, mime = "image/png") => ({ id: "x", mimeType: mime, dataURL: `data:${mime};base64,${buf.toString("base64")}` });
const box = () => file(boxPng()); // 200x100 white, red box (50,25)-(150,75)
const bytes = (r) => Buffer.from(r.file.dataURL.split(",")[1], "base64");
/** [r, g, b, a] at x, y, each 0-255. */
const rgba = (r, x, y) => {
  const s = spawnSync("magick", ["png:-", "-format", `%[fx:round(255*p{${x},${y}}.r)] %[fx:round(255*p{${x},${y}}.g)] %[fx:round(255*p{${x},${y}}.b)] %[fx:round(255*p{${x},${y}}.a)]`, "info:"], { input: bytes(r) }).stdout.toString();
  return s.trim().split(" ").map(Number);
};
const edit = (steps, f = box()) => editImage(f, steps);

test("edit: remove the background, trim, then crop and round in one call", opts, async () => {
  const r = await edit([{ op: "remove_background" }]);
  assert.deepEqual([r.before, r.after], [{ w: 200, h: 100 }, { w: 200, h: 100 }]);
  assert.deepEqual(rgba(r, 0, 0)[3], 0);
  assert.deepEqual(rgba(r, 100, 50), [255, 0, 0, 255]);
  const t = await edit([{ op: "remove_background", feather: 1 }, { op: "trim" }, { op: "crop", x: 0, y: 0, width: 50, height: 100 }, { op: "round_corners", radius: 20 }]);
  assert.ok(t.after.h >= 51 && t.after.h <= 57, `height ${t.after.h} (feather keeps a soft edge)`);
  assert.ok(t.after.w >= 50 && t.after.w <= 56, `width ${t.after.w} (half the trimmed, feathered width)`);
  assert.equal(rgba(t, 0, 0)[3], 0, "rounded corner is transparent");
  assert.equal(rgba(t, 25, 25)[3], 255, "middle stays opaque");
});

test("edit: framing steps change the size as expected", opts, async () => {
  assert.deepEqual((await edit([{ op: "crop", x: 25, y: 25, width: 50, height: 50 }, { op: "resize", width: 50 }, { op: "flip", direction: "horizontal" }])).after, { w: 50, h: 25 });
  assert.deepEqual((await edit([{ op: "rotate", degrees: 90 }])).after, { w: 100, h: 200 });
  const pad = await edit([{ op: "pad", pixels: 10 }]);
  assert.deepEqual([pad.after, rgba(pad, 0, 0)[3]], [{ w: 220, h: 120 }, 0]);
  const border = await edit([{ op: "pad", pixels: 4, color: "#0000ff" }]);
  assert.deepEqual(rgba(border, 0, 0), [0, 0, 255, 255]);
  const sh = await edit([{ op: "remove_background" }, { op: "trim" }, { op: "drop_shadow", offset: 6, blur: 3 }]);
  assert.ok(sh.after.w > 101 && sh.after.h > 51, JSON.stringify(sh.after));
});

test("edit: colour steps", opts, async () => {
  assert.deepEqual(rgba(await edit([{ op: "invert" }]), 0, 0), [0, 0, 0, 255]);
  assert.deepEqual(rgba(await edit([{ op: "invert" }]), 100, 50), [0, 255, 255, 255]);
  const gray = rgba(await edit([{ op: "adjust", saturation: 0 }]), 100, 50);
  assert.ok(gray[0] === gray[1] && gray[1] === gray[2], `gray ${gray}`);
  const dark = rgba(await edit([{ op: "adjust", brightness: -50 }]), 0, 0);
  assert.ok(dark[0] < 200, `darker ${dark}`);
  const tint = rgba(await edit([{ op: "tint", color: "#0000ff", amount: 50 }]), 0, 0);
  assert.ok(tint[2] > tint[0], `tinted ${tint}`);
  const line = await edit([{ op: "line_art" }]);
  assert.deepEqual([rgba(line, 0, 0), rgba(line, 100, 50)], [[255, 255, 255, 255], [0, 0, 0, 255]]);
  const half = await edit([{ op: "opacity", percent: 50 }]);
  assert.ok(Math.abs(rgba(half, 0, 0)[3] - 128) <= 1);
  const flat = await edit([{ op: "remove_background" }, { op: "flatten", color: "#00ff00" }]);
  assert.deepEqual(rgba(flat, 0, 0), [0, 255, 0, 255]);
  for (const op of ["auto_level", "grayscale", "sharpen", "blur"]) assert.deepEqual((await edit([{ op }])).after, { w: 200, h: 100 }, op);
});

test("edit: bad input is refused", opts, async () => {
  await assert.rejects(edit([{ op: "trim" }], file(Buffer.from("<svg/>"), "image/svg+xml")), /only PNG, JPEG, GIF and WebP/);
  await assert.rejects(edit([{ op: "remove_background", color: "red; rm -rf /" }]), /#rrggbb/);
  await assert.rejects(edit([{ op: "tint", color: "url(https://x)" }]), /#rrggbb/);
  await assert.rejects(edit([{ op: "pad", pixels: 5, color: "@/etc/passwd" }]), /#rrggbb/);
  await assert.rejects(edit([{ op: "nope" }]), /unknown step/);
  assert.equal((await edit([{ op: "resize", width: 20000 }])).after.w, 3000, "widths are clamped to 3000");
});

test("edit: a big picture is edited at most 3000 px wide, so its scale stays right", opts, async () => {
  const big = file(makePng(4000, 1000, (x) => (x < 2000 ? [255, 255, 255] : [0, 0, 0])));
  const r = await editImage(big, [{ op: "invert" }]);
  assert.deepEqual([r.before, r.after], [{ w: 3000, h: 750 }, { w: 3000, h: 750 }]);
});

test("edit: crop in pixels", opts, async () => {
  const r = await edit([{ op: "crop", unit: "px", x: 50, y: 25, width: 100, height: 50 }]);
  assert.deepEqual(r.after, { w: 100, h: 50 });
  assert.deepEqual(rgba(r, 0, 0), [255, 0, 0, 255], "exactly the red box");
});

test("read: the original when it fits, scaled down when it doesn't", opts, async () => {
  const small = await imageForReading(box(), 140_000);
  assert.deepEqual([small.original.w, small.original.h, small.sent.w, small.mimeType], [200, 100, 200, "image/png"]);
  const limit = small.base64.length - 1;
  const less = await imageForReading(box(), limit);
  assert.ok(less.base64.length <= limit && less.base64 !== small.base64, JSON.stringify([less.sent, less.mimeType]));
  assert.deepEqual([less.original.w, less.original.h], [200, 100]);
});
