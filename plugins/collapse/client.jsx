// Collapse long text: a box (or free text) shrinks to its first line with a
// "⋯ N more lines" marker, and a ▸/▾ button beside it toggles it. The full text
// lives in customData.collapse, so it syncs, saves and undoes like any element change.
import manifest, { collapsedText, canCollapse, splitHeading, MARKER } from "./manifest.js";

/** The element that holds the data (shape or free text) and the text element showing it. */
function target(h, scene, id) {
  let el = scene.get(id);
  if (!el) return null;
  if (el.type === "text" && el.containerId) el = scene.get(el.containerId) || el;
  const label = el.type === "text" ? el : scene.boundText(el);
  return label ? { holder: el, label } : null;
}

const isCollapsed = (el) => typeof el?.customData?.collapse?.full === "string";
const textOf = (label) => label.originalText ?? label.text ?? "";
const scaleOf = (el) => (el.type === "ellipse" ? Math.SQRT2 : el.type === "diamond" ? 2 : 1);

function withoutCollapse(customData) {
  const { collapse, ...rest } = customData || {};
  return rest;
}

function collapse(h, scene, id) {
  const t = target(h, scene, id);
  if (!t || isCollapsed(t.holder)) return false;
  const full = textOf(t.label);
  if (!canCollapse(full)) return false;
  const data = { full, height: t.holder.height };
  h.setText(scene, t.holder, collapsedText(full));
  const cur = scene.byId.get(t.holder.id);
  if (cur.type !== "text") {
    // Shrink the shape to the two visible lines, then centre the label again.
    const label = scene.boundText(cur);
    const need = Math.ceil((label.height + 20) * scaleOf(cur));
    if (need < cur.height) {
      scene.update(cur.id, { height: need });
      h.refitLabel(scene, cur.id, label.id);
    }
  }
  scene.update(cur.id, { customData: { ...(scene.byId.get(cur.id).customData || {}), collapse: data } });
  return true;
}

function expand(h, scene, id) {
  const t = target(h, scene, id);
  if (!t || !isCollapsed(t.holder)) return false;
  const data = t.holder.customData.collapse;
  scene.update(t.holder.id, { customData: withoutCollapse(t.holder.customData) });
  if (t.holder.type !== "text" && data.height > t.holder.height) scene.update(t.holder.id, { height: data.height });
  h.setText(scene, scene.byId.get(t.holder.id), data.full); // grows the shape if the text needs more
  return true;
}

/** Collapse or expand ids (toggle each when `collapsed` is undefined). Returns the touched elements. */
function setCollapsed(h, api, ids, collapsed, captureUpdate) {
  const scene = new h.Scene(api);
  const changed = [], moved = new Set();
  for (const id of ids) {
    const t = target(h, scene, id);
    if (!t) continue;
    const want = collapsed ?? !isCollapsed(t.holder);
    if (want ? collapse(h, scene, id) : expand(h, scene, id)) {
      changed.push(t.holder.id);
      moved.add(t.holder.id);
    }
  }
  h.rerouteArrows(scene, moved);
  const elements = changed.length ? scene.commit(captureUpdate ?? h.CaptureUpdateAction.IMMEDIATELY) : [];
  return { changed, elements };
}

/**
 * The owner edited a collapsed element's visible text. If the marker line is still
 * there, the edit was to the heading; otherwise the owner rewrote it, and it expands.
 */
function reconcile(h, api, appState) {
  if (appState.editingTextElement) return;
  const scene = new h.Scene(api);
  let dirty = false;
  for (const el of h.live(scene.all)) {
    if (!isCollapsed(el)) continue;
    const label = el.type === "text" ? el : scene.boundText(el);
    if (!label) continue;
    const data = el.customData.collapse;
    const shown = textOf(label);
    if (shown === collapsedText(data.full)) continue;
    const lines = shown.split("\n");
    if (lines.length >= 2 && lines[lines.length - 1].startsWith(MARKER)) {
      const { hidden, lines: count } = splitHeading(data.full);
      const heading = lines.slice(0, -1).join("\n");
      const full = hidden ? `${heading}${count > 0 ? "\n" : " "}${hidden}` : heading;
      scene.update(el.id, { customData: { ...el.customData, collapse: { ...data, full } } });
      h.setText(scene, scene.byId.get(el.id), collapsedText(full));
    } else {
      scene.update(el.id, { customData: withoutCollapse(el.customData) });
    }
    dirty = true;
  }
  if (dirty) scene.commit(h.CaptureUpdateAction.NEVER);
}

