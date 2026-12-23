// Editing tools: reused ids, labels, layers, links, groups, screenshots, export/import,
// dragging grouped cards.
import { writeFileSync } from "node:fs";
export default async function ({ op, stored, check, OUT, path, page, wait }) {
  const byId = () => new Map(stored().map((e) => [e.id, e]));
  const labelOf = (id) => stored().find((e) => e.containerId === id);

  // A deleted id used again: the new element must win on the server.
  await op("add", { elements: [{ id: "re", type: "rectangle", x: 3000, y: 0, width: 160, height: 60, label: "First" }] });
  await op("delete", { ids: ["re"] });
  let r = await op("add", { elements: [{ id: "re", type: "rectangle", x: 3000, y: 0, width: 160, height: 60, label: "Second" }] });
  check("reuse id: created", !r.error && r.errors.length === 0, JSON.stringify(r.error || r.errors));
  check("reuse id: live on the server", byId().get("re") && labelOf("re")?.text === "Second", JSON.stringify(byId().get("re")?.version));

  // update (which runs in the tab, so the tab has it too): a label-only change is counted; text colour, alignment, font, lock, frame name.
  r = await op("update", { changes: [{ id: "re", text: "Third" }] });
  check("update: label-only change counted", r.updated?.length === 1, JSON.stringify(r.updated));
  r = await op("update", { changes: [{ id: "re", textColor: "#e03131", textAlign: "left", fontFamily: "code", locked: true, strokeWidth: 4, roughness: 0 }] });
  const re = byId().get("re"), lab = labelOf("re");
  check("update: text colour separate from border", lab.strokeColor === "#e03131" && re.strokeColor !== "#e03131", lab.strokeColor);
  check("update: label left aligned", lab.textAlign === "left" && Math.round(lab.x - re.x) === 5, `${lab.textAlign} ${lab.x - re.x}`);
  check("update: font, lock, width, roughness", lab.fontFamily === 8 && re.locked === true && re.strokeWidth === 4 && re.roughness === 0);

  // update strokeColor: a label follows the border unless it has its own textColor.
  await op("add", { elements: [
    { id: "rc1", type: "rectangle", x: 7000, y: 0, width: 160, height: 60, label: "Follows", strokeColor: "#1e1e1e" },
    { id: "rc2", type: "rectangle", x: 7200, y: 0, width: 160, height: 60, label: "Own", textColor: "#e03131" },
  ] });
  await op("update", { changes: [{ id: "rc1", strokeColor: "#2f9e44" }, { id: "rc2", strokeColor: "#1971c2" }] });
  check("recolour: inheriting label follows the stroke", labelOf("rc1")?.strokeColor === "#2f9e44", labelOf("rc1")?.strokeColor);
  check("recolour: own textColor kept on stroke change", byId().get("rc2")?.strokeColor === "#1971c2" && labelOf("rc2")?.strokeColor === "#e03131", labelOf("rc2")?.strokeColor);
  await op("update", { changes: [{ id: "rc1", strokeColor: "#f08c00", textColor: "#000000" }] });
  check("recolour: textColor wins over stroke", byId().get("rc1")?.strokeColor === "#f08c00" && labelOf("rc1")?.strokeColor === "#000000", labelOf("rc1")?.strokeColor);

  // add: call order is layer order; a line after a box is above it.
  r = await op("add", { elements: [
    { id: "zf", type: "frame", x: 3000, y: 200, width: 400, height: 300, name: "Layers" },
    { id: "zb", type: "rectangle", x: 3020, y: 260, width: 200, height: 80, label: "Box", frame: "zf" },
    { id: "zl", type: "line", x: 3010, y: 300, points: [[0, 0], [300, 0]], frame: "zf" },
    { id: "zt", type: "rectangle", x: 3240, y: 260, width: 140, height: 80, label: "On top", textColor: "#2f9e44", links: [{ url: "https://example.com/a" }, { url: "https://example.org/b", label: "Paper B" }], frame: "zf" },
  ] });
  check("add: no errors", !r.error && r.errors.length === 0, JSON.stringify(r.error || r.errors));
  const order = stored().filter((e) => ["zf", "zb", "zl", "zt"].includes(e.id)).sort((a, b) => (a.index < b.index ? -1 : 1)).map((e) => e.id).join(",");
  check("add: layers follow the call (frame first)", order === "zf,zb,zl,zt", order);
  check("add: label textColor", labelOf("zt")?.strokeColor === "#2f9e44");
  const chips = stored().filter((e) => e.id.startsWith("zt-link-"));
  check("add: link chips with links, grouped", chips.length === 2 && chips[1].link === "https://example.org/b" && chips[1].text.includes("Paper B") && chips.every((c) => c.groupIds?.[0] && byId().get("zt").groupIds.includes(c.groupIds[0])), JSON.stringify(chips.map((c) => [c.text, c.groupIds])));
  r = await op("update", { changes: [{ id: "zb", layer: "front" }, { id: "zf", name: "Renamed" }] });
  const last = stored().filter((e) => !e.containerId).sort((a, b) => (a.index < b.index ? -1 : 1)).pop();
  check("update: layer front", last.id === "zb", last.id);
  check("update: frame renamed", byId().get("zf").name === "Renamed");

  // group: several at once
  r = await op("group", { groups: [["zb", "zl"], ["re", "zt"]] });
  const g = byId();
  check("group: two groups in one call", g.get("zb").groupIds.at(-1) === g.get("zl").groupIds.at(-1) && g.get("re").groupIds.at(-1) !== g.get("zb").groupIds.at(-1), r.message);

  // group addTo: join the existing group, no new wrapper; links on update stay inside it.
  await op("add", { elements: [{ id: "gx", type: "rectangle", x: 3000, y: 600, width: 120, height: 60, label: "Extra" }] });
  const before = byId().get("zb").groupIds.length;
  r = await op("group", { ids: ["gx"], addTo: "zb" });
  const gb = byId();
  check("group addTo: joins the group, no new wrapper", gb.get("gx").groupIds.at(-1) === gb.get("zb").groupIds.at(-1) && gb.get("zb").groupIds.length === before, r.message || r.error);
  r = await op("update", { changes: [{ id: "zb", links: [{ url: "https://example.net/c", label: "C" }] }] });
  const ub = byId(), chip = ub.get("zb-link-1");
  check("update links: chip in the card's groups", chip?.link === "https://example.net/c" && chip.groupIds.slice(1).join() === ub.get("zb").groupIds.slice(1).join() && chip.groupIds[0] === ub.get("zb").groupIds[0], JSON.stringify([chip?.groupIds, ub.get("zb").groupIds]));
  r = await op("update", { changes: [{ id: "zb", links: [{ url: "https://example.net/d" }, { url: "https://example.net/e" }] }] });
  const ub2 = byId();
  check("update links: replaced, same inner group", ub2.get("zb-link-2")?.link === "https://example.net/e" && ub2.get("zb-link-1").link === "https://example.net/d" && ub2.get("zb").groupIds.length === ub.get("zb").groupIds.length);
  r = await op("update", { changes: [{ id: "zb", links: [] }] });
  check("update links: [] removes them", !byId().get("zb-link-1") && byId().get("zb").groupIds.length === before, JSON.stringify(byId().get("zb").groupIds));

  // screenshot: only the region, even when a long element crosses it
  r = await op("add", { elements: [{ id: "fb-long", type: "text", x: 3500, y: 0, text: Array.from({ length: 80 }, (_, i) => `Line ${i} of a long text`).join("\n") }] });
  check("screenshot: long text added", !r.error && r.errors.length === 0, JSON.stringify(r.error || r.errors || r.created));
  r = await op("screenshot", { region: { x: 3480, y: 0, w: 300, h: 200 } });
  check("screenshot: cropped to the region", !r.error && Math.round(r.region.h) <= 200 && Math.round(r.region.w) <= 300, JSON.stringify(r.error || r.region));
  if (r.base64) writeFileSync(path.join(OUT, "crop.png"), Buffer.from(r.base64, "base64"));

  // SVG export, import of a scene
  r = await op("exportSvg", { ids: ["zb", labelOf("zb").id] });
  check("export: svg", typeof r.svg === "string" && r.svg.startsWith("<svg"), r.error);
  const els = stored().filter((e) => e.id === "zb" || e.containerId === "zb");
  r = await op("insertLibrary", { elements: els, x: 4000, y: 0, prefix: "imp" });
  check("import: copies with new ids", r.created?.length === 2 && byId().get("imp-1"), JSON.stringify(r.error || r.created));

  // Dragging a card with the mouse moves its link chips: scroll to an empty area
  // (at zoom 1 a wheel step scrolls by its delta), then drag the card by 200, 100.
  await page.mouse.move(600, 400);
  await page.mouse.wheel(5000, 2600);
  await wait(300);
  r = await op("add", { elements: [{ id: "drag", type: "rectangle", x: 5300, y: 3000, width: 160, height: 60, label: "Drag me", backgroundColor: "#e7f5ff", links: [{ url: "https://example.com/1" }, { url: "https://example.com/2" }] }] });
  const d0 = byId();
  await page.mouse.move(380, 430);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(380 + 20 * i, 430 + 10 * i);
  await page.mouse.up();
  await wait(1500); // the tab sends the change to the server
  const d1 = byId();
  const moved = (id) => [Math.round(d1.get(id).x - d0.get(id).x), Math.round(d1.get(id).y - d0.get(id).y)].join(",");
  check("drag: the card moves", moved("drag") === "200,100", moved("drag"));
  check("drag: its link chips move with it", moved("drag-link-1") === "200,100" && moved("drag-link-2") === "200,100", `${moved("drag-link-1")} ${moved("drag-link-2")}`);
}
