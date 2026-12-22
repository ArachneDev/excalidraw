import { test } from "node:test";
import assert from "node:assert/strict";
import { splitSource } from "../../server/claude/research.js";

test("lookups: the Source line is split off", () => {
  assert.deepEqual(splitSource("Stockholm.\nSource: geo/capitals.md"), { text: "Stockholm.", source: "geo/capitals.md" });
  assert.deepEqual(splitSource("not in notes"), { text: "not in notes" });
});
