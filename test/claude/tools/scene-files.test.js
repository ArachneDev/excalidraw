// The scene file tools: what an imported .excalidraw file may contain.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseScene } from "../../../server/claude/tools/scene-files.js";

const el = (o) => ({ version: 1, isDeleted: false, x: 0, y: 0, width: 100, height: 50, strokeColor: "#1e1e1e", backgroundColor: "transparent", strokeWidth: 2, strokeStyle: "solid", roughness: 1, opacity: 100, ...o });

test("scene files: parseScene keeps elements and real pictures only", () => {
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const raw = JSON.stringify({ type: "excalidraw", elements: [el({ id: "i", type: "image", fileId: "f1" }), el({ id: "d", type: "rectangle", isDeleted: true })], files: { f1: { dataURL: `data:image/png;base64,${png}` }, f2: { dataURL: "data:text/html;base64,PGI+" } } });
  const s = parseScene(raw);
  assert.deepEqual(s.elements.map((e) => e.id), ["i"]);
  assert.deepEqual(s.files.map((f) => [f.id, f.mimeType]), [["f1", "image/png"]]);
  assert.throws(() => parseScene('{"type":"excalidrawlib"}'), /library_add/);
  assert.throws(() => parseScene("nope"), /isn't JSON/);
});
