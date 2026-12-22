import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { mergeInto, ordered, bumped, remoteWins } from "../server/reconcile.js";
import { decide, makeGuardHook } from "../server/guard.js";
import { PartialArrayReader } from "../server/partial-json.js";
import { editNotes, rulesFor } from "../server/notes.js";
import { splitSource } from "../server/research.js";
import { restoreChanges } from "../server/history.js";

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

test("guard: paths outside the folder, .. and symlinks are refused", () => {
  const base = mkdtempSync(path.join(tmpdir(), "guard-"));
  const root = path.join(base, "proj");
  mkdirSync(root);
  writeFileSync(path.join(root, "a.md"), "x");
  writeFileSync(path.join(base, "secret.md"), "x");
  symlinkSync(path.join(base, "secret.md"), path.join(root, "link.md"));
  symlinkSync(base, path.join(root, "up"));
  const d = (toolName, input, webEnabled = false) => decide({ toolName, input, root, webEnabled });
  assert.equal(d("Read", { file_path: path.join(root, "a.md") }), null);
  assert.equal(d("Read", { file_path: "a.md" }), null);
  assert.equal(d("Read", { file_path: "sub/new.md" }), null);
  assert.match(d("Read", { file_path: "../secret.md" }), /outside/);
  assert.match(d("Read", { file_path: "/etc/passwd" }), /outside/);
  assert.match(d("Read", { file_path: "link.md" }), /outside/);
  assert.match(d("Read", { file_path: "up/secret.md" }), /outside/);
  assert.match(d("Grep", { pattern: "x", path: "/" }), /outside/);
  assert.match(d("Glob", { pattern: "../**/*.md" }), /inside/);
  assert.match(d("Glob", { pattern: "/data/**" }), /inside/);
  assert.equal(d("Glob", { pattern: "**/*.md" }), null);
});

test("guard: web tools follow the toggle; unknown tools are refused", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "guard-"));
  assert.match(decide({ toolName: "WebSearch", input: {}, root, webEnabled: false }), /turned off/);
  assert.equal(decide({ toolName: "WebSearch", input: {}, root, webEnabled: true }), null);
  assert.match(decide({ toolName: "Bash", input: {}, root, allowedNames: new Set(["Read"]) }), /isn't available/);
  const hook = makeGuardHook(() => ({ root, webEnabled: false }), new Set(["Read", "WebSearch"]));
  const out = await hook({ hook_event_name: "PreToolUse", tool_name: "WebSearch", tool_input: { query: "x" } });
  assert.equal(out.hookSpecificOutput.permissionDecision, "deny");
  assert.deepEqual(await hook({ hook_event_name: "PreToolUse", tool_name: "Read", tool_input: { file_path: "a.md" } }), {});
});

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

test("lookups: the Source line is split off", () => {
  assert.deepEqual(splitSource("Stockholm.\nSource: geo/capitals.md"), { text: "Stockholm.", source: "geo/capitals.md" });
  assert.deepEqual(splitSource("not in notes"), { text: "not in notes" });
});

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

// ---- plugins and library ----
import { splitHeading, collapsedText, canCollapse } from "../plugins/collapse/manifest.js";
import { describe as describeScene } from "../server/scene.js";
import { Library } from "../server/library.js";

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
