// Browser test of the canvas ops: real Chromium, real client, the server in-process
// with Access turned off. Drives ops the way Claude's tools do (agent.op).
// Run in a container: see AGENTS.md. Writes screenshots to $OUT. Each area of the app
// is a scenario in scenarios/; they run in order on one canvas.
import { createRequire } from "node:module";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadConfig } from "../server/config.js";
import { createApp } from "../server/http/app.js";
import { describe } from "../server/canvas/scene.js";
import ops from "./scenarios/ops.mjs";
import collapse from "./scenarios/collapse.mjs";
import pasteLinks from "./scenarios/paste-links.mjs";
import library from "./scenarios/library.mjs";
import images from "./scenarios/images.mjs";
import upgrade from "./scenarios/upgrade.mjs";
import mcp from "./scenarios/mcp.mjs";
import editTools from "./scenarios/edit-tools.mjs";

const require = createRequire(process.env.PW_DIR + "/");
const { chromium } = require("playwright-core");
const OUT = process.env.OUT || "/tmp";
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`); };

const tmp = mkdtempSync(path.join(tmpdir(), "e2e-"));
const config = loadConfig({ PORT: "0", DATA_DIR: tmp, MISC_CLAUDE_REPO: "", VERSION: "e2e" });
const app = createApp({ config, secrets: { CLAUDE_CODE_OAUTH_TOKEN: "x", MISC_CLAUDE_DEPLOY_KEY: "", MCP_TOKEN: "e2e-mcp-token" }, accessCheck: async () => ({ ok: true }) });
const port = await app.start();
const canvas = app.store.create("E2E", null);
const agent = app.agentFor(canvas.id);

const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const consoleErrors = [];
page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("Permissions policy violation: unload")) consoleErrors.push(m.text()); });
page.on("pageerror", (e) => consoleErrors.push(e.message));
const external = [], localFailures = [];
page.on("response", (r) => { if (r.status() >= 400) localFailures.push(`${r.status()} ${r.url()}`); });
page.on("requestfailed", (r) => localFailures.push(`failed ${r.url()} ${r.failure()?.errorText}`));
const libraryRequests = [];
page.on("request", (r) => { const u = new URL(r.url()); if (u.hostname !== "127.0.0.1") external.push(r.url()); });
await page.goto(`http://127.0.0.1:${port}/#${canvas.id}`);
await page.waitForSelector(".excalidraw", { timeout: 30000 });
for (let i = 0; i < 50 && app.hub.count?.(canvas.id) !== 1; i++) await new Promise((r) => setTimeout(r, 200));
await new Promise((r) => setTimeout(r, 1000));

check("theme: dark by default", await page.evaluate(() => !!document.querySelector(".excalidraw.theme--dark")));

const op = async (name, args) => {
  try { return await agent.op(name, args, { slow: true }); } catch (err) { return { error: err.message }; }
};
const stored = () => [...app.store.open(canvas.id).elements.values()].filter((e) => !e.isDeleted);

const wait = (ms) => new Promise((res) => setTimeout(res, ms));
const ctx = { app, canvas, agent, browser, page, port, OUT, path, op, stored, check, wait, external, consoleErrors, libraryRequests, describe };
// SCENARIO=images runs only that one (names as below); DEBUG=1 prints the page's console.
const SCENARIOS = { ops, collapse, "paste-links": pasteLinks, library, images, "edit-tools": editTools, mcp, upgrade };
if (process.env.DEBUG) page.on("console", (m) => console.log(`[page ${m.type()}] ${m.text()}`));
for (const [name, scenario] of Object.entries(SCENARIOS)) if (!process.env.SCENARIO || process.env.SCENARIO === name) await scenario(ctx);

console.log("local failures:\n  " + localFailures.slice(0, 10).join("\n  "));
check("no third-party requests", external.length === 0, external.slice(0, 3).join(", "));
check("no page errors", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));

await browser.close();
await app.stop();
const failed = results.filter((x) => !x.ok).length;
console.log(`E2E ${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
