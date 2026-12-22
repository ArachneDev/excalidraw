import { useEffect, useRef, useState } from "react";
import { Sidebar } from "@excalidraw/excalidraw";
import { api } from "../net/api.js";

const fmt = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n || 0));
const time = (at) => new Date(at).toLocaleString("sv-SE", { dateStyle: "short", timeStyle: "short" });

export function ClaudeSidebar({ canvasId, server, send, command, dismissNotice }) {
  const [config, setConfig] = useState({ models: [], defaultModel: "" });
  const [projects, setProjects] = useState({ projects: [], ready: false, error: null });
  const [canvases, setCanvases] = useState([]);
  const [text, setText] = useState("");
  const [model, setModel] = useState("");
  const [web, setWeb] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [docked, setDocked] = useState(true);
  const chatEnd = useRef(null);
  const meta = server.meta;

  const refresh = () => {
    api.canvases().then((r) => setCanvases(r.canvases)).catch(() => {});
    api.projects().then(setProjects).catch(() => {});
  };
  useEffect(() => { api.config().then(setConfig).catch(() => {}); refresh(); }, [canvasId]);
  useEffect(() => { if (meta) { setModel(meta.model || ""); setWeb(!!meta.web); } }, [meta?.id]);
  useEffect(() => { chatEnd.current?.scrollIntoView({ block: "end" }); }, [server.chat.length, server.partial]);

  const running = !!server.state.running;
  const doSend = () => {
    if (!text.trim()) return;
    send(text.trim(), { model: model || config.defaultModel, web });
    setText("");
  };

  const newCanvas = async () => {
    const name = prompt("Name of the new canvas", "Untitled");
    if (!name) return;
    const c = await api.createCanvas(name, meta?.project || null);
    location.hash = c.id;
  };
  const rename = async () => {
    const name = prompt("New name", meta?.name);
    if (name) { await api.updateCanvas(canvasId, { name }); refresh(); }
  };
  const duplicate = async () => {
    const c = await api.createCanvas(`${meta?.name} (copy)`, meta?.project || null, canvasId);
    location.hash = c.id;
  };
  const remove = async () => {
    if (!confirm(`Move "${meta?.name}" to the trash?`)) return;
    await api.deleteCanvas(canvasId);
    location.hash = "";
  };
  const setProject = async (p) => {
    if (running && !confirm("Changing the project stops the run and starts a new chat. Continue?")) return;
    await api.updateCanvas(canvasId, { project: p || null });
  };

  return (
    <Sidebar name="claude" docked={docked} onDock={setDocked} className="claude-sidebar">
      <Sidebar.Header>
        <div className="cs-title">Claude {server.connected ? "" : <span className="cs-offline">offline</span>}</div>
      </Sidebar.Header>
      <div className="cs-body">
        <section className="cs-row">
          <select value={canvasId} onChange={(e) => (location.hash = e.target.value)} onFocus={refresh} title="Canvas">
            {canvases.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button onClick={newCanvas} title="New canvas">+</button>
          <button onClick={rename} title="Rename">✎</button>
          <button onClick={duplicate} title="Duplicate">⧉</button>
          <button onClick={remove} title="Move to trash">🗑</button>
        </section>
        <section className="cs-row">
          <label>Project</label>
          <select value={meta?.project || ""} onChange={(e) => setProject(e.target.value)} onFocus={refresh}>
            <option value="">(none)</option>
            {projects.projects.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </section>
        {projects.error && <div className="cs-warn">{projects.error}</div>}
        {(server.rules.project.length > 0 || server.rules.canvas.length > 0) && (
          <details className="cs-rules">
            <summary>Rules ({server.rules.project.length + server.rules.canvas.length})</summary>
            {server.rules.project.length > 0 && <><div className="cs-sub">All canvases</div><ul>{server.rules.project.map((r, i) => <li key={i}>{r}</li>)}</ul></>}
            {server.rules.canvas.length > 0 && <><div className="cs-sub">This canvas</div><ul>{server.rules.canvas.map((r, i) => <li key={i}>{r}</li>)}</ul></>}
          </details>
        )}

        <div className="cs-chat">
          {server.chat.map((m, i) => (
            <div key={i} className={`cs-msg cs-${m.role}`}>{m.role === "tool" ? `· ${m.text}` : m.text}</div>
          ))}
          {server.partial && <div className="cs-msg cs-assistant cs-partial">{server.partial}</div>}
          <div ref={chatEnd} />
        </div>

        {server.notice && <div className="cs-notice" onClick={dismissNotice}>{server.notice} ✕</div>}

        <div className="cs-status">
          {running ? `Working…${server.state.lookups ? ` ${server.state.lookups} lookup${server.state.lookups > 1 ? "s" : ""} running` : ""}` : server.lastRun?.tokens ? `Last run: ${fmt(server.lastRun.tokens.input + server.lastRun.tokens.cacheRead + server.lastRun.tokens.cacheWrite)} in, ${fmt(server.lastRun.tokens.output)} out, ${Math.round(server.lastRun.ms / 1000)} s` : ""}
          {server.state.today && <span className="cs-today"> · today {server.state.today.runs} runs, {fmt(server.state.today.output)} out</span>}
        </div>

        <textarea
          className="cs-input"
          value={text}
          placeholder={running ? "Add to the current request…" : "Ask Claude about this canvas (Ctrl+Enter)"}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); doSend(); } e.stopPropagation(); }}
          rows={4}
        />
        <div className="cs-row cs-actions">
          <button className="cs-send" onClick={doSend} disabled={!text.trim() || !server.connected}>Send</button>
          <button className="cs-stop" onClick={() => command({ t: "stop" })} disabled={!running}>Stop</button>
        </div>
        <div className="cs-row cs-options">
          <select value={model || config.defaultModel} onChange={(e) => setModel(e.target.value)} title="Model">
            {config.models.map((m) => <option key={m} value={m}>{m.replace("claude-", "")}</option>)}
          </select>
          <label className="cs-check"><input type="checkbox" checked={web} onChange={(e) => setWeb(e.target.checked)} /> Web search</label>
          <button onClick={() => { if (confirm("Start a new chat? Claude forgets this conversation.")) command({ t: "newChat" }); }}>New chat</button>
        </div>
        <div className="cs-row cs-options">
          <button onClick={() => { if (confirm("Put the canvas back as it was before Claude's last run?")) command({ t: "undoRun" }); }} disabled={!server.snapshots.length}>Undo Claude's last run</button>
          <button onClick={() => { setShowHistory(!showHistory); command({ t: "history" }); }}>History</button>
        </div>
        {showHistory && (
          <ul className="cs-history">
            {server.snapshots.map((s) => (
              <li key={s.name}>
                <button onClick={() => { if (confirm(`Restore the canvas to ${time(s.at)}?`)) command({ t: "undoRun", name: s.name }); }}>{time(s.at)}</button>
                <span>{s.label}</span>
              </li>
            ))}
            {!server.snapshots.length && <li>No snapshots yet.</li>}
          </ul>
        )}
      </div>
    </Sidebar>
  );
}
