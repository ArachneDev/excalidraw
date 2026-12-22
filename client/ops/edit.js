// Ops that add, change and delete elements.
import { addArrow, convertOne, setFrame } from "./elements.js";
import { rerouteArrows } from "./geometry.js";
import { helpers, plugins } from "./plugins.js";
import { Scene, live, summary } from "./scene.js";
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
    } catch (err) {
      errors.push(err.message);
    }
  }
  const touched = scene.commit();
  const byId = new Map(touched.map((e) => [e.id, e]));
  return { created: created.map((id) => byId.get(id)).filter(Boolean).map(summary), errors, elements: touched };
}

export function update(api, { changes }) {
  const scene = new Scene(api);
  const updated = [], errors = [];
  const moved = new Set();
  for (const c of changes) {
    const el = scene.get(c.id);
    if (!el) { errors.push(`${c.id}: not found`); continue; }
    const f = {};
    for (const k of ["strokeColor", "backgroundColor", "strokeStyle"]) if (c[k] !== undefined) f[k] = c[k];
    if (c.backgroundColor && c.backgroundColor !== "transparent") f.fillStyle = el.fillStyle || "solid";
    if (c.width) f.width = c.width;
    if (c.height) f.height = c.height;
    if (c.link !== undefined) f.link = c.link;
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
    if (c.text !== undefined || c.fontSize) {
      // Plugins may hold a different view of the text (a collapsed box): let them step aside.
      const restore = plugins.map((p) => p.beforeTextEdit?.(helpers, scene, el.id)).filter(Boolean);
      if (c.text !== undefined) setText(scene, scene.byId.get(el.id), c.text, c.fontSize);
      else {
        const cur = scene.byId.get(el.id);
        const t = cur.type === "text" ? cur : scene.boundText(cur);
        if (t) setText(scene, cur, t.originalText ?? t.text, c.fontSize);
      }
      for (const done of restore) done();
    }
    if (c.frame !== undefined) {
      if (c.frame === null) scene.update(el.id, { frameId: null });
      else setFrame(scene, scene.byId.get(el.id), c.frame);
    }
    updated.push(el.id);
  }
  rerouteArrows(scene, moved);
  const touched = scene.commit();
  const byId = new Map(touched.map((e) => [e.id, e]));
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
