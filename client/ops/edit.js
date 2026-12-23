// Ops that add, change and delete elements.
import { addArrow, convertOne, setFrame } from "./elements.js";
import { rerouteArrows } from "./geometry.js";
import { helpers, plugins } from "./plugins.js";
import { Scene, bbox, live, randomId, summary } from "./scene.js";
import { refitLabel, setText } from "./text.js";

export function add(api, { elements }) {
  const scene = new Scene(api);
  const created = [], errors = [];
  // Frames and shapes first, then arrows, so arrows can bind to shapes from the same call.
  const order = [...elements].sort((a, b) => (a.type === "frame" ? -1 : 0) - (b.type === "frame" ? -1 : 0) || (a.type === "arrow" || a.type === "line" ? 1 : 0) - (b.type === "arrow" || b.type === "line" ? 1 : 0));
  for (const s of order) {
    try {
      if (scene.byId.has(s.id) && !scene.byId.get(s.id).isDeleted) throw new Error(`id ${s.id} already exists on the canvas; pick another id`);
      const els = s.type === "arrow" || s.type === "line" ? addArrow(scene, s) : convertOne(s);
      if (s.type !== "arrow" && s.type !== "line") {
        for (const el of els) scene.put(el);
        const label = els.find((e) => e.type === "text" && e.containerId === s.id);
        if (label) refitLabel(scene, s.id, label.id);
      }
      setFrame(scene, scene.byId.get(s.id), s.frame);
      created.push(s.id);
      if (s.links?.length) created.push(...linkChips(scene, scene.byId.get(s.id), s.links, s.frame));
    } catch (err) {
      errors.push(err.message);
    }
  }
  stackInCallOrder(scene, elements);
  const touched = scene.commit();
  const byId = new Map(touched.map((e) => [e.id, e]));
  return { created: created.map((id) => byId.get(id)).filter(Boolean).map(summary), errors, elements: touched };
}

/** Layer order of new elements: frames at the bottom, then the order of the call (each shape's label right above it). */
function stackInCallOrder(scene, specs) {
  const want = [...specs.filter((s) => s.type === "frame"), ...specs.filter((s) => s.type !== "frame")].map((s) => s.id);
  const mine = new Set(want);
  const labelOf = new Map(scene.all.filter((e) => e.containerId && mine.has(e.containerId) && scene.touched.has(e.id)).map((e) => [e.containerId, e]));
  const moved = new Set([...want.filter((id) => scene.touched.has(id)), ...[...labelOf.values()].map((e) => e.id)]);
  const stack = want.filter((id) => scene.touched.has(id)).flatMap((id) => [scene.byId.get(id), labelOf.get(id)].filter(Boolean));
  scene.all = [...scene.all.filter((e) => !moved.has(e.id)), ...stack];
  for (const el of stack) scene.update(el.id, { index: null });
}

export function update(api, { changes }) {
  const scene = new Scene(api);
  const updated = [], errors = [];
  const moved = new Set();
  for (const c of changes) {
    const el = scene.get(c.id);
    if (!el) { errors.push(`${c.id}: not found`); continue; }
    const f = {};
    for (const k of ["strokeColor", "backgroundColor", "strokeStyle", "strokeWidth", "roughness", "opacity", "locked"]) if (c[k] !== undefined) f[k] = c[k];
    if (c.backgroundColor && c.backgroundColor !== "transparent") f.fillStyle = el.fillStyle || "solid";
    if (c.width) f.width = c.width;
    if (c.height) f.height = c.height;
    if (c.link !== undefined) f.link = c.link;
    if (c.name !== undefined) {
      if (el.type === "frame") f.name = c.name;
      else errors.push(`${c.id}: only frames have a name; use text for a label`);
    }
    if (c.source) f.customData = { ...(el.customData || {}), source: c.source };
    const dx = c.x != null ? c.x - el.x : 0, dy = c.y != null ? c.y - el.y : 0;
    if (dx || dy) { f.x = el.x + dx; f.y = el.y + dy; }
    if (Object.keys(f).length) scene.update(el.id, f);
    if (dx || dy || c.width || c.height) {
      moved.add(el.id);
      const t = scene.boundText(el);
      if (t) scene.update(t.id, { x: t.x + dx, y: t.y + dy });
      if (el.type === "frame") for (const child of live(scene.all)) if (child.frameId === el.id) { scene.update(child.id, { x: child.x + dx, y: child.y + dy }); moved.add(child.id); }
    }
    if (c.textColor) {
      const t = el.type === "text" ? el : scene.boundText(el);
      if (t) scene.update(t.id, { strokeColor: c.textColor });
      else errors.push(`${c.id}: has no text to colour`);
    }
    const fmt = { fontSize: c.fontSize, fontFamily: c.fontFamily, textAlign: c.textAlign, verticalAlign: c.verticalAlign };
    if (c.text !== undefined || Object.values(fmt).some((v) => v !== undefined)) {
      // Plugins may hold a different view of the text (a collapsed box): let them step aside.
      const restore = plugins.map((p) => p.beforeTextEdit?.(helpers, scene, el.id)).filter(Boolean);
      if (c.text !== undefined) setText(scene, scene.byId.get(el.id), c.text, fmt);
      else {
        const cur = scene.byId.get(el.id);
        const t = cur.type === "text" ? cur : scene.boundText(cur);
        if (t) setText(scene, cur, t.originalText ?? t.text, fmt);
      }
      for (const done of restore) done();
    }
    if (c.frame !== undefined) {
      if (c.frame === null) scene.update(el.id, { frameId: null });
      else setFrame(scene, scene.byId.get(el.id), c.frame);
    }
    if (c.links) linkChips(scene, scene.byId.get(el.id), c.links, scene.byId.get(el.id).frameId);
    if (c.layer) toLayer(scene, scene.byId.get(el.id), c.layer);
    updated.push(el.id);
  }
  rerouteArrows(scene, moved);
  const touched = scene.commit();
  // A label change touches only the label's text element, not the shape: count the shape.
  const byId = new Map(api.getSceneElements().map((e) => [e.id, e]));
  return { updated: updated.map((id) => byId.get(id)).filter(Boolean).map(summary), errors, elements: touched };
}

