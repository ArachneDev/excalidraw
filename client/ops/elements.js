// Turning Claude's element descriptions into Excalidraw elements: shapes, frames, arrows.
import { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import { arrowBetween } from "./geometry.js";
import { bbox } from "./scene.js";
import { fontId } from "./text.js";

export function style(s) {
  const o = {};
  for (const k of ["strokeColor", "backgroundColor", "fillStyle", "strokeStyle", "strokeWidth", "roughness", "opacity"]) if (s[k] !== undefined) o[k] = s[k];
  if (s.backgroundColor && s.backgroundColor !== "transparent" && !s.fillStyle) o.fillStyle = "solid";
  return o;
}

export function extra(s) {
  const o = {};
  if (s.link) o.link = s.link;
  if (s.locked) o.locked = true;
  o.customData = { by: "claude", ...(s.source ? { source: s.source } : {}) };
  return o;
}

const font = (s) => (s.fontFamily ? { fontFamily: fontId(s.fontFamily) } : {});
/** A label skeleton: its own text colour (Excalidraw defaults it to the shape's stroke), font and alignment. */
const labelOf = (s, size) => ({
  text: s.label, fontSize: s.fontSize ?? size, ...font(s),
  ...(s.textAlign ? { textAlign: s.textAlign } : {}), ...(s.verticalAlign ? { verticalAlign: s.verticalAlign } : {}),
  ...(s.textColor ? { strokeColor: s.textColor } : {}),
});

/** Convert one shape/text/frame skeleton; returns the created elements (container + bound text). */
export function convertOne(s) {
  const base = { id: s.id, x: s.x ?? 0, y: s.y ?? 0, ...style(s), ...extra(s) };
  let sk;
  if (s.type === "text") {
    sk = { ...base, type: "text", text: s.text ?? s.label ?? "", fontSize: s.fontSize ?? 16, textAlign: s.textAlign, ...font(s), ...(s.textColor ? { strokeColor: s.textColor } : {}) };
  } else if (s.type === "frame") {
    // EXCALIDRAW-INTERNAL: frames from skeletons; check whether convert still ignores width/height.
    // A frame is converted from a rectangle of the same box, then retyped; the 0.18.1
    // skeleton sizes frames from their children only.
    const [rect] = convertToExcalidrawElements([{ ...base, type: "rectangle", width: s.width ?? 800, height: s.height ?? 600 }], { regenerateIds: false });
    return [{ ...rect, type: "frame", name: s.name ?? s.label ?? null, backgroundColor: "transparent", roundness: null, strokeColor: "#bbb", strokeWidth: 2 }];
  } else {
    if (s.width == null || s.height == null) throw new Error(`${s.id}: ${s.type} needs width and height`);
    sk = { ...base, type: s.type, width: s.width, height: s.height, roundness: s.type === "rectangle" ? { type: 3 } : null };
    if (s.label) sk.label = labelOf(s, 16);
  }
  return convertToExcalidrawElements([sk], { regenerateIds: false });
}

export function setFrame(scene, el, frameId) {
  if (!frameId) return;
  const frame = scene.get(frameId);
  if (!frame || frame.type !== "frame") throw new Error(`${el.id}: frame ${frameId} not found`);
  scene.update(el.id, { frameId });
  const t = scene.boundText(scene.byId.get(el.id));
  if (t) scene.update(t.id, { frameId });
}

export function addArrow(scene, s) {
  const from = s.start && scene.get(s.start), to = s.end && scene.get(s.end);
  if (s.start && !from) throw new Error(`${s.id}: start element ${s.start} not found`);
  if (s.end && !to) throw new Error(`${s.id}: end element ${s.end} not found`);
  let geom;
  if (from && to) geom = arrowBetween(bbox(from), bbox(to));
  else if (s.points && s.x != null && s.y != null) geom = { x: s.x, y: s.y, points: s.points };
  else throw new Error(`${s.id}: an ${s.type} needs start and end ids, or x, y and points`);
  const sk = { ...geom, id: s.id, type: s.type, ...style(s), ...extra(s), endArrowhead: s.type === "arrow" ? "arrow" : null };
  if (s.label) sk.label = labelOf(s, 14);
  const els = convertToExcalidrawElements([sk], { regenerateIds: false });
  for (const el of els) scene.put(el);
  const arrow = scene.byId.get(s.id);
  // An arrow between two shapes in the same frame belongs to that frame.
  const frameId = s.frame ? null : from && to && from.frameId && from.frameId === to.frameId ? from.frameId : null;
  if (frameId) for (const el of els) scene.update(el.id, { frameId });
  const bind = (target) => ({ elementId: target.id, focus: 0, gap: 6 });
  scene.update(arrow.id, { startBinding: from ? bind(from) : null, endBinding: to ? bind(to) : null });
  for (const t of [from, to].filter(Boolean)) {
    const cur = scene.byId.get(t.id);
    if (!(cur.boundElements || []).some((b) => b.id === arrow.id)) scene.update(t.id, { boundElements: [...(cur.boundElements || []), { id: arrow.id, type: "arrow" }] });
  }
  return els;
}
