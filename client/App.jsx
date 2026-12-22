import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Excalidraw, MainMenu, CaptureUpdateAction, getVisibleSceneBounds } from "@excalidraw/excalidraw";
import { Sync } from "./sync.js";
import { api } from "./api.js";
import { ClaudeSidebar } from "./Sidebar.jsx";

const CLAUDE_COLOR = { background: "#ffd8a8", stroke: "#e8590c" };

function canvasFromHash() {
  const id = location.hash.replace(/^#/, "");
  return /^[a-z0-9-]{8,64}$/.test(id) ? id : null;
}

export function App() {
  const [canvasId, setCanvasId] = useState(canvasFromHash());
  const [error, setError] = useState(null);

  useEffect(() => {
    const onHash = () => setCanvasId(canvasFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // No canvas in the URL: open the most recent one, or make the first.
  useEffect(() => {
    if (canvasId) return;
    (async () => {
      try {
        const { canvases } = await api.canvases();
        const c = canvases[0] || (await api.createCanvas("First canvas"));
        location.hash = c.id;
      } catch (err) {
        setError(err.message);
      }
    })();
  }, [canvasId]);

  if (error) return <div className="fatal">Couldn't load: {error}</div>;
  if (!canvasId) return null;
  return <Canvas key={canvasId} canvasId={canvasId} />;
}

function Canvas({ canvasId }) {
  const apiRef = useRef(null);
  const syncRef = useRef(null);
  const [excalidrawAPI, setExcalidrawAPI] = useState(null);
  const [server, setServer] = useState({ meta: null, chat: [], rules: { project: [], canvas: [] }, state: {}, snapshots: [], connected: false, partial: "", notice: null });

  const onMessage = useCallback((msg) => {
    setServer((s) => {
      switch (msg.t) {
        case "init": return { ...s, meta: msg.meta, chat: msg.chat, rules: msg.rules, state: msg.state, snapshots: msg.snapshots, partial: "" };
        case "connection": return { ...s, connected: msg.connected };
        case "meta": return { ...s, meta: msg.meta, rules: msg.rules || s.rules };
        case "rules": return { ...s, rules: msg.rules };
        case "chat": return { ...s, chat: [...s.chat, msg.entry].slice(-200), partial: msg.entry.role === "assistant" ? "" : s.partial };
        case "chatDelta": return { ...s, partial: msg.reset ? "" : s.partial + msg.text };
        case "chatCleared": return { ...s, chat: [], partial: "" };
        case "runState": return { ...s, state: msg };
        case "runDone": return { ...s, partial: "", lastRun: { tokens: msg.tokens, ms: msg.ms } };
        case "snapshots": return { ...s, snapshots: msg.snapshots };
        case "notice": return { ...s, notice: msg.message };
        case "error": return { ...s, notice: msg.message };
        case "deleted": location.hash = ""; return s;
        default: return s;
      }
    });
    if (msg.t === "collab") showClaude(apiRef.current, msg.claude);
    if (msg.t === "historyChanged") syncRef.current?.send({ t: "history" });
  }, []);

  useEffect(() => {
    if (!excalidrawAPI) return;
    apiRef.current = excalidrawAPI;
    const sync = new Sync({ canvasId, getApi: () => apiRef.current, onMessage });
    syncRef.current = sync;
    return () => sync.close();
  }, [excalidrawAPI, canvasId, onMessage]);

  const send = useCallback((text, { model, web }) => {
    const a = apiRef.current;
    if (!a) return;
    const appState = a.getAppState();
    const [x1, y1, x2, y2] = getVisibleSceneBounds(appState);
    const selection = Object.keys(appState.selectedElementIds || {}).filter((k) => appState.selectedElementIds[k]);
    syncRef.current?.flush();
    syncRef.current?.send({ t: "send", text, model, web, selection, viewport: { x: x1, y: y1, w: x2 - x1, h: y2 - y1 } });
  }, []);

  const command = useCallback((msg) => syncRef.current?.send(msg), []);

  const initialData = useMemo(() => ({ appState: { name: "" } }), []);

  return (
    <div className="app">
      <Excalidraw
        excalidrawAPI={setExcalidrawAPI}
        initialData={initialData}
        onChange={() => syncRef.current?.changed()}
        UIOptions={{ canvasActions: { loadScene: true, saveToActiveFile: false, export: { saveFileToDisk: true } } }}
        validateEmbeddable={false}
        renderTopRightUI={() => (
          <button className="claude-toggle" title="Claude" onClick={() => apiRef.current?.toggleSidebar({ name: "claude" })}>
            {server.state.running ? "● " : ""}Claude
          </button>
        )}
      >
        <MainMenu>
          <MainMenu.DefaultItems.LoadScene />
          <MainMenu.DefaultItems.Export />
          <MainMenu.DefaultItems.SaveAsImage />
          <MainMenu.DefaultItems.ClearCanvas />
          <MainMenu.Separator />
          <MainMenu.DefaultItems.ToggleTheme />
          <MainMenu.DefaultItems.ChangeCanvasBackground />
        </MainMenu>
        <ClaudeSidebar canvasId={canvasId} server={server} send={send} command={command} dismissNotice={() => setServer((s) => ({ ...s, notice: null }))} />
      </Excalidraw>
    </div>
  );
}

/** Show (or hide) Claude as a collaborator: cursor at the work, its elements outlined. */
function showClaude(api, claude) {
  if (!api) return;
  const collaborators = new Map();
  if (claude) {
    collaborators.set("claude", {
      id: "claude",
      username: "Claude",
      color: CLAUDE_COLOR,
      pointer: { x: claude.x, y: claude.y, tool: "pointer" },
      selectedElementIds: Object.fromEntries((claude.ids || []).map((id) => [id, true])),
    });
  }
  api.updateScene({ collaborators, captureUpdate: CaptureUpdateAction.NEVER });
}
