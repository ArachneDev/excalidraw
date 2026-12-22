// Runs the plugins in plugins/: their buttons over the canvas, their menu items and
// shortcuts, and their reaction to scene changes. See plugins/README.md.
import { useEffect, useRef, useState } from "react";
import { MainMenu } from "@excalidraw/excalidraw";
import { PLUGINS } from "../../plugins/index.js";
import { helpers, registerPlugins } from "../ops/index.js";

registerPlugins(PLUGINS);

/** Call from Excalidraw's onChange; batches to one update per frame. */
export function usePluginHost(api) {
  const [view, setView] = useState(null);
  const frame = useRef(0);
  const changed = () => {
    if (!api || frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const appState = api.getAppState();
      for (const p of PLUGINS) {
        try { p.onChange?.({ api, appState, helpers }); } catch (err) { console.error(`plugin ${p.id}:`, err); }
      }
      setView({ elements: api.getSceneElements(), appState: api.getAppState() });
    });
  };

  useEffect(() => {
    if (!api) return;
    const onKey = (e) => {
      const t = e.target;
      if (t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      for (const p of PLUGINS) {
        for (const s of p.shortcuts || []) {
          if (e.code !== s.code || !!s.alt !== e.altKey || !!s.shift !== e.shiftKey || !!s.mod !== (e.ctrlKey || e.metaKey)) continue;
          e.preventDefault();
          e.stopPropagation();
          try { s.run({ api, helpers }); } catch (err) { console.error(`plugin ${p.id}:`, err); }
          return;
        }
      }
    };
    // EXCALIDRAW-INTERNAL: Excalidraw listens for paste on document; we listen on window, capture phase.
    // Paste: plugins see it before Excalidraw (which listens on document) and may take it over.
    // The pointer is tracked so pasted content lands where the mouse is, as Excalidraw does.
    const pointer = { x: null, y: null };
    const onMove = (e) => { pointer.x = e.clientX; pointer.y = e.clientY; };
    const onPaste = (e) => {
      const t = e.target;
      if (t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (!document.querySelector(".excalidraw")?.contains(document.activeElement) && document.activeElement !== document.body) return;
      const st = api.getAppState();
      const inView = pointer.x !== null && pointer.x >= st.offsetLeft && pointer.y >= st.offsetTop && pointer.x <= st.offsetLeft + st.width && pointer.y <= st.offsetTop + st.height;
      const cx = inView ? pointer.x : st.offsetLeft + st.width / 2, cy = inView ? pointer.y : st.offsetTop + st.height / 2;
      const at = { x: (cx - st.offsetLeft) / st.zoom.value - st.scrollX, y: (cy - st.offsetTop) / st.zoom.value - st.scrollY };
      for (const p of PLUGINS) {
        if (!p.onPaste) continue;
        try {
          if (p.onPaste({ api, event: e, at, helpers })) {
            e.preventDefault();
            e.stopImmediatePropagation();
            return;
          }
        } catch (err) { console.error(`plugin ${p.id}:`, err); }
      }
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("paste", onPaste, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("paste", onPaste, true);
      cancelAnimationFrame(frame.current);
    };
  }, [api]);

  return { view, changed };
}

export function PluginLayer({ api, view }) {
  if (!api || !view) return null;
  return (
    <div className="plugin-layer">
      {PLUGINS.filter((p) => p.Overlay).map((p) => <p.Overlay key={p.id} api={api} elements={view.elements} appState={view.appState} helpers={helpers} />)}
    </div>
  );
}

export function PluginMenuItems({ api }) {
  const items = PLUGINS.flatMap((p) => (p.menu || []).map((m, i) => ({ ...m, key: `${p.id}-${i}`, plugin: p })));
  if (!items.length) return null;
  return (
    <MainMenu.Group title="Plugins">
      {items.map((m) => (
        <MainMenu.Item key={m.key} onSelect={() => { try { m.run({ api, helpers }); } catch (err) { console.error(`plugin ${m.plugin.id}:`, err); } }}>
          {m.label}
        </MainMenu.Item>
      ))}
    </MainMenu.Group>
  );
}
