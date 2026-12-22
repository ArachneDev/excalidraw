// The browser half of Claude's canvas tools. Runs in the owner's tab because
// Excalidraw needs the page to measure text and keep labels and bindings right.
// Every op commits with CaptureUpdateAction.NEVER (Claude's edits stay out of the
// owner's undo history) and returns the elements it touched, for the server.
import {
  convertToExcalidrawElements, newElementWith, restoreElements, exportToBlob,
  getVisibleSceneBounds, CaptureUpdateAction,
} from "@excalidraw/excalidraw";

let layoutModule = null;
const layout = () => (layoutModule ??= import("@excalidraw/cli/dist/layout.js"));

const live = (els) => els.filter((e) => !e.isDeleted);
const randomId = () => Math.random().toString(36).slice(2, 12);

function bbox(el) {
  if ((el.type === "arrow" || el.type === "line") && el.points?.length) {
    const xs = el.points.map((p) => p[0]), ys = el.points.map((p) => p[1]);
    return { x: el.x + Math.min(...xs), y: el.y + Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }
  return { x: el.x, y: el.y, w: el.width, h: el.height };
}
const summary = (el) => ({ id: el.id, type: el.type, ...bbox(el) });

/** Where a line from the centre of `a` towards point p leaves a's box. */
function edgePoint(a, px, py) {
  const cx = a.x + a.w / 2, cy = a.y + a.h / 2;
  const dx = px - cx, dy = py - cy;
  if (!dx && !dy) return [cx, cy];
  const sx = a.w / 2 / Math.abs(dx || 1e-9), sy = a.h / 2 / Math.abs(dy || 1e-9);
  const s = Math.min(sx, sy);
  return [cx + dx * s, cy + dy * s];
}

function arrowBetween(a, b, gap = 6) {
  const [x1, y1] = edgePoint(a, b.x + b.w / 2, b.y + b.h / 2);
  const [x2, y2] = edgePoint(b, a.x + a.w / 2, a.y + a.h / 2);
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
  const sx = x1 + ux * gap, sy = y1 + uy * gap, ex = x2 - ux * gap, ey = y2 - uy * gap;
  return { x: sx, y: sy, points: [[0, 0], [ex - sx, ey - sy]], width: Math.abs(ex - sx), height: Math.abs(ey - sy) };
}

class Scene {
  constructor(api) {
    this.api = api;
    this.all = api.getSceneElementsIncludingDeleted().slice();
    this.byId = new Map(this.all.map((e) => [e.id, e]));
    this.touched = new Set();
  }
  get(id) { const e = this.byId.get(id); return e && !e.isDeleted ? e : null; }
  put(el) {
    if (this.byId.has(el.id)) this.all[this.all.findIndex((e) => e.id === el.id)] = el;
    else this.all.push(el);
    this.byId.set(el.id, el);
    this.touched.add(el.id);
  }
  update(id, fields) {
    const el = this.byId.get(id);
    if (!el) return null;
    const next = newElementWith(el, fields);
    this.put(next);
    return next;
  }
  boundText(el) {
    const b = (el.boundElements || []).find((x) => x.type === "text");
    return b ? this.get(b.id) : null;
  }
  commit(captureUpdate = CaptureUpdateAction.NEVER) {
    this.api.updateScene({ elements: this.all, captureUpdate });
    // Read back: Excalidraw assigns fractional indices and normalizes on commit.
    const after = new Map(this.api.getSceneElementsIncludingDeleted().map((e) => [e.id, e]));
    return [...this.touched].map((id) => after.get(id)).filter(Boolean);
  }
}

function style(s) {
  const o = {};
  for (const k of ["strokeColor", "backgroundColor", "fillStyle", "strokeStyle"]) if (s[k] !== undefined) o[k] = s[k];
  if (s.backgroundColor && s.backgroundColor !== "transparent" && !s.fillStyle) o.fillStyle = "solid";
  return o;
}

function extra(s) {
  const o = {};
  if (s.link) o.link = s.link;
  o.customData = { by: "claude", ...(s.source ? { source: s.source } : {}) };
  return o;
}

/** Convert one shape/text/frame skeleton; returns the created elements (container + bound text). */
function convertOne(s) {
  const base = { id: s.id, x: s.x ?? 0, y: s.y ?? 0, ...style(s), ...extra(s) };
  let sk;
  if (s.type === "text") {
    sk = { ...base, type: "text", text: s.text ?? s.label ?? "", fontSize: s.fontSize ?? 16, textAlign: s.textAlign };
  } else if (s.type === "frame") {
    // A frame is converted from a rectangle of the same box, then retyped; the 0.18.1
    // skeleton sizes frames from their children only.
    const [rect] = convertToExcalidrawElements([{ ...base, type: "rectangle", width: s.width ?? 800, height: s.height ?? 600 }], { regenerateIds: false });
    return [{ ...rect, type: "frame", name: s.name ?? s.label ?? null, backgroundColor: "transparent", roundness: null, strokeColor: "#bbb", strokeWidth: 2 }];
  } else {
    if (s.width == null || s.height == null) throw new Error(`${s.id}: ${s.type} needs width and height`);
    sk = { ...base, type: s.type, width: s.width, height: s.height, roundness: s.type === "rectangle" ? { type: 3 } : null };
    if (s.label) sk.label = { text: s.label, fontSize: s.fontSize ?? 16, textAlign: s.textAlign };
  }
  return convertToExcalidrawElements([sk], { regenerateIds: false });
}

function setFrame(scene, el, frameId) {
  if (!frameId) return;
  const frame = scene.get(frameId);
  if (!frame || frame.type !== "frame") throw new Error(`${el.id}: frame ${frameId} not found`);
  scene.update(el.id, { frameId });
  const t = scene.boundText(scene.byId.get(el.id));
  if (t) scene.update(t.id, { frameId });
}

function addArrow(scene, s) {
  const from = s.start && scene.get(s.start), to = s.end && scene.get(s.end);
  if (s.start && !from) throw new Error(`${s.id}: start element ${s.start} not found`);
  if (s.end && !to) throw new Error(`${s.id}: end element ${s.end} not found`);
  let geom;
  if (from && to) geom = arrowBetween(bbox(from), bbox(to));
  else if (s.points && s.x != null && s.y != null) geom = { x: s.x, y: s.y, points: s.points };
  else throw new Error(`${s.id}: an ${s.type} needs start and end ids, or x, y and points`);
  const sk = { ...geom, id: s.id, type: s.type, ...style(s), ...extra(s), endArrowhead: s.type === "arrow" ? "arrow" : null };
  if (s.label) sk.label = { text: s.label, fontSize: s.fontSize ?? 14 };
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

/** Re-route straight arrows bound to any of the moved elements. */
function rerouteArrows(scene, movedIds) {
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

// Excalidraw 0.18.1 font ids -> CSS family names (packages/common FONT_FAMILY).
const FAMILY = { 1: "Virgil", 2: "Helvetica", 3: "Cascadia", 5: "Excalifont", 6: "Nunito", 7: "Lilita One", 8: "Comic Shanns", 9: "Liberation Sans" };
let measureCtx = null;
function measure(text, el) {
  measureCtx ??= document.createElement("canvas").getContext("2d");
  measureCtx.font = `${el.fontSize}px ${FAMILY[el.fontFamily] || "Excalifont"}, Xiaolai, Segoe UI Emoji`;
  return measureCtx.measureText(text).width;
}

/** Word-wrap to maxWidth (long words are broken by character). */
function wrap(text, el, maxWidth) {
  const out = [];
  for (const para of String(text).split("\n")) {
    let line = "";
    for (const word of para.split(/(\s+)/)) {
      const next = line + word;
      if (!line || measure(next, el) <= maxWidth) { line = next; continue; }
      out.push(line.trimEnd());
      line = word.trimStart();
      while (measure(line, el) > maxWidth && line.length > 1) {
        let i = line.length - 1;
        while (i > 1 && measure(line.slice(0, i), el) > maxWidth) i--;
        out.push(line.slice(0, i));
        line = line.slice(i);
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}

/** Wrap and centre a shape's label inside it; grow the shape's height if the text needs it. */
function refitLabel(scene, containerId, labelId) {
  const c = scene.byId.get(containerId), label = scene.byId.get(labelId);
  const PAD = 5;
  // Inner box: as Excalidraw sizes bound text (ellipse ~ w/√2, diamond ~ w/2).
  const inner = (w) => (c.type === "ellipse" ? w / Math.SQRT2 : c.type === "diamond" ? w / 2 : w) - PAD * 2;
  if (c.type === "arrow") {
    const w = measure(label.originalText, label), h = label.fontSize * (label.lineHeight || 1.25);
    scene.update(labelId, { text: label.originalText, width: w, height: h });
    return;
  }
  const lines = wrap(label.originalText, label, Math.max(20, inner(c.width)));
  const lineH = label.fontSize * (label.lineHeight || 1.25);
  const width = Math.max(...lines.map((l) => measure(l, label)), 1), height = lines.length * lineH;
  const innerH = c.type === "ellipse" ? c.height / Math.SQRT2 : c.type === "diamond" ? c.height / 2 : c.height;
  if (height + PAD * 2 > innerH) {
    const scale = c.type === "ellipse" ? Math.SQRT2 : c.type === "diamond" ? 2 : 1;
    scene.update(containerId, { height: Math.ceil((height + PAD * 4) * scale) });
  }
  const box = scene.byId.get(containerId);
  scene.update(labelId, {
    text: lines.join("\n"), width, height, textAlign: "center", verticalAlign: "middle",
    x: box.x + box.width / 2 - width / 2, y: box.y + box.height / 2 - height / 2,
  });
}

/** Put new text into a text element or a shape's label (creating the label if needed). */
function setText(scene, el, text, fontSize) {
  if (el.type === "text") {
    const [fresh] = convertToExcalidrawElements([{ type: "text", x: el.x, y: el.y, text, fontSize: fontSize ?? el.fontSize, textAlign: el.textAlign }], { regenerateIds: true });
    return scene.update(el.id, { text, originalText: text, width: fresh.width, height: fresh.height, fontSize: fontSize ?? el.fontSize });
  }
  let label = scene.boundText(el);
  if (label) {
    scene.update(label.id, { text, originalText: text, ...(fontSize ? { fontSize } : {}) });
  } else {
    const tmp = convertToExcalidrawElements([{ type: "rectangle", x: el.x, y: el.y, width: el.width || 200, height: el.height || 80, label: { text, fontSize: fontSize ?? 16 } }], { regenerateIds: true });
    label = { ...tmp.find((e) => e.type === "text"), id: randomId(), containerId: el.id, frameId: el.frameId ?? null, groupIds: el.groupIds };
    scene.put(label);
    scene.update(el.id, { boundElements: [...(el.boundElements || []), { id: label.id, type: "text" }] });
  }
  refitLabel(scene, el.id, label.id);
  return scene.byId.get(el.id);
}

// ---- ops ----

function add(api, { elements }) {
  const scene = new Scene(api);
  const created = [], errors = [];
  // Frames and shapes first, then arrows, so arrows can bind to shapes from the same call.
  const order = [...elements].sort((a, b) => (a.type === "frame" ? -1 : 0) - (b.type === "frame" ? -1 : 0) || (a.type === "arrow" || a.type === "line" ? 1 : 0) - (b.type === "arrow" || b.type === "line" ? 1 : 0));
  for (const s of order) {
    try {
      if (scene.byId.has(s.id) && !scene.byId.get(s.id).isDeleted) throw new Error(`id ${s.id} already exists on the canvas; pick another id`);
      const els = s.type === "arrow" || s.type === "line" ? addArrow(scene, s) : convertOne(s);
      if (s.type !== "arrow" && s.type !== "line") {
        for (const el of els) scene.put(el);
        const label = els.find((e) => e.type === "text" && e.containerId === s.id);
        if (label) refitLabel(scene, s.id, label.id);
      }
      setFrame(scene, scene.byId.get(s.id), s.frame);
      created.push(s.id);
    } catch (err) {
      errors.push(err.message);
    }
  }
  const touched = scene.commit();
  const byId = new Map(touched.map((e) => [e.id, e]));
  return { created: created.map((id) => byId.get(id)).filter(Boolean).map(summary), errors, elements: touched };
}

function update(api, { changes }) {
  const scene = new Scene(api);
  const updated = [], errors = [];
  const moved = new Set();
  for (const c of changes) {
    const el = scene.get(c.id);
    if (!el) { errors.push(`${c.id}: not found`); continue; }
    const f = {};
    for (const k of ["strokeColor", "backgroundColor", "strokeStyle"]) if (c[k] !== undefined) f[k] = c[k];
    if (c.backgroundColor && c.backgroundColor !== "transparent") f.fillStyle = el.fillStyle || "solid";
    if (c.width) f.width = c.width;
    if (c.height) f.height = c.height;
    if (c.link !== undefined) f.link = c.link;
    if (c.source) f.customData = { ...(el.customData || {}), source: c.source };
    const dx = c.x != null ? c.x - el.x : 0, dy = c.y != null ? c.y - el.y : 0;
    if (dx || dy) { f.x = el.x + dx; f.y = el.y + dy; }
    if (Object.keys(f).length) scene.update(el.id, f);
    if (dx || dy || c.width || c.height) {
      moved.add(el.id);
      const t = scene.boundText(el);
      if (t) scene.update(t.id, { x: t.x + dx, y: t.y + dy });
      if (el.type === "frame") for (const child of live(scene.all)) if (child.frameId === el.id) { scene.update(child.id, { x: child.x + dx, y: child.y + dy }); moved.add(child.id); }
    }
    if (c.text !== undefined || c.fontSize) {
      // Plugins may hold a different view of the text (a collapsed box): let them step aside.
      const restore = plugins.map((p) => p.beforeTextEdit?.(helpers, scene, el.id)).filter(Boolean);
      if (c.text !== undefined) setText(scene, scene.byId.get(el.id), c.text, c.fontSize);
      else {
        const cur = scene.byId.get(el.id);
        const t = cur.type === "text" ? cur : scene.boundText(cur);
        if (t) setText(scene, cur, t.originalText ?? t.text, c.fontSize);
      }
      for (const done of restore) done();
    }
    if (c.frame !== undefined) {
      if (c.frame === null) scene.update(el.id, { frameId: null });
      else setFrame(scene, scene.byId.get(el.id), c.frame);
    }
    updated.push(el.id);
  }
  rerouteArrows(scene, moved);
  const touched = scene.commit();
  const byId = new Map(touched.map((e) => [e.id, e]));
  return { updated: updated.map((id) => byId.get(id)).filter(Boolean).map(summary), errors, elements: touched };
}

function del(api, { ids }) {
  const scene = new Scene(api);
  const deleted = [], missing = [];
  for (const id of ids) {
    const el = scene.get(id);
    if (!el) { missing.push(id); continue; }
    scene.update(id, { isDeleted: true });
    const t = scene.boundText(el);
    if (t) scene.update(t.id, { isDeleted: true });
    deleted.push(id);
  }
  return { deleted, missing, elements: scene.commit() };
}

function arrange(api, { ids, layout: kind, gap = 40, columns }) {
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

function group(api, { ids, ungroup }) {
  const scene = new Scene(api);
  const els = ids.map((id) => scene.get(id)).filter(Boolean);
  const gid = randomId();
  for (const el of els) {
    const groupIds = ungroup ? (el.groupIds || []).slice(0, -1) : [...(el.groupIds || []), gid];
    scene.update(el.id, { groupIds });
    const t = scene.boundText(el);
    if (t) scene.update(t.id, { groupIds });
  }
  return { message: ungroup ? `Ungrouped ${els.length}.` : `Grouped ${els.length} as ${gid}.`, elements: scene.commit() };
}

/** Make elements from the CLI's layout module fit Excalidraw 0.18.1, then place them. */
function normalizeLayout(elements, { origin, frame, source }) {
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

async function placeLayout(api, res, args) {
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

async function diagram(api, args) {
  const { convertDiagramSpec } = await layout();
  const spec = { nodes: args.nodes, edges: args.edges || [], groups: args.groups, title: args.title, direction: args.direction };
  return placeLayout(api, await convertDiagramSpec(spec, {}), args);
}

async function mermaid(api, args) {
  const { convertMermaidDiagram } = await layout();
  return placeLayout(api, await convertMermaidDiagram(args.code, {}), args);
}

/** Shapes that overlap each other (checkScene covers text, frames and arrows, not this). */
function overlaps(elements, limit = 15) {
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

async function check(api, { frameId, ids }) {
  const { checkScene } = await layout();
  let els = api.getSceneElements().slice();
  const res = checkScene(els, { frameId, elementIds: ids, maxIssues: 30 });
  if (frameId) els = els.filter((e) => e.frameId === frameId);
  if (ids?.length) els = els.filter((e) => ids.includes(e.id));
  const issues = (res.issues || []).map((i) => `${i.severity} ${i.type} [${(i.elementIds || i.ids || []).join(", ")}]: ${i.message}`);
  return { issues: [...issues, ...overlaps(els)] };
}

async function screenshot(api, { region, frameId }) {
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

function placeholder(api, args) {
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

function fill(api, { id, text, source, failed }) {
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

/** Insert a library item's elements at x, y with fresh ids (prefix-1, prefix-2, …). */
function insertLibrary(api, { elements, x, y, frame, prefix = "lib" }) {
  const scene = new Scene(api);
  const src = (elements || []).filter((e) => !e.isDeleted);
  if (!src.length) throw new Error("that library item has no elements");
  const boxes = src.map(bbox);
  const minX = Math.min(...boxes.map((b) => b.x)), minY = Math.min(...boxes.map((b) => b.y));
  const ids = new Map();
  let n = 0;
  for (const e of src) {
    let id;
    do id = `${prefix}-${++n}`; while (scene.byId.has(id));
    ids.set(e.id, id);
  }
  const groups = new Map();
  const group = (g) => { if (!groups.has(g)) groups.set(g, randomId()); return groups.get(g); };
  const remapBinding = (b) => (b && ids.has(b.elementId) ? { ...b, elementId: ids.get(b.elementId) } : null);
  const copies = src.map((e) => ({
    ...e,
    id: ids.get(e.id),
    x: e.x - minX + x,
    y: e.y - minY + y,
    groupIds: (e.groupIds || []).map(group),
    containerId: e.containerId ? ids.get(e.containerId) ?? null : null,
    boundElements: e.boundElements ? e.boundElements.filter((b) => ids.has(b.id)).map((b) => ({ ...b, id: ids.get(b.id) })) : null,
    startBinding: remapBinding(e.startBinding),
    endBinding: remapBinding(e.endBinding),
    frameId: e.frameId && ids.has(e.frameId) ? ids.get(e.frameId) : null,
    index: null,
    version: 1,
    versionNonce: Math.floor(Math.random() * 2 ** 31),
    seed: Math.floor(Math.random() * 2 ** 31),
    updated: Date.now(),
    isDeleted: false,
    customData: { ...(e.customData || {}), by: "claude" },
  }));
  for (const el of restoreElements(copies, null, { repairBindings: true })) scene.put(el);
  const fresh = new Set(ids.values());
  if (frame) for (const id of fresh) { const el = scene.byId.get(id); if (!el.frameId && !el.containerId) setFrame(scene, el, frame); }
  const touched = scene.commit();
  const created = touched.filter((e) => fresh.has(e.id));
  return { created: created.map(summary), elements: touched };
}

// ---- plugins ----
// Plugins (plugins/*/client.jsx) get these helpers instead of reaching into this file.
export const helpers = { Scene, setText, refitLabel, rerouteArrows, setFrame, measure, wrap, bbox, live, CaptureUpdateAction };
let plugins = [];
export function registerPlugins(list) { plugins = list; }

/** Claude's plugin_action: run a plugin's action in this tab. */
async function plugin(api, { plugin: id, action, args }) {
  const p = plugins.find((x) => x.id === id);
  if (!p) throw new Error(`no plugin ${id}`);
  const fn = p.actions?.[action];
  if (!fn) throw new Error(`plugin ${id} has no action ${action}`);
  const res = await fn(api, args || {}, helpers);
  return { message: res?.message || "done", elements: res?.elements || [], ids: res?.ids || [] };
}

const OPS = { add, update, delete: del, arrange, group, diagram, mermaid, check, screenshot, placeholder, fill, insertLibrary, plugin };

export async function runOp(api, op, args) {
  if (!api) throw new Error("The canvas isn't ready in the browser yet.");
  const fn = OPS[op];
  if (!fn) throw new Error(`unknown op ${op}`);
  return fn(api, args || {});
}
