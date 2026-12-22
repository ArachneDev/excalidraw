// Open tabs per canvas over WebSocket: broadcasts element changes, runs browser
// operations (conversions, screenshots) on a tab and waits for the answer,
// and keeps connections alive through Cloudflare with a ping every 25 s.
import { randomUUID } from "node:crypto";

const PING_MS = 25_000;

export class Hub {
  constructor() {
    this.tabs = new Map(); // canvasId -> Set<ws>
    this.pending = new Map(); // opId -> { resolve, reject, timer }
    this.timer = setInterval(() => this.ping(), PING_MS);
    this.timer.unref?.();
  }

  add(canvasId, ws) {
    if (!this.tabs.has(canvasId)) this.tabs.set(canvasId, new Set());
    this.tabs.get(canvasId).add(ws);
    ws.canvasId = canvasId;
    ws.alive = true;
    ws.lastActive = Date.now();
  }

  remove(ws) {
    this.tabs.get(ws.canvasId)?.delete(ws);
  }

  count(canvasId) {
    return this.tabs.get(canvasId)?.size || 0;
  }

  send(ws, msg) {
    if (ws.readyState === 1) ws.send(JSON.stringify(msg));
  }

  broadcast(canvasId, msg, except = null) {
    const data = JSON.stringify(msg);
    for (const ws of this.tabs.get(canvasId) || []) if (ws !== except && ws.readyState === 1) ws.send(data);
  }

  /** The tab to run browser work on: the preferred one if still open, else the most recently active. */
  driver(canvasId, preferred) {
    const set = this.tabs.get(canvasId);
    if (!set?.size) return null;
    if (preferred && set.has(preferred) && preferred.readyState === 1) return preferred;
    return [...set].filter((w) => w.readyState === 1).sort((a, b) => b.lastActive - a.lastActive)[0] || null;
  }

  /** Ask a tab to do something; resolves with its result. Throws a readable error. */
  request(canvasId, op, args, { preferred, timeoutMs }) {
    const ws = this.driver(canvasId, preferred);
    if (!ws) return Promise.reject(new Error("No browser tab is open on this canvas. Open the canvas to let Claude draw."));
    const opId = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(opId);
        reject(new Error(`The browser didn't answer "${op}" within ${Math.round(timeoutMs / 1000)} s.`));
      }, timeoutMs);
      this.pending.set(opId, { resolve, reject, timer });
      this.send(ws, { t: "op", opId, op, args });
    });
  }

  answer(msg) {
    const p = this.pending.get(msg.opId);
    if (!p) return;
    this.pending.delete(msg.opId);
    clearTimeout(p.timer);
    if (msg.ok) p.resolve(msg.result);
    else p.reject(new Error(String(msg.error || "browser operation failed")));
  }

  ping() {
    for (const set of this.tabs.values()) {
      for (const ws of set) {
        if (!ws.alive) { ws.terminate(); continue; }
        ws.alive = false;
        ws.ping();
      }
    }
  }

  close() {
    clearInterval(this.timer);
  }
}
