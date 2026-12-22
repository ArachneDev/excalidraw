// The library: Claude places an item; installs from the library site, and only from there.
export default async function ({ app, canvas, browser, port, op, stored, check, wait, external, consoleErrors, libraryRequests }) {
  let r;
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
  const tabsBefore = app.hub.count(canvas.id);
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
  // Later ops go to the most recent tab: wait until the server has seen this one leave.
  for (let i = 0; i < 50 && app.hub.count(canvas.id) > tabsBefore; i++) await wait(100);
  consoleErrors.splice(0, consoleErrors.length, ...consoleErrors.filter((m) => !/evil\.example|Invalid library URL|library url/i.test(m)));
}
