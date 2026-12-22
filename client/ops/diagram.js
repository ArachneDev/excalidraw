// Diagrams laid out for Claude: node/edge specs and Mermaid, via @excalidraw/cli's layout module.
import { restoreElements } from "@excalidraw/excalidraw";
import { Scene, bbox, summary } from "./scene.js";

let layoutModule = null;
export const layout = () => (layoutModule ??= import("@excalidraw/cli/dist/layout.js"));

// EXCALIDRAW-INTERNAL: @excalidraw/cli bundles its own newer Excalidraw; check its output still restores.
/** Make elements from the CLI's layout module fit Excalidraw 0.18.1, then place them. */
export function normalizeLayout(elements, { origin, frame, source }) {
  const fixed = elements.map((e) => {
    const o = { ...e };
    if (o.type === "stickynote") o.type = "rectangle";
    for (const k of ["startBinding", "endBinding"]) {
      if (o[k]) o[k] = { elementId: o[k].elementId, focus: typeof o[k].focus === "number" ? o[k].focus : 0, gap: typeof o[k].gap === "number" ? o[k].gap : 6, ...(o[k].fixedPoint ? { fixedPoint: o[k].fixedPoint } : {}) };
    }
    o.customData = { ...(o.customData || {}), by: "claude", ...(source ? { source } : {}) };
    return o;
  });
  const restored = restoreElements(fixed, null, { refreshDimensions: true, repairBindings: true });
  const boxes = restored.filter((e) => !e.isDeleted).map(bbox);
  const minX = Math.min(...boxes.map((b) => b.x)), minY = Math.min(...boxes.map((b) => b.y));
  const dx = origin.x - minX, dy = origin.y - minY;
  return restored.map((e) => ({ ...e, x: e.x + dx, y: e.y + dy, frameId: frame ?? e.frameId ?? null }));
}

export async function placeLayout(api, res, args) {
  if (res.error) throw new Error(res.error);
  if (res.files && Object.keys(res.files).length) api.addFiles(Object.values(res.files));
  const scene = new Scene(api);
  if (args.frame && !scene.get(args.frame)) throw new Error(`frame ${args.frame} not found`);
  const els = normalizeLayout(res.elements, args);
  for (const el of els) {
    if (scene.byId.has(el.id)) throw new Error(`id ${el.id} already exists`);
    scene.put(el);
  }
  const touched = scene.commit();
  const issues = (res.layoutIssues || res.warnings || []).map((i) => i.message || String(i)).slice(0, 10);
  return { created: touched.filter((e) => !e.containerId).map(summary), issues, elements: touched };
}

export async function diagram(api, args) {
  const { convertDiagramSpec } = await layout();
  const spec = { nodes: args.nodes, edges: args.edges || [], groups: args.groups, title: args.title, direction: args.direction };
  return placeLayout(api, await convertDiagramSpec(spec, {}), args);
}

export async function mermaid(api, args) {
  const { convertMermaidDiagram } = await layout();
  return placeLayout(api, await convertMermaidDiagram(args.code, {}), args);
}
