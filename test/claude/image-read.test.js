// Needs ImageMagick (`magick`) with our policy; skipped where it isn't installed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { imageForReading } from "../../server/claude/image-read.js";
import { boxPng } from "../support/png.js";

const hasMagick = spawnSync("magick", ["-version"]).status === 0;
const opts = { skip: !hasMagick };
const file = (buf, mime = "image/png") => ({ id: "x", mimeType: mime, dataURL: `data:${mime};base64,${buf.toString("base64")}` });
const box = () => file(boxPng()); // 200x100 white, red box (50,25)-(150,75)

test("read: the original when it fits, scaled down when it doesn't", opts, async () => {
  const small = await imageForReading(box(), 140_000);
  assert.deepEqual([small.original.w, small.original.h, small.sent.w, small.mimeType], [200, 100, 200, "image/png"]);
  assert.deepEqual(small.edit, { w: 200, h: 100 });
  const limit = small.base64.length - 1;
  const less = await imageForReading(box(), limit);
  assert.ok(less.base64.length <= limit && less.base64 !== small.base64, JSON.stringify([less.sent, less.mimeType]));
  assert.deepEqual([less.original.w, less.original.h], [200, 100]);
});
