// The WebSocket at /ws?canvas=<id>: scene sync between tabs, the browser's answers to
// Claude's ops, and the sidebar's commands (send, stop, new chat, undo, history).
import { WebSocketServer } from "ws";
import { ordered } from "../canvas/reconcile.js";

export function attachWebSocket(server, { store, history, hub, accessCheck, agentFor, rulesOf, version }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 32 << 20 });
  server.on("upgrade", async (req, socket, head) => {
    const url = new URL(req.url, "http://localhost");
    const id = url.searchParams.get("canvas");
    const access = await accessCheck(req);
    if (url.pathname !== "/ws" || !access.ok || !store.validId(id)) {
      socket.write(`HTTP/1.1 ${access.ok ? 400 : 403} ${access.ok ? "Bad Request" : "Forbidden"}\r\n\r\n`);
      return socket.destroy();
    }
    try { store.open(id); } catch { socket.write("HTTP/1.1 404 Not Found\r\n\r\n"); return socket.destroy(); }
    wss.handleUpgrade(req, socket, head, (ws) => onConnection(ws, id));
  });

  function onConnection(ws, id) {
    hub.add(id, ws);
    ws.on("pong", () => { ws.alive = true; });
    const c = store.open(id);
    const agent = agentFor(id);
    hub.send(ws, {
      t: "init", version: version?.(), meta: c.meta, elements: ordered(c.elements), files: c.files, appState: c.appState,
      chat: store.readChat(id), rules: rulesOf(c.meta), state: agent.state(), snapshots: history.list(id),
    });
    ws.on("message", async (data) => {
      ws.alive = true;
      let msg;
      try { msg = JSON.parse(data.toString("utf8")); } catch { return; }
      try {
        await onMessage(ws, id, agent, msg);
      } catch (err) {
        hub.send(ws, { t: "error", message: err.message });
      }
    });
    ws.on("close", () => hub.remove(ws));
  }

  async function onMessage(ws, id, agent, msg) {
    switch (msg.t) {
      case "elements": {
        if (!Array.isArray(msg.elements)) return;
        ws.lastActive = Date.now();
        const accepted = store.applyElements(id, msg.elements);
        if (accepted.length) {
          hub.broadcast(id, { t: "elements", elements: accepted }, ws);
          const deleted = accepted.filter((e) => e.isDeleted).map((e) => e.id);
          if (deleted.length) agent.onDeleted(deleted);
        }
        return;
      }
      case "files": {
        if (store.addFiles(id, msg.files)) hub.broadcast(id, { t: "files", files: msg.files }, ws);
        return;
      }
      case "appState": return store.setAppState(id, msg.appState);
      case "opResult": return hub.answer(msg);
      case "send": return agent.send({ text: msg.text, selection: msg.selection, viewport: msg.viewport, model: msg.model, web: msg.web, ws });
      case "stop": return agent.stop();
      case "newChat": return agent.newChat();
      case "undoRun": {
        const r = agent.undoRun(msg.name);
        return hub.send(ws, { t: "notice", message: r.message });
      }
      case "history": return hub.send(ws, { t: "snapshots", snapshots: history.list(id) });
      case "pong": return;
      default: return;
    }
  }
  return wss;
}
