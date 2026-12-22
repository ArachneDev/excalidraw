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
