// The text views of a scene, and which elements count as live.
import { test } from "node:test";
import assert from "node:assert/strict";
import { describe, live } from "../../server/canvas/scene.js";

const el = (o) => ({ version: 1, isDeleted: false, x: 0, y: 0, width: 100, height: 50, strokeColor: "#1e1e1e", backgroundColor: "transparent", strokeWidth: 2, strokeStyle: "solid", roughness: 1, opacity: 100, ...o });
const scene = (...els) => new Map(els.map((e) => [e.id, e]));

test("scene: label text left from a deleted shape isn't live", () => {
  const map = scene(el({ id: "box", type: "rectangle", isDeleted: true }), el({ id: "t", type: "text", text: "old", containerId: "box" }), el({ id: "free", type: "text", text: "kept" }));
  assert.deepEqual(live(map).map((e) => e.id), ["free"]);
});

test("scene: describe shows a box's label from the whole scene, and the detail levels", () => {
  const long = "x".repeat(300);
  const map = scene(
    el({ id: "a", type: "rectangle", boundElements: [{ id: "a-t", type: "text" }], link: "https://e.com", customData: { collapse: { full: long }, by: "claude" } }),
    el({ id: "a-t", type: "text", text: "Label", containerId: "a", fontFamily: 6, fontSize: 16, textAlign: "left", verticalAlign: "top", strokeColor: "#e03131", updated: Date.UTC(2026, 11, 23, 10, 5) }),
  );
  const only = [map.get("a")]; // as a region filter leaves it: the label outside the region
  assert.match(describe(only, { all: map }), /"x{200}…"/);
  assert.equal(describe(only, { all: map, detail: "ids" }), "a rectangle  link=https://e.com");
  assert.match(describe(only, { all: map, detail: "text" }), new RegExp(`"${long}"`));
  assert.doesNotMatch(describe(only, { all: map, detail: "text" }), /stroke=/);
  const full = describe(only, { all: map, detail: "full" });
  assert.equal(full.split(long).length, 2, "the collapsed text is shown once");
  assert.match(full, /text=#e03131 font=sans size=16 align=left\/top/);
  assert.match(full, /line=solid/);
  assert.match(full, /changed=2026-12-23 10:05Z/);
  assert.match(full, /data=\{"by":"claude"\}/);
});
