// Browser test of the canvas ops: real Chromium, real client, the server in-process
// with Access turned off. Drives ops the way Claude's tools do (agent.op).
// Run in a container: see AGENTS.md. Writes screenshots to $OUT.
import { createRequire } from "node:module";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadConfig } from "../server/config.js";
import { createApp } from "../server/app.js";

const require = createRequire(process.env.PW_DIR + "/");
const { chromium } = require("playwright-core");
const OUT = process.env.OUT || "/tmp";
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`); };

const tmp = mkdtempSync(path.join(tmpdir(), "e2e-"));
const config = loadConfig({ PORT: "0", DATA_DIR: tmp, MISC_CLAUDE_REPO: "", VERSION: "e2e" });
const app = createApp({ config, secrets: { CLAUDE_CODE_OAUTH_TOKEN: "x", MISC_CLAUDE_DEPLOY_KEY: "" }, accessCheck: async () => ({ ok: true }) });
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
page.on("request", (r) => { const u = new URL(r.url()); if (u.hostname !== "127.0.0.1") external.push(r.url()); });
await page.goto(`http://127.0.0.1:${port}/#${canvas.id}`);
await page.waitForSelector(".excalidraw", { timeout: 30000 });
for (let i = 0; i < 50 && app.hub.count?.(canvas.id) !== 1; i++) await new Promise((r) => setTimeout(r, 200));
await new Promise((r) => setTimeout(r, 1000));

const op = async (name, args) => {
  try { return await agent.op(name, args, { slow: true }); } catch (err) { return { error: err.message }; }
};
const stored = () => [...app.store.open(canvas.id).elements.values()].filter((e) => !e.isDeleted);

// add: frame, shapes with labels, text, arrow bound by ids
let r = await op("add", { elements: [
  { id: "f1", type: "frame", x: 0, y: 0, width: 900, height: 500, name: "Claude: test" },
  { id: "a", type: "rectangle", x: 40, y: 80, width: 220, height: 90, label: "Start here", backgroundColor: "#d0ebff", frame: "f1" },
  { id: "b", type: "ellipse", x: 500, y: 80, width: 200, height: 100, label: "Second", frame: "f1" },
  { id: "t", type: "text", x: 40, y: 300, text: "Plain text note", fontSize: 20, frame: "f1" },
  { id: "ab", type: "arrow", start: "a", end: "b", label: "leads to" },
] });
check("add: no errors", !r.error && r.errors?.length === 0, JSON.stringify(r.error || r.errors));
check("add: all created", r.created?.length === 5, r.created?.map((c) => c.id).join(","));
const s1 = new Map(stored().map((e) => [e.id, e]));
check("add: label bound to container", !!s1.get("a")?.boundElements?.some((b) => b.type === "text") && [...s1.values()].some((e) => e.containerId === "a" && e.text === "Start here"));
check("add: arrow bound both ends", s1.get("ab")?.startBinding?.elementId === "a" && s1.get("ab")?.endBinding?.elementId === "b" && s1.get("a").boundElements.some((x) => x.id === "ab"));
check("add: frame membership", s1.get("a")?.frameId === "f1" && s1.get("f1")?.type === "frame");
check("add: stored on the server and indexed", [...s1.values()].every((e) => typeof e.index === "string"));
const dup = await op("add", { elements: [{ id: "a", type: "rectangle", x: 0, y: 0, width: 10, height: 10 }] });
check("add: duplicate id reported", dup.errors?.[0]?.includes("already exists"));
const bad = await op("add", { elements: [{ id: "z", type: "arrow", start: "nope", end: "b" }] });
check("add: missing binding target reported", bad.errors?.[0]?.includes("not found"));

// update: move b, change text, arrow follows
const before = s1.get("ab");
r = await op("update", { changes: [{ id: "b", x: 560, y: 260 }, { id: "a", text: "Start here, renamed with a much longer label that wraps" }] });
const s2 = new Map(stored().map((e) => [e.id, e]));
check("update: moved", s2.get("b").x === 560 && s2.get("b").y === 260);
check("update: arrow re-routed", s2.get("ab").version > before.version && (s2.get("ab").points[1][1] !== before.points[1][1]));
check("update: label text changed", [...s2.values()].some((e) => e.containerId === "a" && e.text.includes("renamed")));

// arrange, group
r = await op("add", { elements: [1, 2, 3].map((i) => ({ id: `g${i}`, type: "rectangle", x: 1000 + i * 37, y: 50 * i, width: 120, height: 60, label: `Item ${i}` })) });
r = await op("arrange", { ids: ["g1", "g2", "g3"], layout: "row", gap: 40 });
const s3 = new Map(stored().map((e) => [e.id, e]));
check("arrange: row", s3.get("g1").y === s3.get("g2").y && Math.round(s3.get("g2").x - (s3.get("g1").x + 120)) === 40, `${s3.get("g1").x},${s3.get("g2").x}`);
r = await op("group", { ids: ["g1", "g2", "g3"] });
const grouped = stored().filter((e) => ["g1", "g2", "g3"].includes(e.id) || ["g1", "g2", "g3"].includes(e.containerId));
check("group: shared group id", grouped.length === 6 && new Set(grouped.map((e) => e.groupIds?.join())).size === 1 && grouped[0].groupIds.length === 1, JSON.stringify(grouped.map((e) => [e.id, e.groupIds])));

