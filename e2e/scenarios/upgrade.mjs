// After the server restarts as a new version, an open tab reloads itself to get the new code.
export default async function ({ app, canvas, page, check, wait }) {
  await page.evaluate(() => { window.__beforeUpgrade = true; });
  const old = app.config.version;
  app.config.version = `${old}-next`;
  for (const ws of app.hub.tabs.get(canvas.id) || []) ws.terminate(); // as a restart would
  let reloaded = false;
  for (let i = 0; i < 60 && !reloaded; i++) {
    await wait(250);
    reloaded = await page.evaluate(() => !window.__beforeUpgrade).catch(() => false);
  }
  check("upgrade: a tab on old code reloads", reloaded);
  await page.waitForSelector(".excalidraw", { timeout: 30000 });
  for (let i = 0; i < 40 && !app.hub.count(canvas.id); i++) await wait(250);
  check("upgrade: and reconnects", app.hub.count(canvas.id) > 0);
  app.config.version = old;
}
