// Layout checks done on the server: elements nobody can see, labels with little spare
// room. The checks that measure text or geometry run in the tab (client/ops/check.js).
import { live, labelOf, invisibleReason } from "./scene.js";

/**
 * Checks done on the server for check_layout: elements nobody can see, and labels with
 * under 12 px to spare in their box's height. Limited to a frame or ids like the browser's checks.
 */
export function layoutChecks(map, { frameId, ids } = {}) {
  let els = live(map);
  if (frameId) els = els.filter((e) => e.frameId === frameId || e.id === frameId);
  if (ids?.length) { const want = new Set(ids); els = els.filter((e) => want.has(e.id)); }
  const out = [];
  for (const el of els) {
    const label = labelOf(el, map);
    const why = invisibleReason(el, label);
    if (why) out.push(`warning invisible [${el.id}]: ${el.id} (${el.type}) can't be seen (${why}); delete it or give it a colour.`);
    const t = el.type !== "text" && el.type !== "arrow" && map.get((el.boundElements || []).find((b) => b.type === "text")?.id);
    if (t && !t.isDeleted && el.height > 0) {
      // EXCALIDRAW-INTERNAL: mirrors Excalidraw's bound-text inner box (as client/ops/text.js does).
      const k = el.type === "ellipse" ? 1 / Math.SQRT2 : el.type === "diamond" ? 0.5 : 1;
      // Auto-sized boxes leave about 20 px spare, whatever the number of lines.
      const spare = el.height * k - t.height;
      if (spare < 12) out.push(`warning tight [${el.id}]: only ${Math.max(0, Math.round(spare))} px spare around the text in ${el.id}'s height; make the box taller or the text shorter.`);
    }
    if (out.length >= 20) break;
  }
  return out;
}