// placeholder + fill (lookups)
r = await op("placeholder", { jobId: "lookup-1", text: "⏳ Looking up: capital", x: 40, y: 600 });
check("placeholder: drawn", r.id === "ph-lookup-1" && stored().some((e) => e.id === "ph-lookup-1"));
r = await op("fill", { id: "ph-lookup-1", text: "Stockholm", source: "geo.md" });
const ph = stored().find((e) => e.id === "ph-lookup-1");
check("fill: text and source", ph.customData?.source === "geo.md" && stored().some((e) => e.containerId === "ph-lookup-1" && e.text === "Stockholm"));

// delete
r = await op("delete", { ids: ["t", "missing"] });
check("delete: done and missing reported", r.deleted?.[0] === "t" && r.missing?.[0] === "missing" && !stored().some((e) => e.id === "t"));

// screenshot
r = await op("screenshot", { frameId: "f1" });
check("screenshot: png", typeof r.base64 === "string" && r.base64.startsWith("iVBOR"), r.error);
if (r.base64) writeFileSync(path.join(OUT, "frame.png"), Buffer.from(r.base64, "base64"));

// layout module (@excalidraw/cli layout.js): diagram, mermaid, check
r = await op("diagram", { nodes: [{ id: "n1", label: "Client", kind: "client" }, { id: "n2", label: "API", kind: "service" }, { id: "n3", label: "DB", kind: "database" }], edges: [{ from: "n1", to: "n2" }, { from: "n2", to: "n3", label: "SQL" }], direction: "RIGHT", origin: { x: 0, y: 1000 } });
check("diagram: placed", !r.error && r.created?.length > 0, r.error || `${r.created?.length} elements`);
r = await op("mermaid", { code: "flowchart TD\n  A[Idea] --> B{Good?}\n  B -->|yes| C[Ship]\n  B -->|no| D[Drop]", origin: { x: 1000, y: 1000 } });
check("mermaid: placed", !r.error && r.created?.length > 0, r.error || `${r.created?.length} elements`);
{ const shot = await op("screenshot", { region: { x: -50, y: 950, w: 1900, h: 900 } }); if (shot.base64) writeFileSync(path.join(OUT, "diagrams.png"), Buffer.from(shot.base64, "base64")); }
await op("add", { elements: [{ id: "o1", type: "rectangle", x: 2000, y: 0, width: 100, height: 100 }, { id: "o2", type: "rectangle", x: 2050, y: 50, width: 100, height: 100 }] });
r = await op("check", {});
console.log("issues:\n  " + (r.issues || []).join("\n  "));
check("check: finds the planted overlap", Array.isArray(r.issues) && r.issues.some((i) => i.includes("o1") || i.includes("o2")), r.error || r.issues?.slice(0, 3).join(" | "));

// a second tab gets the same scene
const page2 = await browser.newPage();
await page2.goto(`http://127.0.0.1:${port}/#${canvas.id}`);
await page2.waitForSelector(".excalidraw");
await new Promise((r) => setTimeout(r, 1500));
const n2 = await page2.evaluate(() => document.querySelectorAll("canvas").length);
check("second tab loads", n2 > 0);

await page.screenshot({ path: path.join(OUT, "page.png") });
writeFileSync(path.join(OUT, "scene.json"), JSON.stringify(stored(), null, 1));
const lab = stored().find((e) => e.containerId === "a");
const longAdd = await op("add", { elements: [{ id: "long", type: "diamond", x: 1200, y: 400, width: 200, height: 120, label: "A decision with a rather long question that must wrap inside" }] });
const longLab = stored().find((e) => e.containerId === "long"), longBox = stored().find((e) => e.id === "long");
check("add: long label wraps inside a diamond", longLab && longLab.text.includes("\n") && longLab.width <= longBox.width / 2, longLab && `${Math.round(longLab.width)}x${Math.round(longLab.height)} in ${longBox.width}x${longBox.height}`);
check("relabel: wrapped inside the box", lab && lab.width <= s3.get("a").width && lab.text.includes("\n"), lab && `${Math.round(lab.width)} wide, box ${s3.get("a").width}`);
console.log("local failures:\n  " + localFailures.slice(0, 10).join("\n  "));
check("no third-party requests", external.length === 0, external.slice(0, 3).join(", "));
check("no page errors", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));

await browser.close();
await app.stop();
const failed = results.filter((x) => !x.ok).length;
console.log(`E2E ${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
