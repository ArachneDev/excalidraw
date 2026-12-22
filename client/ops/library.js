// Placing a copy of a library item with fresh ids.
import { restoreElements } from "@excalidraw/excalidraw";
import { setFrame } from "./elements.js";
import { Scene, bbox, randomId, summary } from "./scene.js";

/** Insert a library item's elements at x, y with fresh ids (prefix-1, prefix-2, …). */
export function insertLibrary(api, { elements, x, y, frame, prefix = "lib" }) {
  const scene = new Scene(api);
  const src = (elements || []).filter((e) => !e.isDeleted);
  if (!src.length) throw new Error("that library item has no elements");
  const boxes = src.map(bbox);
  const minX = Math.min(...boxes.map((b) => b.x)), minY = Math.min(...boxes.map((b) => b.y));
  const ids = new Map();
  let n = 0;
  for (const e of src) {
    let id;
    do id = `${prefix}-${++n}`; while (scene.byId.has(id));
    ids.set(e.id, id);
  }
  const groups = new Map();
  const group = (g) => { if (!groups.has(g)) groups.set(g, randomId()); return groups.get(g); };
  const remapBinding = (b) => (b && ids.has(b.elementId) ? { ...b, elementId: ids.get(b.elementId) } : null);
  const copies = src.map((e) => ({
    ...e,
    id: ids.get(e.id),
    x: e.x - minX + x,
    y: e.y - minY + y,
    groupIds: (e.groupIds || []).map(group),
    containerId: e.containerId ? ids.get(e.containerId) ?? null : null,
    boundElements: e.boundElements ? e.boundElements.filter((b) => ids.has(b.id)).map((b) => ({ ...b, id: ids.get(b.id) })) : null,
    startBinding: remapBinding(e.startBinding),
    endBinding: remapBinding(e.endBinding),
    frameId: e.frameId && ids.has(e.frameId) ? ids.get(e.frameId) : null,
    index: null,
    version: 1,
    versionNonce: Math.floor(Math.random() * 2 ** 31),
    seed: Math.floor(Math.random() * 2 ** 31),
    updated: Date.now(),
    isDeleted: false,
    customData: { ...(e.customData || {}), by: "claude" },
  }));
  for (const el of restoreElements(copies, null, { repairBindings: true })) scene.put(el);
  const fresh = new Set(ids.values());
  if (frame) for (const id of fresh) { const el = scene.byId.get(id); if (!el.frameId && !el.containerId) setFrame(scene, el, frame); }
  const touched = scene.commit();
  const created = touched.filter((e) => fresh.has(e.id));
  return { created: created.map(summary), elements: touched };
}
