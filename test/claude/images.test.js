import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { sniffImage, loadImage, assertPublicHost } from "../../server/claude/images.js";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAEElEQVR4nGP4z8AARwzIHABvqgf5gNwAKAAAAABJRU5ErkJggg==", "base64");

test("images: formats are recognised by content; SVG and text are refused", () => {
  assert.equal(sniffImage(PNG), "image/png");
  assert.equal(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0])), "image/jpeg");
  assert.equal(sniffImage(Buffer.from("GIF89a......")), "image/gif");
  assert.equal(sniffImage(Buffer.from("RIFF\0\0\0\0WEBPVP8 ")), "image/webp");
  assert.equal(sniffImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')), null);
});

test("images: a project picture loads; outside paths, wrong formats and web-off URLs are refused", async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), "img-"));
  const root = path.join(tmp, "proj");
  writeFileSync(path.join(tmp, "secret.png"), PNG);
  mkdirSync(root);
  writeFileSync(path.join(root, "pic.png"), PNG);
  writeFileSync(path.join(root, "fake.png"), "<svg/>");
  symlinkSync(path.join(tmp, "secret.png"), path.join(root, "link.png"));

  const f = await loadImage({ source: "pic.png", root, webEnabled: false });
  assert.equal(f.mimeType, "image/png");
  assert.match(f.dataURL, /^data:image\/png;base64,/);
  assert.equal(f.id.length, 40);
  await assert.rejects(loadImage({ source: "../secret.png", root }), /outside/);
  await assert.rejects(loadImage({ source: "link.png", root }), /outside/);
  await assert.rejects(loadImage({ source: "fake.png", root }), /isn't a PNG/);
  await assert.rejects(loadImage({ source: "missing.png", root }), /doesn't exist/);
  await assert.rejects(loadImage({ source: "https://example.com/a.png", root, webEnabled: false }), /Web is off/);
  await assert.rejects(loadImage({ source: "http://example.com/a.png", root, webEnabled: true }), /Only https/);
});

test("images: private and local addresses are refused", async () => {
  for (const h of ["127.0.0.1", "10.1.2.3", "192.168.0.10", "169.254.169.254", "[::1]", "[::ffff:127.0.0.1]", new URL("https://[::ffff:127.0.0.1]/").hostname, "localhost"]) {
    await assert.rejects(assertPublicHost(h), /private address/, h);
  }
  await assertPublicHost("93.184.215.14");
});

test("page images: preview image first, relative and lazy sources resolved, icons and SVG skipped", async () => {
  const { findImages, describeCandidates } = await import("../../server/claude/page-images.js");
  const html = `<html><head><base href="/articles/">
    <meta property="og:image" content="https://cdn.example.com/hero.jpg">
    <meta name="twitter:image" content="https://cdn.example.com/hero.jpg"></head><body>
    <img src="logo.svg" alt="Logo"><img src="pixel.gif" width="1" height="1">
    <img data-src="photos/cat.webp" src="data:image/gif;base64,R0lGOD" alt="A &quot;cat&quot;" width="640" height="480">
    <picture><source srcset="big.jpg 1600w, small.jpg 480w"><img src="small.jpg" alt="Chart"></picture>
    <img src="http://old.example.com/a.png" alt="old"></body></html>`;
  const list = findImages(html, "https://news.example.com/2026/story");
  assert.deepEqual(list.map((c) => c.url), [
    "https://cdn.example.com/hero.jpg",
    "https://news.example.com/articles/photos/cat.webp",
    "https://news.example.com/articles/big.jpg",
    "https://news.example.com/articles/small.jpg",
    "https://old.example.com/a.png",
  ]);
  assert.equal(list[0].preview, true);
  assert.equal(list[1].alt, 'A "cat"');
  assert.match(describeCandidates(list, "https://news.example.com/2026/story"), /is a web page[\s\S]*1\. https:\/\/cdn\.example\.com\/hero\.jpg \[page preview image\][\s\S]*640x480 alt: "A \\"cat\\""/);
});

test("images: a page URL gives its pictures; redirects are followed and re-checked", async (t) => {
  const pages = {
    "https://93.184.215.14/story": () => new Response('<meta property="og:image" content="/hero.png"><img src="/a.jpg" alt="A">', { headers: { "content-type": "text/html; charset=utf-8" } }),
    "https://93.184.215.14/hero.png": () => new Response(null, { status: 302, headers: { location: "https://93.184.215.15/real.png" } }),
    "https://93.184.215.15/real.png": () => new Response(PNG, { headers: { "content-type": "image/png" } }),
    "https://93.184.215.14/sneaky.png": () => new Response(null, { status: 302, headers: { location: "https://127.0.0.1/admin.png" } }),
  };
  t.mock.method(globalThis, "fetch", async (url) => (pages[String(url)] || (() => new Response("nope", { status: 404 })))());

  const page = await loadImage({ source: "https://93.184.215.14/story", webEnabled: true });
  assert.equal(page.page, "https://93.184.215.14/story");
  assert.deepEqual(page.candidates.map((c) => c.url), ["https://93.184.215.14/hero.png", "https://93.184.215.14/a.jpg"]);
  const file = await loadImage({ source: page.candidates[0].url, webEnabled: true });
  assert.equal(file.mimeType, "image/png");
  await assert.rejects(loadImage({ source: "https://93.184.215.14/sneaky.png", webEnabled: true }), /private address/);
  await assert.rejects(loadImage({ source: "https://93.184.215.14/missing.png", webEnabled: true }), /HTTP 404/);
});
