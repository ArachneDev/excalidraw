// The paste-links plugin: pasted HTML keeps its links; pastes without links stay with Excalidraw.
export default async function ({ canvas, page, OUT, path, stored, check, wait }) {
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
}
