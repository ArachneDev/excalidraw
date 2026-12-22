// Placeholders for background lookups, and filling them in.
import { add } from "./edit.js";
import { Scene } from "./scene.js";
import { setText } from "./text.js";

export function placeholder(api, args) {
  if (args.elementId) {
    const scene = new Scene(api);
    const el = scene.get(args.elementId);
    if (!el) throw new Error(`element ${args.elementId} not found`);
    setText(scene, el, args.text);
    scene.update(el.id, { customData: { ...(el.customData || {}), lookupJob: args.jobId }, strokeStyle: "dashed" });
    return { id: el.id, elements: scene.commit() };
  }
  const id = `ph-${args.jobId}`;
  const res = add(api, { elements: [{ id, type: "rectangle", x: args.x, y: args.y, width: args.w || 260, height: args.h || 100, label: args.text, strokeStyle: "dashed", strokeColor: "#868e96", frame: args.frame }] });
  if (res.errors.length) throw new Error(res.errors.join("; "));
  const scene = new Scene(api);
  scene.update(id, { customData: { by: "claude", lookupJob: args.jobId } });
  return { id, elements: [...res.elements.filter((e) => e.id !== id), ...scene.commit()] };
}

export function fill(api, { id, text, source, failed }) {
  const scene = new Scene(api);
  const el = scene.get(id);
  if (!el) throw new Error(`placeholder ${id} is gone`);
  setText(scene, el, text);
  const cur = scene.byId.get(id);
  const color = failed ? "#e03131" : "#1e1e1e";
  scene.update(id, { strokeStyle: "solid", strokeColor: color, customData: { ...(cur.customData || {}), lookupJob: undefined, ...(source ? { source } : {}) } });
  const label = scene.boundText(cur);
  if (label) scene.update(label.id, { strokeColor: color });
  return { id, elements: scene.commit() };
}
