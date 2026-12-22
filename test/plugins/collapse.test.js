import { test } from "node:test";
import assert from "node:assert/strict";
import { splitHeading, collapsedText, canCollapse } from "../../plugins/collapse/manifest.js";
import { describe as describeScene } from "../../server/canvas/scene.js";

test("collapse: heading is the first line, the rest is counted", () => {
  assert.equal(collapsedText("Title\nOne\nTwo"), "Title\n⋯ 2 more lines");
  assert.equal(collapsedText("Title\nOne\n\n"), "Title\n⋯ 1 more line");
  assert.equal(collapsedText("Short"), "Short");
  assert.equal(canCollapse("Short"), false);
  assert.equal(canCollapse("Title\nmore"), true);
});

test("collapse: one long line is cut after its first sentence", () => {
  const long = "The first sentence is here. And then a lot more text follows that should be hidden away.";
  assert.deepEqual(splitHeading(long).heading, "The first sentence is here.");
  assert.equal(collapsedText(long), "The first sentence is here.\n⋯ more");
});

test("collapse: get_scene shows the full text and a tag", () => {
  const box = { id: "b", type: "rectangle", x: 0, y: 0, width: 100, height: 40, boundElements: [{ id: "t", type: "text" }], customData: { collapse: { full: "Head\nhidden line", height: 120 } } };
  const label = { id: "t", type: "text", x: 0, y: 0, width: 50, height: 20, containerId: "b", text: "Head\n⋯ 1 more line" };
  const out = describeScene([box, label]);
  assert.match(out, /"Head\\nhidden line"/);
  assert.match(out, /\[collapsed\]/);
});
