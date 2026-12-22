// Browser test of the canvas ops: real Chromium, real client, the server in-process
// with Access turned off. Drives ops the way Claude's tools do (agent.op).
// Run in a container: see AGENTS.md. Writes screenshots to $OUT.
import { createRequire } from "node:module";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadConfig } from "../server/config.js";
import { createApp } from "../server/app.js";
import { describe } from "../server/scene.js";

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
const libraryRequests = [];
page.on("request", (r) => { const u = new URL(r.url()); if (u.hostname !== "127.0.0.1") external.push(r.url()); });
await page.goto(`http://127.0.0.1:${port}/#${canvas.id}`);
await page.waitForSelector(".excalidraw", { timeout: 30000 });
for (let i = 0; i < 50 && app.hub.count?.(canvas.id) !== 1; i++) await new Promise((r) => setTimeout(r, 200));
await new Promise((r) => setTimeout(r, 1000));

check("theme: dark by default", await page.evaluate(() => !!document.querySelector(".excalidraw.theme--dark")));
check("theme: the page around the canvas is dark too", await page.evaluate(() => document.documentElement.dataset.theme === "dark" && getComputedStyle(document.documentElement).colorScheme === "dark" && getComputedStyle(document.documentElement).backgroundColor === "rgb(18, 18, 18)"));
await page.locator(".claude-toggle").click();
await new Promise((r) => setTimeout(r, 500));
await page.screenshot({ path: path.join(OUT, "sidebar-dark.png") });
await page.locator(".claude-toggle").click();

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
// ---- plugin: collapse ----
const wait = (ms) => new Promise((res) => setTimeout(res, ms));
await op("add", { elements: [
  { id: "c1", type: "rectangle", x: 1200, y: 0, width: 260, height: 180, label: "Heading\nline one\nline two\nline three" },
  { id: "c2", type: "rectangle", x: 1200, y: 300, width: 200, height: 80, label: "Below" },
  { id: "c12", type: "arrow", start: "c1", end: "c2" },
] });
const arrowBefore = stored().find((e) => e.id === "c12");
r = await op("plugin", { plugin: "collapse", action: "set", args: { ids: ["c1"], collapsed: true } });
let c1 = stored().find((e) => e.id === "c1"), c1l = stored().find((e) => e.containerId === "c1");
check("collapse: shows heading and marker", c1l?.originalText === "Heading\n⋯ 3 more lines", JSON.stringify(c1l?.originalText));
check("collapse: full text kept, box shrinks", c1?.customData?.collapse?.full === "Heading\nline one\nline two\nline three" && c1.height < 180 && c1.customData.collapse.height === 180, `${c1?.height}`);
check("collapse: arrow follows", stored().find((e) => e.id === "c12").y !== arrowBefore.y || stored().find((e) => e.id === "c12").points[1][1] !== arrowBefore.points[1][1]);
const seen = describe(stored().filter((e) => e.id === "c1" || e.containerId === "c1"));
check("collapse: Claude sees the full text and the tag", seen.includes("line three") && seen.includes("[collapsed]"), seen);
r = await op("update", { changes: [{ id: "c1", text: "New head\nA\nB" }] });
c1 = stored().find((e) => e.id === "c1"); c1l = stored().find((e) => e.containerId === "c1");
check("collapse: Claude's edit keeps it collapsed", c1?.customData?.collapse?.full === "New head\nA\nB" && c1l?.originalText === "New head\n⋯ 2 more lines", JSON.stringify([c1?.customData?.collapse?.full, c1l?.originalText]));
// The owner edits the visible heading (arrives in the tab like any change): the hidden lines stay.
const edited = { ...c1l, text: "Edited head\n⋯ 2 more lines", originalText: "Edited head\n⋯ 2 more lines", version: c1l.version + 1, versionNonce: 1 };
app.hub.broadcast(canvas.id, { t: "elements", elements: [edited] });
await wait(1500);
check("collapse: owner's heading edit keeps the hidden lines", stored().find((e) => e.id === "c1")?.customData?.collapse?.full === "Edited head\nA\nB", JSON.stringify(stored().find((e) => e.id === "c1")?.customData?.collapse));
const toggles = await page.locator(".plugin-collapse-toggle").count();
check("collapse: ▸ button shown", toggles === 1, `${toggles}`);
await page.locator(".plugin-collapse-toggle").first().click();
await wait(1000);
c1 = stored().find((e) => e.id === "c1"); c1l = stored().find((e) => e.containerId === "c1");
check("collapse: button expands, box grows back", !c1?.customData?.collapse && c1l?.originalText === "Edited head\nA\nB" && c1.height >= 180, JSON.stringify([c1l?.originalText, c1?.height]));
await op("plugin", { plugin: "collapse", action: "set", args: { ids: ["c1"], collapsed: true } });
await page.locator('[data-testid="main-menu-trigger"]').click();
await page.getByText("Expand all").click();
await wait(1000);
check("collapse: menu 'Expand all'", !stored().find((e) => e.id === "c1")?.customData?.collapse);
r = await op("plugin", { plugin: "collapse", action: "set", args: { ids: ["c2"], collapsed: true } });
check("collapse: one-line box is left alone", r.message?.includes("Collapsed 0"), r.message || r.error);
await op("add", { elements: [
  { id: "demo1", type: "rectangle", x: 340, y: 540, width: 280, height: 200, label: "Risks\nVendor lock-in on storage\nTeam has no on-call yet\nBudget review in Q2" },
  { id: "demo2", type: "rectangle", x: 660, y: 540, width: 280, height: 200, label: "Risks\nVendor lock-in on storage\nTeam has no on-call yet\nBudget review in Q2" },
] });
await op("plugin", { plugin: "collapse", action: "set", args: { ids: ["demo1"], collapsed: true } });
await wait(800);
await page.screenshot({ path: path.join(OUT, "plugins.png"), clip: { x: 300, y: 500, width: 700, height: 300 } });

