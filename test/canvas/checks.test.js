// The server-side layout checks, and the invisible tag they share with describe.
import { test } from "node:test";
import assert from "node:assert/strict";
import { layoutChecks } from "../../server/canvas/checks.js";
import { describe, live } from "../../server/canvas/scene.js";

const el = (o) => ({ version: 1, isDeleted: false, x: 0, y: 0, width: 100, height: 50, strokeColor: "#1e1e1e", backgroundColor: "transparent", strokeWidth: 2, strokeStyle: "solid", roughness: 1, opacity: 100, ...o });
const scene = (...els) => new Map(els.map((e) => [e.id, e]));

test("scene: invisible elements and tight labels are reported", () => {
  const map = scene(
    el({ id: "ghost", type: "rectangle", strokeColor: "transparent" }),
    el({ id: "full", type: "rectangle", height: 40, boundElements: [{ id: "full-t", type: "text" }] }),
    el({ id: "full-t", type: "text", text: "a\nb", height: 30, containerId: "full" }),
    el({ id: "ok", type: "rectangle" }),
    el({ id: "roomy", type: "rectangle", height: 220, boundElements: [{ id: "roomy-t", type: "text" }] }),
    el({ id: "roomy-t", type: "text", text: "many\nlines", height: 200, containerId: "roomy" }),
    el({ id: "filled", type: "line", strokeColor: "transparent", backgroundColor: "#ffc9c9", points: [[0, 0], [50, 0], [25, 40], [0, 0]] }),
  );
  assert.match(describe(live(map), { all: map }), /ghost rectangle .*\[invisible: transparent, no label\]/);
  const issues = layoutChecks(map);
  assert.equal(issues.length, 2, issues.join("\n"));
  assert.match(issues[0], /invisible \[ghost\]/);
  assert.match(issues[1], /tight \[full\]: only 10 px spare around the text in full's height/);
});
