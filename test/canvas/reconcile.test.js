import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeInto, ordered, bumped, remoteWins } from "../../server/canvas/reconcile.js";

const el = (id, version, versionNonce, extra = {}) => ({ id, version, versionNonce, ...extra });

test("reconcile: higher version wins, tie goes to the lower nonce", () => {
  assert.equal(remoteWins(el("a", 2, 5), el("a", 3, 9)), true);
  assert.equal(remoteWins(el("a", 3, 5), el("a", 2, 1)), false);
  assert.equal(remoteWins(el("a", 3, 5), el("a", 3, 1)), true);
  assert.equal(remoteWins(el("a", 3, 1), el("a", 3, 5)), false);
  assert.equal(remoteWins(el("a", 3, 1), el("a", 3, 1)), false);
});

test("reconcile: out-of-order arrival keeps the newest, deletions are versions too", () => {
  const m = new Map();
  mergeInto(m, [el("a", 3, 1, { x: 3 })]);
  assert.equal(mergeInto(m, [el("a", 2, 1, { x: 2 })]).length, 0);
  assert.equal(m.get("a").x, 3);
  mergeInto(m, [bumped(m.get("a"), { isDeleted: true })]);
  assert.equal(m.get("a").isDeleted, true);
  assert.equal(m.get("a").version, 4);
});

test("reconcile: order follows the fractional index, unindexed last", () => {
  const m = new Map();
  mergeInto(m, [el("c", 1, 1, { index: "a2" }), el("x", 1, 1), el("a", 1, 1, { index: "a0" }), el("b", 1, 1, { index: "a1" })]);
  assert.deepEqual(ordered(m).map((e) => e.id), ["a", "b", "c", "x"]);
});
