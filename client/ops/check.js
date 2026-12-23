// Ops that look at the result: layout problems and screenshots.
import { exportToBlob, exportToCanvas, exportToSvg, getCommonBounds, getVisibleSceneBounds } from "@excalidraw/excalidraw";
import { layout } from "./diagram.js";
import { bbox, visible } from "./scene.js";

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
  let els = visible(api.getSceneElementsIncludingDeleted());
  const res = checkScene(els, { frameId, elementIds: ids, maxIssues: 30 });
  if (frameId) els = els.filter((e) => e.frameId === frameId);
  if (ids?.length) els = els.filter((e) => ids.includes(e.id));
  const issues = (res.issues || []).map((i) => `${i.severity} ${i.type} [${(i.elementIds || i.ids || []).join(", ")}]: ${i.message}`);
  return { issues: [...issues, ...overlaps(els)] };
}

// EXCALIDRAW-INTERNAL: exportToBlob/exportToCanvas are renamed exportScene after 0.18.1 (upstream #12347);
// the crop assumes exportToCanvas draws getCommonBounds of the elements from its top-left with exportPadding 0.
export async function screenshot(api, { region, frameId }) {
  const appState = { ...api.getAppState(), exportBackground: true };
  let els = visible(api.getSceneElementsIncludingDeleted());
  const files = api.getFiles();
  if (frameId) {
    const exportingFrame = els.find((e) => e.id === frameId && e.type === "frame");
    if (!exportingFrame) throw new Error(`frame ${frameId} not found`);
    const blob = await exportToBlob({ elements: els, appState, files, mimeType: "image/png", maxWidthOrHeight: 1600, exportingFrame });
    return { base64: await toBase64(blob), region: bbox(exportingFrame) };
  }
  let r = region;
  if (!r) {
    const [x1, y1, x2, y2] = getVisibleSceneBounds(api.getAppState());
    r = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
  }
  const touches = (e) => { const b = bbox(e); return b.x < r.x + r.w && b.x + b.w > r.x && b.y < r.y + r.h && b.y + b.h > r.y; };
  const inside = new Set(els.filter(touches).map((e) => e.id));
  // A box cut by the edge keeps its label, even where the label itself lies outside.
  els = els.filter((e) => inside.has(e.id) || (e.containerId && inside.has(e.containerId)));
  if (!els.length) throw new Error("Nothing to show in that region.");
  // Draw what touches the region, then cut out the region itself, so a long text or a
  // big frame that only crosses it doesn't shrink everything else.
  const [minX, minY, maxX, maxY] = getCommonBounds(els);
  const longest = Math.max(maxX - minX, maxY - minY);
  const full = await exportToCanvas({ elements: els, appState: { ...appState, exportScale: 1 }, files, exportPadding: 0, maxWidthOrHeight: Math.min(longest, 8000) });
  const scale = full.width / (maxX - minX || 1);
  const x1 = Math.max(r.x, minX), y1 = Math.max(r.y, minY), x2 = Math.min(r.x + r.w, maxX), y2 = Math.min(r.y + r.h, maxY);
  const shown = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
  const out = Math.min(1, 1600 / Math.max(shown.w * scale, shown.h * scale, 1));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(shown.w * scale * out));
  canvas.height = Math.max(1, Math.round(shown.h * scale * out));
  canvas.getContext("2d").drawImage(full, (x1 - minX) * scale, (y1 - minY) * scale, shown.w * scale, shown.h * scale, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((ok) => canvas.toBlob(ok, "image/png"));
  return { base64: await toBase64(blob), region: shown };
}

async function toBase64(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** The given elements (or a frame) as SVG text, fonts left out to keep it small. */
export async function exportSvg(api, { ids, frame }) {
  const want = new Set(ids);
  const els = visible(api.getSceneElementsIncludingDeleted());
  const exportingFrame = frame ? els.find((e) => e.id === frame && e.type === "frame") || null : null;
  const svg = await exportToSvg({ elements: els.filter((e) => want.has(e.id)), appState: { ...api.getAppState(), exportBackground: true }, files: api.getFiles(), exportingFrame, skipInliningFonts: true });
  return { svg: svg.outerHTML };
}
