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

export function live(map) {
  return [...map.values()].filter((e) => !e.isDeleted);
}

function labelOf(el, byId) {
  if (el.type === "text") return el.text;
  const bound = (el.boundElements || []).find((b) => b.type === "text");
  const t = bound && byId.get(bound.id);
  return t && !t.isDeleted ? t.text : el.name || "";
}

/** One line per element; bound text is folded into its container's line. */
export function describe(elements, { detail = "normal", origin = null } = {}) {
  const byId = new Map(elements.map((e) => [e.id, e]));
  const lines = [];
  for (const el of elements) {
    if (el.type === "text" && el.containerId && byId.has(el.containerId)) continue;
    const b = bounds(el);
    const ox = origin ? origin.x : 0, oy = origin ? origin.y : 0;
    const parts = [`${el.id} ${el.type}`, `@${r(b.x - ox)},${r(b.y - oy)} ${r(b.w)}x${r(b.h)}`];
    let label = labelOf(el, byId);
    const tags = [];
    for (const m of MANIFESTS) {
      const d = m.describe?.(el);
      if (d?.label !== undefined) label = d.label;
      if (d?.tag) tags.push(`[${d.tag}]`);
    }
    if (label) parts.push(JSON.stringify(label.length > 200 && detail !== "full" ? label.slice(0, 200) + "…" : label));
    parts.push(...tags);
    if (el.frameId) parts.push(`frame=${el.frameId}`);
    if (el.groupIds?.length) parts.push(`groups=${el.groupIds.join(",")}`);
    if (el.type === "arrow") {
      if (el.startBinding?.elementId) parts.push(`from=${el.startBinding.elementId}`);
      if (el.endBinding?.elementId) parts.push(`to=${el.endBinding.elementId}`);
    }
    if (detail === "full") {
      parts.push(`stroke=${el.strokeColor} bg=${el.backgroundColor}`);
      if (el.link) parts.push(`link=${el.link}`);
      if (el.customData) parts.push(`data=${JSON.stringify(el.customData)}`);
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
  out.push(describe(inView) || "(empty)");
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
