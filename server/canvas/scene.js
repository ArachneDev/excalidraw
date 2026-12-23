// Read-only views of a scene for Claude: a compact text form, bounds, free space
// and the context sent with each request. Never raw element JSON.
import { MANIFESTS } from "../../plugins/manifests.js";

export function bounds(el) {
  if ((el.type === "arrow" || el.type === "line" || el.type === "freedraw") && Array.isArray(el.points) && el.points.length) {
    const xs = el.points.map((p) => p[0]), ys = el.points.map((p) => p[1]);
    return { x: el.x + Math.min(...xs), y: el.y + Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }
  return { x: el.x, y: el.y, w: el.width || 0, h: el.height || 0 };
}

export function unionBounds(list) {
  if (!list.length) return null;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const b of list) {
    x1 = Math.min(x1, b.x); y1 = Math.min(y1, b.y);
    x2 = Math.max(x2, b.x + b.w); y2 = Math.max(y2, b.y + b.h);
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

const r = (n) => Math.round(n);
// Excalidraw font ids by the names the tools use (client/ops/text.js FONTS); others print as ids.
const FONT_NAMES = { 5: "hand", 6: "sans", 8: "code" };

/** Elements Excalidraw draws: not deleted, and no label text left from a deleted shape. */
export function live(map) {
  return [...map.values()].filter((e) => !e.isDeleted && !(e.containerId && map.get(e.containerId)?.isDeleted !== false));
}

function labelOf(el, byId) {
  if (el.type === "text") return el.text;
  const bound = (el.boundElements || []).find((b) => b.type === "text");
  const t = bound && byId.get(bound.id);
  return t && !t.isDeleted ? t.text : el.name || "";
}

/** Why an element can't be seen on the canvas, or "" when it can. */
export function invisibleReason(el, label = "") {
  if (el.opacity === 0) return "opacity 0";
  if (el.type === "text") return el.text?.trim() ? "" : "empty text";
  if (["arrow", "line", "freedraw"].includes(el.type)) return el.strokeColor === "transparent" ? "transparent line" : "";
  if (el.type === "frame" || el.type === "image" || label) return "";
  if ((el.width || 0) < 1 || (el.height || 0) < 1) return "no size";
  if ((el.strokeColor === "transparent" || el.strokeWidth === 0) && el.backgroundColor === "transparent") return "transparent, no label";
  return "";
}

const when = (t) => (typeof t === "number" ? new Date(t).toISOString().slice(0, 16).replace("T", " ") + "Z" : "?");

/**
 * One line per element; bound text is folded into its container's line (looked up in
 * `all`, the whole scene, so a label outside a region still shows). detail: ids (id,
 * type, link), normal (labels cut at 200 characters), text (full labels), full (full
 * labels, style, data and the last change).
 */
export function describe(elements, { detail = "normal", origin = null, all = null } = {}) {
  const byId = all || new Map(elements.map((e) => [e.id, e]));
  const listed = new Set(elements.map((e) => e.id));
  const lines = [];
  for (const el of elements) {
    if (el.type === "text" && el.containerId && listed.has(el.containerId)) continue;
    if (detail === "ids") { lines.push(`${el.id} ${el.type}${el.link ? `  link=${el.link}` : ""}`); continue; }
    const b = bounds(el);
    const ox = origin ? origin.x : 0, oy = origin ? origin.y : 0;
    const parts = [`${el.id} ${el.type}`, `@${r(b.x - ox)},${r(b.y - oy)} ${r(b.w)}x${r(b.h)}`];
    let label = labelOf(el, byId);
    const tags = [];
    const shown = new Set();
    for (const m of MANIFESTS) {
      const d = m.describe?.(el);
      if (d?.label !== undefined) { label = d.label; shown.add(m.id); }
      if (d?.tag) tags.push(`[${d.tag}]`);
    }
    if (label) parts.push(JSON.stringify(label.length > 200 && detail === "normal" ? label.slice(0, 200) + "…" : label));
    parts.push(...tags);
    if (el.locked) parts.push("[locked]");
    const hidden = invisibleReason(el, label);
    if (hidden) parts.push(`[invisible: ${hidden}]`);
    if (el.frameId) parts.push(`frame=${el.frameId}`);
    if (el.groupIds?.length) parts.push(`groups=${el.groupIds.join(",")}`);
    if (el.type === "arrow") {
      if (el.startBinding?.elementId) parts.push(`from=${el.startBinding.elementId}`);
      if (el.endBinding?.elementId) parts.push(`to=${el.endBinding.elementId}`);
    }
    if (el.link && detail !== "full") parts.push(`link=${el.link}`);
    if (detail === "full") {
      const t = el.type === "text" ? el : byId.get((el.boundElements || []).find((x) => x.type === "text")?.id);
      parts.push(`stroke=${el.strokeColor} bg=${el.backgroundColor} width=${el.strokeWidth} line=${el.strokeStyle} rough=${el.roughness}`);
      if (t) parts.push(`text=${t.strokeColor} font=${FONT_NAMES[t.fontFamily] || t.fontFamily} size=${t.fontSize} align=${t.textAlign}${t.containerId ? `/${t.verticalAlign}` : ""}`);
      if (el.opacity != null && el.opacity !== 100) parts.push(`opacity=${el.opacity}`);
      if (el.link) parts.push(`link=${el.link}`);
      // A plugin's data that is already shown as the label (collapsed text) isn't repeated.
      const data = el.customData && Object.fromEntries(Object.entries(el.customData).filter(([k]) => !shown.has(k)));
      if (data && Object.keys(data).length) parts.push(`data=${JSON.stringify(data)}`);
      parts.push(`changed=${when(Math.max(el.updated || 0, t?.updated || 0) || undefined)}`);
    }
    lines.push(parts.join("  "));
  }
  return lines.join("\n");
}

function intersects(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/**
 * The context sent with each request: selection and in-view elements in full,
 * off-screen content as clusters with counts. Coordinates are relative to the
 * viewport's top-left and rounded.
 */
export function viewContext(map, { viewport, selection = [] }) {
  const els = live(map);
  const sel = new Set(selection);
  const view = viewport && viewport.w > 0 ? viewport : null;
  const inView = [], offView = [];
  for (const el of els) {
    if (sel.has(el.id) || !view || intersects(bounds(el), view)) inView.push(el);
    else offView.push(el);
  }
  const out = [];
  out.push(view ? `Viewport: x=${r(view.x)} y=${r(view.y)} w=${r(view.w)} h=${r(view.h)} (coordinates below are scene coordinates)` : "Viewport: unknown");
  out.push(selection.length ? `Selected: ${selection.join(", ")}` : "Selected: nothing");
  out.push(`In view (${inView.length}):`);
  out.push(describe(inView, { all: map }) || "(empty)");
  if (offView.length) {
    out.push(`Off screen: ${offView.length} elements in ${clusters(offView).length} areas:`);
    for (const c of clusters(offView)) out.push(`  area @${r(c.b.x)},${r(c.b.y)} ${r(c.b.w)}x${r(c.b.h)}: ${c.count} elements${c.frames.length ? `, frames ${c.frames.join(", ")}` : ""}`);
  }
  return out.join("\n");
}

function clusters(els, gap = 400) {
  const list = [];
  for (const el of els) {
    const b = bounds(el);
    const grow = { x: b.x - gap, y: b.y - gap, w: b.w + 2 * gap, h: b.h + 2 * gap };
    let hit = list.find((c) => intersects(c.b, grow));
    if (!hit) { hit = { b, count: 0, frames: [] }; list.push(hit); }
    else hit.b = unionBounds([hit.b, b]);
    hit.count++;
    if (el.type === "frame") hit.frames.push(JSON.stringify(el.name || el.id));
  }
  return list.slice(0, 20);
}

/** A free rectangle of size w x h, right of `near` (or of all content), avoiding everything. */
export function findSpace(map, { w, h, near }, margin = 80) {
  const boxes = live(map).map(bounds);
  const anchor = near || unionBounds(boxes) || { x: 0, y: 0, w: 0, h: 0 };
  const candidates = [];
  for (let i = 0; i < 40; i++) {
    candidates.push({ x: anchor.x + anchor.w + margin + i * 200, y: anchor.y });
    candidates.push({ x: anchor.x, y: anchor.y + anchor.h + margin + i * 200 });
  }
  for (const c of candidates) {
    const box = { x: c.x, y: c.y, w, h };
    const pad = { x: box.x - margin / 2, y: box.y - margin / 2, w: w + margin, h: h + margin };
    if (!boxes.some((b) => intersects(b, pad))) return box;
  }
  return { x: anchor.x + anchor.w + margin, y: anchor.y, w, h };
}

/**
 * Checks done on the server for check_layout: elements nobody can see, and labels that
 * (nearly) fill their box. Limited to a frame or ids like the browser's checks.
 */
export function serverChecks(map, { frameId, ids } = {}) {
  let els = live(map);
  if (frameId) els = els.filter((e) => e.frameId === frameId || e.id === frameId);
  if (ids?.length) { const want = new Set(ids); els = els.filter((e) => want.has(e.id)); }
  const out = [];
  for (const el of els) {
    const label = labelOf(el, map);
    const why = invisibleReason(el, label);
    if (why) out.push(`warning invisible [${el.id}]: ${el.id} (${el.type}) can't be seen (${why}); delete it or give it a colour.`);
    const t = el.type !== "text" && el.type !== "arrow" && map.get((el.boundElements || []).find((b) => b.type === "text")?.id);
    if (t && !t.isDeleted && el.height > 0) {
      const k = el.type === "ellipse" ? 1 / Math.SQRT2 : el.type === "diamond" ? 0.5 : 1;
      const fill = (t.height + 10) / (el.height * k);
      if (fill > 0.9) out.push(`warning tight [${el.id}]: the text fills ${Math.min(100, Math.round(fill * 100))}% of ${el.id}'s height; make the box taller or the text shorter.`);
    }
    if (out.length >= 20) break;
  }
  return out;
}
