import { test } from "node:test";
import assert from "node:assert/strict";
import { PartialArrayReader } from "../../server/claude/partial-json.js";

test("partial JSON: objects come out as soon as they are complete", () => {
  const r = new PartialArrayReader("elements");
  const json = JSON.stringify({ elements: [{ id: "a", text: 'say "hi" ]}{' }, { id: "b", nested: { list: [1, { z: "}" }] } }, { id: "c" }] });
  const seen = [];
  for (let i = 0; i < json.length; i += 7) seen.push(...r.push(json.slice(i, i + 7)));
  assert.deepEqual(seen.map((o) => o.id), ["a", "b", "c"]);
  assert.equal(seen[0].text, 'say "hi" ]}{');
  const cut = new PartialArrayReader("elements");
  assert.deepEqual(cut.push('{"other":[{"id":"no"}],"elements":[{"id":"x"},{"id":"y","t":"unfin').map((o) => o.id), ["x"]);
});
