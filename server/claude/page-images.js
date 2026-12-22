// The pictures on a web page, for add_image when it is given a page instead of a picture:
// the page's own preview image first (og:image and the like), then <img> and <picture>
// sources with their alt text and size. Plain tag matching, no HTML library.

const MAX_CANDIDATES = 30;

function attrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/([a-zA-Z_:-][\w:.-]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g)) out[m[1].toLowerCase()] = decode(m[3] ?? m[4] ?? m[5] ?? "");
  return out;
}

function decode(s) {
  return s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#x2F;/gi, "/").trim();
}

/** The largest candidate in a srcset ("a.jpg 480w, b.jpg 1080w" -> b.jpg). */
function largestFromSrcset(srcset) {
  const items = srcset.split(/,\s+/).map((part) => {
    const [u, d = "1x"] = part.trim().split(/\s+/);
    return { u, size: parseFloat(d) * (d.endsWith("w") ? 1 : 1000) };
  }).filter((c) => c.u);
  return items.sort((a, b) => b.size - a.size)[0]?.u;
}

/** Image candidates on a page: [{ url, alt, width, height, preview }], best first. */
export function findImages(html, pageUrl) {
  const base = (() => {
    const b = html.match(/<base\b[^>]*>/i);
    try { return new URL(b ? attrs(b[0]).href || pageUrl : pageUrl, pageUrl); } catch { return new URL(pageUrl); }
  })();
  const seen = new Set();
  const out = [];
  const add = (raw, info) => {
    if (!raw || raw.startsWith("data:")) return;
    let url;
    try { url = new URL(raw, base); } catch { return; }
    if (url.protocol === "http:") url.protocol = "https:"; // add_image only fetches https
    if (url.protocol !== "https:" || /\.svgz?$/i.test(url.pathname)) return;
    const key = url.href;
    if (seen.has(key)) return;
    const w = Number(info.width) || null, h = Number(info.height) || null;
    if ((w && w < 48) || (h && h < 48)) return; // icons, spacers, tracking pixels
    seen.add(key);
    out.push({ url: key, alt: (info.alt || "").slice(0, 120), width: w, height: h, preview: !!info.preview });
  };

  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attrs(tag);
    const name = (a.property || a.name || "").toLowerCase();
    if (["og:image", "og:image:url", "og:image:secure_url", "twitter:image", "twitter:image:src"].includes(name)) add(a.content, { preview: true });
  }
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const a = attrs(tag);
    if ((a.rel || "").toLowerCase() === "image_src") add(a.href, { preview: true });
  }
  for (const [tag] of html.matchAll(/<(?:img|source)\b[^>]*>/gi)) {
    const a = attrs(tag);
    const set = a.srcset || a["data-srcset"];
    add(a["data-src"] || a["data-original"] || a.src || (set && largestFromSrcset(set)), a);
  }
  return out.slice(0, MAX_CANDIDATES);
}

/** The list as text for Claude. */
export function describeCandidates(list, pageUrl) {
  const lines = list.map((c, i) => `${i + 1}. ${c.url}${c.preview ? " [page preview image]" : ""}${c.width && c.height ? ` ${c.width}x${c.height}` : ""}${c.alt ? ` alt: ${JSON.stringify(c.alt)}` : ""}`);
  return `${pageUrl} is a web page, not a picture. Pictures on it (the page's preview image first):\n${lines.join("\n")}\nCall add_image again with the URL of the one that fits.`;
}
