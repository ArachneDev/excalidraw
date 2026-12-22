import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCommons, parseOpenverse, describeResults } from "../../server/claude/image-search.js";

test("image search: Commons answers become picture URLs with credit; SVGs come as PNG renderings", () => {
  const data = { query: { pages: {
    "2": { index: 2, title: "File:Logo.svg", imageinfo: [{ url: "https://upload.wikimedia.org/a/Logo.svg", thumburl: "https://upload.wikimedia.org/thumb/a/Logo.svg/1200px-Logo.svg.png", thumbwidth: 1200, thumbheight: 600, descriptionurl: "https://commons.wikimedia.org/wiki/File:Logo.svg", extmetadata: { Artist: { value: '<a href="x">Ann</a>' }, LicenseShortName: { value: "CC BY 4.0" } } }] },
    "1": { index: 1, title: "File:Cat.jpg", imageinfo: [{ url: "https://upload.wikimedia.org/c/Cat.jpg", width: 800, height: 600, extmetadata: { ImageDescription: { value: "A <b>cat</b>" } } }] },
    "3": { index: 3, title: "File:Doc.pdf", imageinfo: [{ url: "https://upload.wikimedia.org/d/Doc.pdf" }] },
  } } };
  const r = parseCommons(data);
  assert.deepEqual(r.map((x) => [x.url, x.title, x.creator, x.license]), [
    ["https://upload.wikimedia.org/c/Cat.jpg", "A cat", "", ""],
    ["https://upload.wikimedia.org/thumb/a/Logo.svg/1200px-Logo.svg.png", "Logo.svg", "Ann", "CC BY 4.0"],
  ]);
  assert.throws(() => parseCommons({ error: { code: "cirrussearch-too-busy-error", info: "Search is currently too busy." } }), /Wikimedia Commons: Search is currently too busy/);
});

test("image search: Openverse answers, SVG and http skipped; the list names sources and notes failures", () => {
  const r = parseOpenverse({ results: [
    { url: "https://live.staticflickr.com/1/a_b.jpg", width: 1024, height: 768, title: "Red panda", creator: "Zoo", license: "by", license_version: "2.0", filetype: "jpg" },
    { url: "https://example.org/x.svg", filetype: "svg" },
    { url: "http://example.org/old.jpg", filetype: "jpg" },
  ] });
  assert.equal(r.length, 1);
  assert.equal(r[0].license, "BY 2.0");
  const text = describeResults("red panda", { results: r, errors: ["Wikimedia Commons: busy"] });
  assert.match(text, /1\. https:\/\/live\.staticflickr\.com\/1\/a_b\.jpg 1024x768 — Red panda by Zoo \[BY 2\.0\] \(Openverse\)/);
  assert.match(text, /add_image/);
  assert.match(text, /Not searched this time: Wikimedia Commons: busy/);
  assert.match(describeResults("nothing", { results: [] }), /No pictures found/);
});
