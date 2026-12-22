// Needs ImageMagick (`magick`) with our policy; skipped where it isn't installed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { editImage } from "../../server/claude/image-edit.js";
import { boxPng } from "../support/png.js";

const hasMagick = spawnSync("magick", ["-version"]).status === 0;
const file = (buf, mime = "image/png") => ({ id: "x", mimeType: mime, dataURL: `data:${mime};base64,${buf.toString("base64")}` });
const pixel = (dataURL, x, y) => spawnSync("magick", ["png:-", "-format", `%[pixel:p{${x},${y}}]`, "info:"], { input: Buffer.from(dataURL.split(",")[1], "base64") }).stdout.toString();

test("edit: remove the background and trim to the subject", { skip: !hasMagick }, async () => {
  const r = await editImage(file(boxPng()), [{ op: "remove_background" }]);
  assert.deepEqual([r.before, r.after], [{ w: 200, h: 100 }, { w: 200, h: 100 }]);
  assert.equal(r.file.mimeType, "image/png");
  assert.match(pixel(r.file.dataURL, 0, 0), /srgba\(0,0,0,0\)|none/);
  assert.match(pixel(r.file.dataURL, 100, 50), /srgba?\(255,0,0(,1)?\)|red/);
  const t = await editImage(r.file, [{ op: "trim" }]);
  assert.deepEqual(t.after, { w: 101, h: 51 });
});

test("edit: crop in percent, resize, rotate, flip, grayscale", { skip: !hasMagick }, async () => {
  const r = await editImage(file(boxPng()), [{ op: "crop", x: 25, y: 25, width: 50, height: 50 }, { op: "resize", width: 50 }, { op: "flip", direction: "horizontal" }, { op: "grayscale" }]);
  assert.deepEqual(r.after, { w: 50, h: 25 });
  const rot = await editImage(file(boxPng()), [{ op: "rotate", degrees: 90 }]);
  assert.deepEqual(rot.after, { w: 100, h: 200 });
});

test("edit: bad input is refused", { skip: !hasMagick }, async () => {
  await assert.rejects(editImage(file(Buffer.from("<svg/>"), "image/svg+xml"), [{ op: "trim" }]), /only PNG, JPEG, GIF and WebP/);
  await assert.rejects(editImage(file(boxPng()), [{ op: "remove_background", color: "red; rm -rf /" }]), /#rrggbb/);
  await assert.rejects(editImage(file(boxPng()), [{ op: "trim" }, { op: "crop", x: 0, y: 0, width: 50, height: 50 }]), /second edit_image/);
  await assert.rejects(editImage(file(boxPng()), [{ op: "resize", width: 20000 }]), /exceeds limit|too large|width or height/);
});
