// Ops that look at the result: layout problems and screenshots.
import { exportToBlob, getVisibleSceneBounds } from "@excalidraw/excalidraw";
import { layout } from "./diagram.js";
import { bbox } from "./scene.js";

/** Shapes that overlap each other (checkScene covers text, frames and arrows, not this). */
export function overlaps(elements, limit = 15) {
  const shapes = elements.filter((e) => ["rectangle", "ellipse", "diamond", "image"].includes(e.type) || (e.type === "text" && !e.containerId));
  const out = [];
  for (let i = 0; i < shapes.length && out.length < limit; i++) {
    for (let j = i + 1; j < shapes.length && out.length < limit; j++) {
      const a = shapes[i], b = shapes[j];
      if (a.groupIds?.length && a.groupIds.some((g) => b.groupIds?.includes(g))) continue;
      const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
      const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
      if (w > 2 && h > 2) out.push(`warning overlap [${a.id}, ${b.id}]: ${a.id} and ${b.id} overlap by ${Math.round(w)}x${Math.round(h)} px.`);
    }
  }
  return out;
}

export async function check(api, { frameId, ids }) {
  const { checkScene } = await layout();
  let els = api.getSceneElements().slice();
  const res = checkScene(els, { frameId, elementIds: ids, maxIssues: 30 });
  if (frameId) els = els.filter((e) => e.frameId === frameId);
  if (ids?.length) els = els.filter((e) => ids.includes(e.id));
  const issues = (res.issues || []).map((i) => `${i.severity} ${i.type} [${(i.elementIds || i.ids || []).join(", ")}]: ${i.message}`);
  return { issues: [...issues, ...overlaps(els)] };
}

// EXCALIDRAW-INTERNAL: exportToBlob is renamed exportScene after 0.18.1 (upstream #12347).
export async function screenshot(api, { region, frameId }) {
  const appState = api.getAppState();
  let els = api.getSceneElements();
  let r = region;
  let exportingFrame = null;
  if (frameId) {
    exportingFrame = els.find((e) => e.id === frameId && e.type === "frame") || null;
    if (!exportingFrame) throw new Error(`frame ${frameId} not found`);
    r = bbox(exportingFrame);
  }
  if (!r) {
    const [x1, y1, x2, y2] = getVisibleSceneBounds(appState);
    r = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
  }
  if (!exportingFrame) els = els.filter((e) => { const b = bbox(e); return b.x < r.x + r.w && b.x + b.w > r.x && b.y < r.y + r.h && b.y + b.h > r.y; });
  if (!els.length) throw new Error("Nothing to show in that region.");
  const blob = await exportToBlob({ elements: els, appState: { ...appState, exportBackground: true }, files: api.getFiles(), mimeType: "image/png", maxWidthOrHeight: 1600, exportingFrame });
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { base64: btoa(bin), region: r };
}
