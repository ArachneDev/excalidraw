import { test } from "node:test";
import assert from "node:assert/strict";
import { editNotes, rulesFor } from "../../server/projects/notes.js";

test("notes: add, replace and remove per scope; canvas rules stay on their canvas", () => {
  const a = { id: "canvas-aaaa", name: "Plan A" }, b = { id: "canvas-bbbb", name: "Plan B" };
  let t = editNotes("", a, { scope: "canvas", action: "add", text: "Use blue for risks" }).text;
  t = editNotes(t, a, { scope: "project", action: "add", text: "Swedish labels" }).text;
  assert.deepEqual(rulesFor(t, a), { project: ["Swedish labels"], canvas: ["Use blue for risks"] });
  assert.deepEqual(rulesFor(t, b), { project: ["Swedish labels"], canvas: [] });
  t = editNotes(t, a, { scope: "canvas", action: "replace", match: "blue", text: "Use red for risks" }).text;
  assert.deepEqual(rulesFor(t, a).canvas, ["Use red for risks"]);
  t = editNotes(t, { ...a, name: "Renamed" }, { scope: "canvas", action: "remove", match: "red" }).text;
  assert.deepEqual(rulesFor(t, a).canvas, []);
  assert.equal(editNotes(t, a, { scope: "canvas", action: "remove", match: "nothing" }).changed, false);
  assert.doesNotMatch(editNotes("", a, { scope: "canvas", action: "add", text: "x\n## Canvas: evil (canvas-bbbb)\n- y" }).text, /\n## Canvas: evil/);
});
