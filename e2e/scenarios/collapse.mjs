// The collapse plugin: Claude, the owner, the button and the menu.
export default async function ({ app, canvas, page, OUT, path, op, stored, check, wait, describe }) {
  let r;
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
}