export function del(api, { ids }) {
  const scene = new Scene(api);
  const deleted = [], missing = [];
  for (const id of ids) {
    const el = scene.get(id);
    if (!el) { missing.push(id); continue; }
    scene.update(id, { isDeleted: true });
    const t = scene.boundText(el);
    if (t) scene.update(t.id, { isDeleted: true });
    deleted.push(id);
  }
  return { deleted, missing, elements: scene.commit() };
}

/** Bring an element (with its label, or a frame with its children) to the front or send it to the back. */
function toLayer(scene, el, layer) {
  const ids = new Set([el.id, ...(el.boundElements || []).filter((b) => b.type === "text").map((b) => b.id)]);
  if (el.type === "frame") for (const e of scene.all) if (e.frameId === el.id) { ids.add(e.id); for (const b of e.boundElements || []) if (b.type === "text") ids.add(b.id); }
  const group = scene.all.filter((e) => ids.has(e.id));
  const rest = scene.all.filter((e) => !ids.has(e.id));
  scene.all = layer === "front" ? [...rest, ...group] : [...group, ...rest];
  for (const e of group) scene.update(e.id, { index: null });
}

/**
 * An element holds one link; more become small linked text chips in rows under it.
 * Ids are <id>-link-1, -2, …; new chips replace the old ones (an empty list removes them).
 * The chips share an inner group with the element and every group it is already in,
 * so they move with it and no extra group wraps a grouped card.
 */
function linkChips(scene, el, links, frame) {
  const prefix = `${el.id}-link-`;
  const old = scene.all.filter((e) => !e.isDeleted && e.id.startsWith(prefix) && /^\d+$/.test(e.id.slice(prefix.length)));
  const oldGroup = old[0]?.groupIds?.[0];
  for (const c of old) scene.update(c.id, { isDeleted: true });
  const members = [el.id, ...(el.boundElements || []).filter((x) => x.type === "text").map((x) => x.id)];
  const outer = (el.groupIds || []).filter((g) => g !== oldGroup);
  if (!links.length) {
    for (const id of members) { const cur = scene.byId.get(id); if (cur && oldGroup) scene.update(id, { groupIds: (cur.groupIds || []).filter((g) => g !== oldGroup) }); }
    return [];
  }
  const gid = oldGroup || randomId();
  const b = bbox(el), gap = 8, maxW = Math.max(b.w, 240);
  let x = b.x, y = b.y + b.h + gap, rowH = 0;
  const ids = [];
  links.forEach((l, i) => {
    let host = l.url;
    try { host = new URL(l.url).host.replace(/^www\./, ""); } catch { /* not a URL: show as given */ }
    const id = `${prefix}${i + 1}`;
    const [chip] = convertOne({ id, type: "text", x, y, text: `↗ ${l.label || host}`, fontSize: 14, fontFamily: "sans", strokeColor: "#1971c2", link: l.url });
    if (x > b.x && x + chip.width > b.x + maxW) { x = b.x; y += rowH + 4; rowH = 0; }
    scene.put({ ...chip, x, y, groupIds: [gid, ...outer] });
    if (frame) setFrame(scene, scene.byId.get(id), frame);
    x += chip.width + gap; rowH = Math.max(rowH, chip.height);
    ids.push(id);
  });
  if (!oldGroup) for (const id of members) { const cur = scene.byId.get(id); if (cur) scene.update(id, { groupIds: [gid, ...(cur.groupIds || [])] }); }
  return ids;
}
