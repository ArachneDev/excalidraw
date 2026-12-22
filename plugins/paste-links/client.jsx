// Keep links when pasting. Excalidraw gives an element at most one link, so pasted
// HTML that contains links is split into lines: runs of plain lines stay one text
// element, each line with a link becomes its own element carrying that link (in blue),
// and extra links in the same line follow as "↳ name" lines. All of it is grouped.
import { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import manifest from "./manifest.js";

const LINK_COLOR = "#1971c2";
const MAX_WIDTH = 560;
const BLOCK = new Set(["P", "DIV", "LI", "UL", "OL", "H1", "H2", "H3", "H4", "H5", "H6", "TR", "BLOCKQUOTE", "PRE", "SECTION", "ARTICLE", "HEADER", "FOOTER", "DT", "DD", "TABLE", "FIGCAPTION"]);
const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD", "TITLE", "META", "SVG"]);

/** Only web and mail links; relative or script links are dropped. */
function safeHref(href, base) {
  try {
    const u = new URL(href, base || undefined);
    return /^(https?|mailto):$/.test(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
}

/** HTML → lines of segments [{text, href}]. Parsed inertly (DOMParser runs no scripts). */
export function htmlToLines(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const base = doc.querySelector("base[href]")?.getAttribute("href") || null;
  const lines = [];
  let cur = [];
  const newLine = () => { if (cur.some((s) => s.text.trim())) lines.push(cur); cur = []; };
  const walk = (node, href, pre) => {
    if (node.nodeType === 3) {
      const text = pre ? node.nodeValue : node.nodeValue.replace(/\s+/g, " ");
      if (pre && text.includes("\n")) {
        text.split("\n").forEach((part, i) => { if (i) newLine(); if (part) cur.push({ text: part, href }); });
      } else if (text) cur.push({ text, href });
      return;
    }
    if (node.nodeType !== 1 || SKIP.has(node.tagName)) return;
    if (node.tagName === "BR") return newLine();
    const block = BLOCK.has(node.tagName);
    if (block) newLine();
    if (node.tagName === "LI") cur.push({ text: "• ", href: null });
    const a = node.tagName === "A" ? safeHref(node.getAttribute("href") || "", base) : null;
    if (node.tagName === "TD" || node.tagName === "TH") cur.push({ text: " ", href: null });
    for (const child of node.childNodes) walk(child, a || href, pre || node.tagName === "PRE");
    if (block) newLine();
  };
  walk(doc.body, null, false);
  newLine();
  return lines.map((segs) => {
    // Trim the line's ends and merge neighbours with the same link.
    const out = [];
    for (const s of segs) {
      const last = out[out.length - 1];
      if (last && last.href === s.href) last.text += s.text;
      else out.push({ ...s });
    }
    if (out.length) { out[0].text = out[0].text.replace(/^\s+/, ""); out[out.length - 1].text = out[out.length - 1].text.replace(/\s+$/, ""); }
    return out.filter((s) => s.text);
  }).filter((l) => l.length);
}

/** Lines → blocks to draw: {text, link}. Plain lines in a row share one block. */
export function linesToBlocks(lines) {
  const blocks = [];
  let plain = [];
  const flush = () => { if (plain.length) blocks.push({ text: plain.join("\n"), link: null }); plain = []; };
  for (const segs of lines) {
    const text = segs.map((s) => s.text).join("").replace(/ {2,}/g, " ");
    const links = [];
    for (const s of segs) if (s.href && !links.some((l) => l.href === s.href)) links.push({ href: s.href, text: s.text.trim() });
    if (!links.length) { plain.push(text); continue; }
    flush();
    blocks.push({ text, link: links[0].href });
    for (const l of links.slice(1)) blocks.push({ text: `↳ ${l.text || l.href}`, link: l.href, indent: true });
  }
  flush();
  return blocks;
}

function paste({ api, event, at, helpers: h }) {
  const html = event.clipboardData?.getData("text/html");
  if (!html || !/<a\s[^>]*href/i.test(html)) return false; // no links: Excalidraw's own paste
  const blocks = linesToBlocks(htmlToLines(html));
  if (!blocks.some((b) => b.link)) return false;
  const st = api.getAppState();
  const scene = new h.Scene(api);
  const group = Math.random().toString(36).slice(2, 12);
  const ids = [];
  let y = at.y;
  for (const b of blocks) {
    const color = b.link ? LINK_COLOR : st.currentItemStrokeColor;
    const [el] = convertToExcalidrawElements([{
      type: "text", x: at.x + (b.indent ? 24 : 0), y, text: b.text,
      fontSize: st.currentItemFontSize, fontFamily: st.currentItemFontFamily, strokeColor: color,
    }], { regenerateIds: true });
    let fields = { link: b.link, groupIds: [group] };
    // Long lines wrap at MAX_WIDTH, as Excalidraw stores wrapped text (text vs originalText).
    if (el.width > MAX_WIDTH) {
      const lines = h.wrap(b.text, el, MAX_WIDTH);
      const lineH = el.fontSize * (el.lineHeight || 1.25);
      fields = { ...fields, text: lines.join("\n"), originalText: b.text, autoResize: false, width: MAX_WIDTH, height: lines.length * lineH };
    }
    scene.put({ ...el, ...fields });
    ids.push(el.id);
    y += (fields.height ?? el.height) + 6;
  }
  scene.commit(h.CaptureUpdateAction.IMMEDIATELY);
  api.updateScene({
    appState: { selectedElementIds: Object.fromEntries(ids.map((id) => [id, true])), selectedGroupIds: { [group]: true } },
    captureUpdate: h.CaptureUpdateAction.NEVER,
  });
  return true;
}

export default { ...manifest, onPaste: paste };
