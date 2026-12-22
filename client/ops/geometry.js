// Arrows between shapes: where they leave a box, and re-routing after a move.
import { bbox, live } from "./scene.js";

/** Where a line from the centre of `a` towards point p leaves a's box. */
export function edgePoint(a, px, py) {
  const cx = a.x + a.w / 2, cy = a.y + a.h / 2;
  const dx = px - cx, dy = py - cy;
  if (!dx && !dy) return [cx, cy];
  const sx = a.w / 2 / Math.abs(dx || 1e-9), sy = a.h / 2 / Math.abs(dy || 1e-9);
  const s = Math.min(sx, sy);
  return [cx + dx * s, cy + dy * s];
}

export function arrowBetween(a, b, gap = 6) {
  const [x1, y1] = edgePoint(a, b.x + b.w / 2, b.y + b.h / 2);
  const [x2, y2] = edgePoint(b, a.x + a.w / 2, a.y + a.h / 2);
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
  const sx = x1 + ux * gap, sy = y1 + uy * gap, ex = x2 - ux * gap, ey = y2 - uy * gap;
  return { x: sx, y: sy, points: [[0, 0], [ex - sx, ey - sy]], width: Math.abs(ex - sx), height: Math.abs(ey - sy) };
}

/** Re-route straight arrows bound to any of the moved elements. */
export function rerouteArrows(scene, movedIds) {
  for (const el of live(scene.all)) {
    if (el.type !== "arrow" || el.elbowed) continue;
    const s = el.startBinding?.elementId, e = el.endBinding?.elementId;
    if (!movedIds.has(s) && !movedIds.has(e)) continue;
    const a = s && scene.get(s), b = e && scene.get(e);
    if (a && b) {
      const g = arrowBetween(bbox(a), bbox(b));
      scene.update(el.id, g);
      const label = scene.boundText(el);
      if (label) scene.update(label.id, { x: g.x + g.points[1][0] / 2 - label.width / 2, y: g.y + g.points[1][1] / 2 - label.height / 2 });
    }
  }
}
