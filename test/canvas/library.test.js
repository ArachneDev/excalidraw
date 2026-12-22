import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Library } from "../../server/canvas/library.js";

test("library: save, find by index or name, describe", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "lib-"));
  const lib = new Library(dir);
  assert.equal(lib.describe(), "");
  const items = [{ id: "a", name: "Database", elements: [{ id: "r", type: "rectangle", x: 0, y: 0, width: 80, height: 60 }, { id: "x", type: "text", x: 10, y: 10, width: 40, height: 20, text: "DB" }] }, { id: "bad" }];
  assert.equal(lib.save(items).length, 1);
  assert.equal(new Library(dir).items.length, 1);
  assert.equal(lib.find(0).id, "a");
  assert.equal(lib.find("database").id, "a");
  assert.equal(lib.find("nope"), null);
  assert.match(lib.describe(), /^0 "Database"  2 elements 80x60  rectangle,text  text: "DB"$/);
  assert.throws(() => lib.save("x"));
});
