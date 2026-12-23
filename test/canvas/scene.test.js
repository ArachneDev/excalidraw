import { test } from "node:test";
import assert from "node:assert/strict";
import { describe, live, serverChecks } from "../../server/canvas/scene.js";
import { parseScene } from "../../server/claude/tools/files.js";
import { libraryUrl } from "../../server/claude/tools/library.js";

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

test("scene: invisible elements and tight labels are reported", () => {
  const map = scene(
    el({ id: "ghost", type: "rectangle", strokeColor: "transparent" }),
    el({ id: "full", type: "rectangle", height: 40, boundElements: [{ id: "full-t", type: "text" }] }),
    el({ id: "full-t", type: "text", text: "a\nb", height: 30, containerId: "full" }),
    el({ id: "ok", type: "rectangle" }),
  );
  assert.match(describe(live(map), { all: map }), /ghost rectangle .*\[invisible: transparent, no label\]/);
  const issues = serverChecks(map);
  assert.equal(issues.length, 2, issues.join("\n"));
  assert.match(issues[0], /invisible \[ghost\]/);
  assert.match(issues[1], /tight \[full\]: the text fills 100%/);
});

test("files: parseScene keeps elements and real pictures only", () => {
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const raw = JSON.stringify({ type: "excalidraw", elements: [el({ id: "i", type: "image", fileId: "f1" }), el({ id: "d", type: "rectangle", isDeleted: true })], files: { f1: { dataURL: `data:image/png;base64,${png}` }, f2: { dataURL: "data:text/html;base64,PGI+" } } });
  const s = parseScene(raw);
  assert.deepEqual(s.elements.map((e) => e.id), ["i"]);
  assert.deepEqual(s.files.map((f) => [f.id, f.mimeType]), [["f1", "image/png"]]);
  assert.throws(() => parseScene('{"type":"excalidrawlib"}'), /library_add/);
  assert.throws(() => parseScene("nope"), /isn't JSON/);
});

test("library: the file URL in a library site link", () => {
  const file = "https://libraries.excalidraw.com/libraries/a/b.excalidrawlib";
  assert.equal(libraryUrl(file), file);
  assert.equal(libraryUrl(`https://excalidraw.com/#addLibrary=${encodeURIComponent(file)}&token=x`), file);
});
