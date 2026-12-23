// Link chips: extra links as small linked texts under an element, grouped with it.
import { convertOne, setFrame } from "./elements.js";
import { bbox, live, randomId } from "./scene.js";

/** The live link chips of an element (made by linkChips). */
export function chipsOf(scene, id) {
  const prefix = `${id}-link-`;
  return live(scene.all).filter((e) => e.id.startsWith(prefix) && /^\d+$/.test(e.id.slice(prefix.length)));
}

/**
 * An element holds one link; more become small linked text chips in rows under it.
 * Ids are <id>-link-1, -2, …; new chips replace the old ones (an empty list removes them).
 * The chips share an inner group with the element and every group it is already in,
 * so they move with it and no extra group wraps a grouped card.
 */
export function linkChips(scene, el, links, frame) {
  const prefix = `${el.id}-link-`;
  const old = chipsOf(scene, el.id);
  const oldGroup = old[0]?.groupIds?.[0];
  for (const c of old) scene.update(c.id, { isDeleted: true });
  const members = [el.id, ...(el.boundElements || []).filter((x) => x.type === "text").map((x) => x.id)];
  const outer = (el.groupIds || []).filter((g) => g !== oldGroup);
  if (!links.length) {
    for (const id of members) { const cur = scene.byId.get(id); if (cur && oldGroup) scene.update(id, { groupIds: (cur.groupIds || []).filter((g) => g !== oldGroup) }); }
    return [];
  }
  const gid = oldGroup || randomId();
  const b = bbox(el), gap = 8, maxW = Math.max(b.w, 240);
  let x = b.x, y = b.y + b.h + gap, rowH = 0;
  const ids = [];
  links.forEach((l, i) => {
    let host = l.url;
    try { host = new URL(l.url).host.replace(/^www\./, ""); } catch { /* not a URL: show as given */ }
    const id = `${prefix}${i + 1}`;
    const [chip] = convertOne({ id, type: "text", x, y, text: `↗ ${l.label || host}`, fontSize: 14, fontFamily: "sans", strokeColor: "#1971c2", link: l.url });
    if (x > b.x && x + chip.width > b.x + maxW) { x = b.x; y += rowH + 4; rowH = 0; }
    scene.put({ ...chip, x, y, groupIds: [gid, ...outer] });
    if (frame) setFrame(scene, scene.byId.get(id), frame);
    x += chip.width + gap; rowH = Math.max(rowH, chip.height);
    ids.push(id);
  });
  if (!oldGroup) for (const id of members) { const cur = scene.byId.get(id); if (cur) scene.update(id, { groupIds: [gid, ...(cur.groupIds || [])] }); }
  return ids;
}
