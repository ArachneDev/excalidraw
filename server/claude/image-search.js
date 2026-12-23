// Searching for pictures, for find_images: Wikimedia Commons and Openverse, both free and
// without keys (Google's image search API is closed to new users and ends in 2027). Each
// result is a direct picture URL that add_image can load, with its size, creator and licence.
import { fetchPublic } from "./public-fetch.js";

const MAX = 20;

async function getJson(url) {
  const res = await fetchPublic(url, "application/json");
  try { return JSON.parse(res.buf.toString("utf8")); } catch { throw new Error(`${new URL(url).host} didn't answer with JSON`); }
}

/** The URL without utm_ tracking parameters. */
const clean = (url) => {
  try { const u = new URL(url); for (const k of [...u.searchParams.keys()]) if (k.startsWith("utm_")) u.searchParams.delete(k); return u.href; } catch { return url; }
};

const strip = (html) => String(html || "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, 120);

/** Wikimedia Commons: files whose title or description matches; PNG renderings for SVG files. */
async function commons(query, limit) {
  const u = new URL("https://commons.wikimedia.org/w/api.php");
  Object.entries({ action: "query", format: "json", generator: "search", gsrsearch: query, gsrnamespace: "6", gsrlimit: String(limit), prop: "imageinfo", iiprop: "url|size|mime|extmetadata", iiurlwidth: "1200", iiextmetadatafilter: "LicenseShortName|Artist|ImageDescription" }).forEach(([k, v]) => u.searchParams.set(k, v));
  let data = await getJson(u.href);
  if (/too-busy/.test(data?.error?.code || "")) {
    await new Promise((r) => setTimeout(r, 2000));
    data = await getJson(u.href);
  }
  return parseCommons(data);
}

/** Commons API answer -> results. */
export function parseCommons(data) {
  if (data?.error) throw new Error(`Wikimedia Commons: ${data.error.info || data.error.code}`);
  return Object.values(data?.query?.pages || {})
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .map((p) => {
      const ii = p.imageinfo?.[0];
      if (!ii) return null;
      const meta = ii.extmetadata || {};
      const scaled = ii.thumburl && ii.thumbwidth ? { url: ii.thumburl, width: ii.thumbwidth, height: ii.thumbheight } : { url: ii.url, width: ii.width, height: ii.height };
      return { ...scaled, title: strip(meta.ImageDescription?.value) || p.title.replace(/^File:/, ""), creator: strip(meta.Artist?.value), license: strip(meta.LicenseShortName?.value), page: ii.descriptionurl, source: "Wikimedia Commons" };
    })
    .filter((r) => r && /^https:/.test(r.url) && /\.(png|jpe?g|gif|webp)$/i.test(new URL(r.url).pathname));
}

/** Openverse: openly licensed pictures from Flickr, museums and other collections. */
async function openverse(query, limit) {
  const u = new URL("https://api.openverse.org/v1/images/");
  u.searchParams.set("q", query);
  u.searchParams.set("page_size", String(limit));
  return parseOpenverse(await getJson(u.href));
}

/** Openverse API answer -> results. */
export function parseOpenverse(data) {
  return (data?.results || [])
    .filter((r) => /^https:/.test(r.url || "") && !/svg/i.test(r.filetype || ""))
    .map((r) => ({ url: r.url, width: r.width, height: r.height, title: strip(r.title), creator: strip(r.creator), license: `${String(r.license || "").toUpperCase()} ${r.license_version || ""}`.trim(), page: r.foreign_landing_url, source: "Openverse" }));
}

/** Both sources at once: { results, errors }; one failing still returns the other's results. */
export async function searchImages(query, limit = 8) {
  const n = Math.min(MAX, Math.max(1, limit));
  const settled = await Promise.allSettled([commons(query, n), openverse(query, n)]);
  const results = settled.flatMap((s) => (s.status === "fulfilled" ? s.value : []));
  const errors = settled.filter((s) => s.status === "rejected").map((s) => s.reason?.message);
  if (!results.length && errors.length) throw new Error(`picture search failed: ${errors.join("; ")}`);
  return { results: results.slice(0, n * 2).map((r) => ({ ...r, url: clean(r.url) })), errors };
}

export function describeResults(query, { results: list, errors = [] }) {
  const note = errors.length ? `\n(Not searched this time: ${errors.join("; ")})` : "";
  if (!list.length) return `No pictures found for ${JSON.stringify(query)}. Try other words, or search the web and give add_image a page URL.${note}`;
  const lines = list.map((r, i) => `${i + 1}. ${r.url}${r.width && r.height ? ` ${r.width}x${r.height}` : ""} — ${r.title || "(untitled)"}${r.creator ? ` by ${r.creator}` : ""}${r.license ? ` [${r.license}]` : ""} (${r.source})`);
  return `Pictures for ${JSON.stringify(query)}:\n${lines.join("\n")}\nPlace one with add_image and its URL. If the licence is CC BY or CC BY-SA, add a small credit text under it ("Photo: creator, licence").${note}`;
}
