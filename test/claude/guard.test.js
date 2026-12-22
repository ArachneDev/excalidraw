import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { decide, makeGuardHook } from "../../server/claude/guard.js";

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
