// Exporting elements as SVG.
import { exportToSvg } from "@excalidraw/excalidraw";
import { visible } from "./scene.js";

/** The given elements (or a frame) as SVG text, fonts left out to keep it small. */
export async function exportSvg(api, { ids, frame }) {
  const want = new Set(ids);
  const els = visible(api.getSceneElementsIncludingDeleted());
  const exportingFrame = frame ? els.find((e) => e.id === frame && e.type === "frame") || null : null;
  const svg = await exportToSvg({ elements: els.filter((e) => want.has(e.id)), appState: { ...api.getAppState(), exportBackground: true }, files: api.getFiles(), exportingFrame, skipInliningFonts: true });
  return { svg: svg.outerHTML };
}
