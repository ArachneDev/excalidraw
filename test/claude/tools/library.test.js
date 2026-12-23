// The library tools: reading library links.
import { test } from "node:test";
import assert from "node:assert/strict";
import { libraryUrl } from "../../../server/claude/tools/library.js";

test("library: the file URL in a library site link", () => {
  const file = "https://libraries.excalidraw.com/libraries/a/b.excalidrawlib";
  assert.equal(libraryUrl(file), file);
  assert.equal(libraryUrl(`https://excalidraw.com/#addLibrary=${encodeURIComponent(file)}&token=x`), file);
});