// ---- plugin: paste-links ----
const html = `<meta charset="utf-8"><h2>Reading list</h2><p>Plain intro line without links.</p><ul><li><a href="https://example.com/a">First article</a> about things</li><li>Two links: <a href="https://example.com/b">B</a> and <a href="https://example.com/c">C</a></li><li><a href="javascript:alert(1)">Bad</a> and <a href="/relative">relative</a></li></ul><p>${"A very long paragraph that goes on ".repeat(8)}<a href="https://example.com/long">here</a>.</p>`;
await page.mouse.move(420, 800);
const beforePaste = new Set(stored().map((e) => e.id));
await page.evaluate((h) => {
  const dt = new DataTransfer();
  dt.setData("text/html", h);
  dt.setData("text/plain", "fallback");
  document.querySelector(".excalidraw canvas.interactive").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
}, html);
await wait(1500);
const pasted = stored().filter((e) => !beforePaste.has(e.id));
const byText = (t) => pasted.find((e) => (e.originalText || e.text).startsWith(t));
check("paste: plain lines kept together without a link", byText("Reading list")?.originalText === "Reading list\nPlain intro line without links." && !byText("Reading list").link, JSON.stringify(pasted.map((e) => e.originalText)));
check("paste: linked line carries its link, in blue", byText("• First article")?.link === "https://example.com/a" && byText("• First article").strokeColor === "#1971c2" && byText("• First article").originalText === "• First article about things");
check("paste: a second link in a line gets its own line", byText("• Two links")?.link === "https://example.com/b" && byText("↳ C")?.link === "https://example.com/c");
check("paste: script and relative links dropped", !pasted.some((e) => /javascript|relative/.test(e.link || "")) && !byText("• Bad")?.link);
check("paste: long line wraps", byText("A very long")?.width <= 560 && byText("A very long").text.includes("\n") && byText("A very long").link === "https://example.com/long");
check("paste: grouped, under the mouse", pasted.length === 6 && new Set(pasted.map((e) => e.groupIds?.[0])).size === 1 && Math.abs(pasted[0].x - 420) < 2, JSON.stringify(pasted.map((e) => [e.x, e.y, e.groupIds])));
// Without links, Excalidraw's own paste runs.
const before2 = new Set(stored().map((e) => e.id));
await page.evaluate(() => {
  const dt = new DataTransfer();
  document.querySelector(".excalidraw").focus();
  dt.setData("text/html", "<p>No links here</p>");
  dt.setData("text/plain", "No links here");
  document.querySelector(".excalidraw canvas.interactive").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
});
await wait(1500);
check("paste: without links Excalidraw pastes as usual", stored().some((e) => !before2.has(e.id) && e.type === "text" && e.text === "No links here"));
await page.screenshot({ path: path.join(OUT, "paste.png"), clip: { x: 380, y: 760, width: 700, height: 140 } });

