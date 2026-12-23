// Ops that tidy elements: rows, columns, grids, alignment, groups.
import { update } from "./edit.js";
import { Scene, bbox, live, randomId } from "./scene.js";

export function arrange(api, { ids, layout: kind, gap = 40, columns }) {
  const scene = new Scene(api);
  const els = ids.map((id) => scene.get(id)).filter(Boolean);
  if (els.length < 2) throw new Error("arrange needs at least two existing elements");
  const boxes = els.map((e) => ({ id: e.id, ...bbox(e) }));
  const minX = Math.min(...boxes.map((b) => b.x)), minY = Math.min(...boxes.map((b) => b.y));
  const maxX = Math.max(...boxes.map((b) => b.x + b.w)), maxY = Math.max(...boxes.map((b) => b.y + b.h));
  const changes = [];
  if (kind === "row" || kind === "column" || kind === "grid") {
    const cols = kind === "row" ? boxes.length : kind === "column" ? 1 : columns || Math.ceil(Math.sqrt(boxes.length));
    const colW = Math.max(...boxes.map((b) => b.w)), rowH = Math.max(...boxes.map((b) => b.h));
    let x = minX, y = minY;
    boxes.forEach((b, i) => {
      if (kind === "row") { changes.push({ id: b.id, x, y: minY }); x += b.w + gap; }
      else if (kind === "column") { changes.push({ id: b.id, x: minX, y }); y += b.h + gap; }
      else changes.push({ id: b.id, x: minX + (i % cols) * (colW + gap), y: minY + Math.floor(i / cols) * (rowH + gap) });
    });
  } else if (kind === "align-left") boxes.forEach((b) => changes.push({ id: b.id, x: minX }));
  else if (kind === "align-top") boxes.forEach((b) => changes.push({ id: b.id, y: minY }));
  else if (kind === "align-center-x") { const cx = (minX + maxX) / 2; boxes.forEach((b) => changes.push({ id: b.id, x: cx - b.w / 2 })); }
  else if (kind === "align-center-y") { const cy = (minY + maxY) / 2; boxes.forEach((b) => changes.push({ id: b.id, y: cy - b.h / 2 })); }
  else if (kind === "distribute-x" || kind === "distribute-y") {
    const horiz = kind === "distribute-x";
    const sorted = [...boxes].sort((a, b) => (horiz ? a.x - b.x : a.y - b.y));
    const total = sorted.reduce((s, b) => s + (horiz ? b.w : b.h), 0);
    const span = horiz ? maxX - minX : maxY - minY;
    const space = (span - total) / (sorted.length - 1);
    let pos = horiz ? minX : minY;
    for (const b of sorted) { changes.push(horiz ? { id: b.id, x: pos } : { id: b.id, y: pos }); pos += (horiz ? b.w : b.h) + space; }
  }
  return update(api, { changes });
}

export function group(api, { ids, groups, ungroup, addTo }) {
  const scene = new Scene(api);
  if (addTo) return joinGroup(scene, ids || [], addTo);
  const sets = groups?.length ? groups : [ids || []];
  const made = [];
  let count = 0;
  for (const set of sets) {
    const els = set.map((id) => scene.get(id)).filter(Boolean);
    const gid = randomId();
    for (const el of els) {
      const groupIds = ungroup ? (el.groupIds || []).slice(0, -1) : [...(el.groupIds || []), gid];
      scene.update(el.id, { groupIds });
      const t = scene.boundText(el);
      if (t) scene.update(t.id, { groupIds });
    }
    count += els.length;
    if (!ungroup && els.length) made.push(`${gid} (${els.length})`);
  }
  return { message: ungroup ? `Ungrouped ${count}.` : `Made ${made.length} group${made.length === 1 ? "" : "s"}: ${made.join(", ")}.`, elements: scene.commit() };
}

/** Add elements to the outermost group of addTo (an element id or a group id), without a new wrapping group. */
function joinGroup(scene, ids, addTo) {
  const target = scene.get(addTo);
  const gid = target ? target.groupIds?.at(-1) : live(scene.all).some((e) => e.groupIds?.includes(addTo)) ? addTo : null;
  if (!gid) throw new Error(target ? `${addTo} isn't in a group; group them with ids instead` : `${addTo} is neither an element nor a group`);
  const holder = target || live(scene.all).find((e) => e.groupIds?.includes(addTo));
  const outer = holder.groupIds.slice(holder.groupIds.indexOf(gid)); // that group and any it sits in
  let n = 0;
  for (const el of ids.map((id) => scene.get(id)).filter(Boolean)) {
    const keep = (el.groupIds || []).filter((g) => !outer.includes(g));
    for (const id of [el.id, scene.boundText(el)?.id].filter(Boolean)) scene.update(id, { groupIds: [...keep, ...outer] });
    n++;
  }
  return { message: `Added ${n} to group ${gid}.`, elements: scene.commit() };
}