const selectedIds = (appState) => Object.keys(appState.selectedElementIds || {}).filter((k) => appState.selectedElementIds[k]);

/** ▸ beside every collapsed element on screen; ▾ beside a selected element that can collapse. */
function Overlay({ api, elements, appState, helpers: h }) {
  if (!appState || appState.editingTextElement || appState.selectedElementsAreBeingDragged || appState.isResizing) return null;
  const zoom = appState.zoom.value;
  const sel = new Set(selectedIds(appState));
  const byId = new Map(elements.map((e) => [e.id, e]));
  const buttons = [];
  for (const el of elements) {
    if (el.isDeleted || (el.type === "text" && el.containerId)) continue;
    const collapsed = isCollapsed(el);
    if (!collapsed) {
      if (!sel.has(el.id) || sel.size !== 1) continue;
      const label = el.type === "text" ? el : byId.get((el.boundElements || []).find((b) => b.type === "text")?.id);
      if (!label || !canCollapse(textOf(label))) continue;
    }
    // EXCALIDRAW-INTERNAL: scene-to-screen math and appState field names (scrollX, zoom.value, isResizing…).
    const left = (el.x + appState.scrollX) * zoom - 24;
    const top = (el.y + appState.scrollY) * zoom;
    if (left < -30 || top < -30 || left > appState.width || top > appState.height) continue;
    buttons.push(
      <button
        key={el.id}
        className="plugin-collapse-toggle"
        style={{ left, top }}
        title={collapsed ? "Expand (Alt+C)" : "Collapse to the first line (Alt+C)"}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); setCollapsed(h, api, [el.id]); }}
      >
        {collapsed ? "▸" : "▾"}
      </button>,
    );
  }
  return <>{buttons}</>;
}

export default {
  ...manifest,
  Overlay,
  menu: [
    { label: "Collapse / expand selected (Alt+C)", run: ({ api, helpers }) => setCollapsed(helpers, api, selectedIds(api.getAppState())) },
    {
      label: "Collapse all long text",
      run: ({ api, helpers }) => setCollapsed(helpers, api, helpers.live(api.getSceneElements()).filter((e) => !(e.type === "text" && e.containerId)).map((e) => e.id), true),
    },
    {
      label: "Expand all",
      run: ({ api, helpers }) => setCollapsed(helpers, api, api.getSceneElements().filter(isCollapsed).map((e) => e.id), false),
    },
  ],
  shortcuts: [
    { code: "KeyC", alt: true, run: ({ api, helpers }) => setCollapsed(helpers, api, selectedIds(api.getAppState())) },
  ],
  onChange: ({ api, appState, helpers }) => reconcile(helpers, api, appState),
  // Claude's update_elements on a collapsed element: expand, let the edit happen, collapse again.
  beforeTextEdit(h, scene, id) {
    const t = target(h, scene, id);
    if (!t || !isCollapsed(t.holder)) return null;
    expand(h, scene, id);
    return () => { collapse(h, scene, id); h.rerouteArrows(scene, new Set([t.holder.id])); };
  },
  actions: {
    set(api, { ids, collapsed }, h) {
      if (!Array.isArray(ids) || !ids.length) throw new Error("ids must be a non-empty list");
      if (typeof collapsed !== "boolean") throw new Error("collapsed must be true or false");
      const res = setCollapsed(h, api, ids, collapsed, h.CaptureUpdateAction.NEVER);
      const skipped = ids.length - res.changed.length;
      return {
        message: `${collapsed ? "Collapsed" : "Expanded"} ${res.changed.length}${skipped ? `; ${skipped} unchanged (not found, already ${collapsed ? "collapsed" : "expanded"}, or nothing to hide)` : ""}.`,
        elements: res.elements,
        ids: res.changed,
      };
    },
  },
};
