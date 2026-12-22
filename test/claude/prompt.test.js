// Projects from the notes repo, and the system prompt: same bytes per project, saved rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { useServer } from "../support/server.js";

const t = useServer();

test("projects: the clone is listed; unknown projects are refused", async () => {
  const { get, send, token } = t;
  const { projects, ready } = await (await get("/api/projects")).json();
  assert.equal(ready, true);
  assert.deepEqual(projects, ["alpha"]);
  const c = await send("POST", "/api/canvases", { name: "p" });
  const r = await get(`/api/canvases/${c.id}`, token, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ project: "../etc" }) });
  assert.equal(r.status, 400);
});

test("prompt: same bytes for the same project and canvas; rules appear after saving a note", async () => {
  const { app, send, remote } = t;
  const c = await send("POST", "/api/canvases", { name: "Prompt", project: "alpha" });
  const agent = app.agentFor(c.id);
  const p1 = agent.systemPrompt(), p2 = agent.systemPrompt();
  assert.match(p1, /# Plugins[\s\S]*Collapse long text/);
  assert.equal(p1, p2);
  assert.match(p1, /Facts about alpha/);
  assert.match(p1, /more\.md/);
  const res = await agent.saveNote({ scope: "canvas", action: "add", text: "Use blue for risks" });
  assert.equal(res.ok, true, res.message);
  assert.equal(res.pushed, true, res.message);
  assert.match(agent.systemPrompt(), /Use blue for risks/);
  // The commit reached the remote and touched only the notes file.
  const files = execFileSync("git", ["--git-dir", remote, "show", "--name-only", "--format=", "main"]).toString().trim();
  assert.equal(files, "alpha/excalidraw-agent-notes.md");
  // Another canvas in the same project doesn't get the canvas rule.
  const other = await send("POST", "/api/canvases", { name: "Other", project: "alpha" });
  const agent2 = app.agentFor(other.id);
  assert.doesNotMatch(agent2.systemPrompt(), /Use blue for risks/);
});