// ---- library ----
const libItem = { id: "li1", status: "unpublished", created: 1, name: "Server", elements: [
  { id: "s", type: "rectangle", x: 10, y: 10, width: 120, height: 60, angle: 0, strokeColor: "#1e1e1e", backgroundColor: "#e7f5ff", fillStyle: "solid", strokeWidth: 2, strokeStyle: "solid", roughness: 1, opacity: 100, groupIds: ["g"], frameId: null, roundness: null, seed: 1, version: 1, versionNonce: 1, isDeleted: false, boundElements: [{ id: "st", type: "text" }], updated: 1, link: null, locked: false },
  { id: "st", type: "text", x: 40, y: 30, width: 60, height: 20, angle: 0, strokeColor: "#1e1e1e", backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 2, strokeStyle: "solid", roughness: 1, opacity: 100, groupIds: ["g"], frameId: null, roundness: null, seed: 2, version: 1, versionNonce: 2, isDeleted: false, boundElements: null, updated: 1, link: null, locked: false, text: "Server", originalText: "Server", fontSize: 16, fontFamily: 5, textAlign: "center", verticalAlign: "middle", containerId: "s", autoResize: true, lineHeight: 1.25 },
] };
app.library.save([libItem]);
r = await op("insertLibrary", { elements: libItem.elements, x: 1600, y: 0, prefix: "srv" });
const srv = stored().filter((e) => e.id.startsWith("srv-"));
check("library: item inserted with fresh ids", !r.error && srv.length === 2 && srv.some((e) => e.containerId === "srv-1") && srv.find((e) => e.id === "srv-1")?.x === 1600, r.error || JSON.stringify(srv.map((e) => [e.id, e.x, e.containerId])));
check("library: new group id, same for both", srv.length === 2 && srv[0].groupIds[0] !== "g" && srv[0].groupIds[0] === srv[1].groupIds[0]);
// Install from the library site: the return URL carries #addLibrary; the file is served by a stub.
const libFile = JSON.stringify({ type: "excalidrawlib", version: 2, source: "test", libraryItems: [{ ...libItem, id: "li2", name: "Installed" }] });
const page3 = await browser.newPage();
page3.on("dialog", (d) => d.accept());
page3.on("pageerror", (e) => consoleErrors.push(e.message));
await page3.route("https://libraries.excalidraw.com/**", (route) => { libraryRequests.push(route.request().url()); route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "application/octet-stream" }, body: libFile }); });
await page3.goto(`http://127.0.0.1:${port}/#addLibrary=${encodeURIComponent("https://libraries.excalidraw.com/libraries/test/installed.excalidrawlib")}&token=abc`);
await page3.waitForSelector(".excalidraw");
for (let i = 0; i < 40 && !app.library.items.some((it) => it.name === "Installed"); i++) await wait(250);
check("library: install from the site is saved on the server", app.library.items.some((it) => it.name === "Installed") && app.library.items.some((it) => it.name === "Server"), app.library.items.map((it) => it.name).join(","));
await wait(1500);
check("library: back on the same canvas afterwards", (await page3.evaluate(() => location.hash)) === `#${canvas.id}`, await page3.evaluate(() => location.hash));
check("library: only the library site was contacted", libraryRequests.length === 1 && external.every((u) => u.startsWith("https://libraries.excalidraw.com/")), external.slice(0, 3).join(", "));
const blocked = await page3.goto(`http://127.0.0.1:${port}/#addLibrary=${encodeURIComponent("https://evil.example/x.excalidrawlib")}&token=abc`).then(() => wait(2000)).then(() => app.library.items.length);
check("library: other hosts are refused", blocked === 2, `${blocked} items`);
await page3.close();
consoleErrors.splice(0, consoleErrors.length, ...consoleErrors.filter((m) => !/evil\.example|Invalid library URL|library url/i.test(m)));

console.log("local failures:\n  " + localFailures.slice(0, 10).join("\n  "));
check("no third-party requests", external.length === 0, external.slice(0, 3).join(", "));
check("no page errors", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));

await browser.close();
await app.stop();
const failed = results.filter((x) => !x.ok).length;
console.log(`E2E ${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
