// Layer order of elements.
import { chipsOf } from "./links.js";

// EXCALIDRAW-INTERNAL: both functions reorder scene.all and set `index: null`, relying on updateScene to
// re-assign fractional indices for null or out-of-order ones; re-check syncInvalidIndices after an upgrade.

/** Layer order of new elements: frames at the bottom, then the order of the call (each shape's label right above it). */
export function stackInCallOrder(scene, specs) {
  const want = [...specs.filter((s) => s.type === "frame"), ...specs.filter((s) => s.type !== "frame")].map((s) => s.id);
  const mine = new Set(want);
  const labelOf = new Map(scene.all.filter((e) => e.containerId && mine.has(e.containerId) && scene.touched.has(e.id)).map((e) => [e.containerId, e]));
  const moved = new Set([...want.filter((id) => scene.touched.has(id)), ...[...labelOf.values()].map((e) => e.id)]);
  const stack = want.filter((id) => scene.touched.has(id)).flatMap((id) => [scene.byId.get(id), labelOf.get(id)].filter(Boolean));
  scene.all = [...scene.all.filter((e) => !moved.has(e.id)), ...stack];
  for (const el of stack) scene.update(el.id, { index: null });
}

/** Bring an element (with its label, or a frame with its children) to the front or send it to the back. */
export function toLayer(scene, el, layer) {
  const ids = new Set([el.id, ...(el.boundElements || []).filter((b) => b.type === "text").map((b) => b.id)]);
  if (el.type === "frame") for (const e of scene.all) if (e.frameId === el.id) { ids.add(e.id); for (const b of e.boundElements || []) if (b.type === "text") ids.add(b.id); }
  for (const id of [...ids]) for (const chip of chipsOf(scene, id)) ids.add(chip.id);
  const group = scene.all.filter((e) => ids.has(e.id));
  const rest = scene.all.filter((e) => !ids.has(e.id));
  scene.all = layer === "front" ? [...rest, ...group] : [...group, ...rest];
  for (const e of group) scene.update(e.id, { index: null });
}
