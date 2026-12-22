import { test } from "node:test";
import assert from "node:assert/strict";
import { restoreChanges } from "../../server/canvas/history.js";

const el = (id, version, versionNonce, extra = {}) => ({ id, version, versionNonce, ...extra });

test("history: restore brings back deleted, removes new, reverts changed", () => {
  const cur = new Map([["a", el("a", 5, 1, { x: 9 })], ["n", el("n", 1, 1)], ["d", el("d", 3, 1, { isDeleted: true })]]);
  const snap = [el("a", 2, 1, { x: 1 }), el("d", 2, 1)];
  const out = Object.fromEntries(restoreChanges(cur, snap).map((e) => [e.id, e]));
  assert.equal(out.a.x, 1);
  assert.ok(out.a.version > 5);
  assert.equal(out.n.isDeleted, true);
  assert.equal(out.d.isDeleted, false);
  assert.ok(out.d.version > 3);
});
