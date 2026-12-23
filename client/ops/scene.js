// A working copy of the scene for one op: read, change, then commit to Excalidraw.
// Also the small helpers every op uses (live elements, bounding boxes, ids).
import { newElementWith, CaptureUpdateAction } from "@excalidraw/excalidraw";

export const live = (els) => els.filter((e) => !e.isDeleted);
/** Live elements, without label text whose shape is deleted (Excalidraw doesn't draw it). */
export function visible(els) {
  const byId = new Map(els.map((e) => [e.id, e]));
  return els.filter((e) => !e.isDeleted && !(e.containerId && byId.get(e.containerId)?.isDeleted !== false));
}
export const randomId = () => Math.random().toString(36).slice(2, 12);

export function bbox(el) {
  if ((el.type === "arrow" || el.type === "line") && el.points?.length) {
    const xs = el.points.map((p) => p[0]), ys = el.points.map((p) => p[1]);
    return { x: el.x + Math.min(...xs), y: el.y + Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }
  return { x: el.x, y: el.y, w: el.width, h: el.height };
}
export const summary = (el) => ({ id: el.id, type: el.type, ...bbox(el) });

export class Scene {
  constructor(api) {
    this.api = api;
    this.all = api.getSceneElementsIncludingDeleted().slice();
    this.byId = new Map(this.all.map((e) => [e.id, e]));
    this.touched = new Set();
  }
  get(id) { const e = this.byId.get(id); return e && !e.isDeleted ? e : null; }
  put(el) {
    const old = this.byId.get(el.id);
    // A new element reusing a deleted one's id must outrank the tombstone, or every
    // other copy of the scene (the server, other tabs) keeps it deleted.
    if (old && old !== el && el.version <= old.version) el = { ...el, version: old.version + 1 };
    if (old) this.all[this.all.findIndex((e) => e.id === el.id)] = el;
    else this.all.push(el);
    this.byId.set(el.id, el);
    this.touched.add(el.id);
  }
  update(id, fields) {
    const el = this.byId.get(id);
    if (!el) return null;
    const next = newElementWith(el, fields);
    this.put(next);
    return next;
  }
  boundText(el) {
    const b = (el.boundElements || []).find((x) => x.type === "text");
    return b ? this.get(b.id) : null;
  }
  commit(captureUpdate = CaptureUpdateAction.NEVER) {
    this.api.updateScene({ elements: this.all, captureUpdate });
    // Read back: Excalidraw assigns fractional indices and normalizes on commit.
    const after = new Map(this.api.getSceneElementsIncludingDeleted().map((e) => [e.id, e]));
    return [...this.touched].map((id) => after.get(id)).filter(Boolean);
  }
}
