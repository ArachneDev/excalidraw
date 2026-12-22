// Keeps this tab's scene in step with the server: sends changed elements (by version),
// merges incoming ones with Excalidraw's own reconcileElements, and runs the
// operations Claude's tools ask for. Reconnects on its own.
import { reconcileElements, CaptureUpdateAction } from "@excalidraw/excalidraw";
import { runOp } from "../ops/index.js";

const SEND_MS = 50;

export class Sync {
  reloadSoon() {
    if (this.reloading) return;
    this.reloading = true;
    setTimeout(() => location.reload(), 1500);
  }

  constructor({ canvasId, getApi, onMessage }) {
    this.canvasId = canvasId;
    this.getApi = getApi;
    this.onMessage = onMessage;
    this.sent = new Map(); // id -> version known to the server
    this.sentFiles = new Set();
    this.timer = null;
    this.retry = 500;
    this.closed = false;
    this.ready = false;
    this.connect();
  }

  connect() {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${proto}://${location.host}/ws?canvas=${encodeURIComponent(this.canvasId)}`);
    this.ws = ws;
    ws.onopen = () => { this.retry = 500; this.onMessage({ t: "connection", connected: true }); };
    ws.onmessage = (e) => this.receive(JSON.parse(e.data));
    ws.onclose = () => {
      this.ready = false;
      this.onMessage({ t: "connection", connected: false });
      if (!this.closed) setTimeout(() => this.connect(), (this.retry = Math.min(this.retry * 2, 10_000)));
    };
  }

  send(msg) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(msg));
  }

  close() {
    this.closed = true;
    clearTimeout(this.timer);
    this.ws?.close();
  }

  applyRemote(elements) {
    const api = this.getApi();
    if (!api || !elements?.length) return;
    for (const el of elements) this.sent.set(el.id, el.version);
    const merged = reconcileElements(api.getSceneElementsIncludingDeleted(), elements, api.getAppState());
    api.updateScene({ elements: merged, captureUpdate: CaptureUpdateAction.NEVER });
  }

  async receive(msg) {
    const api = this.getApi();
    if (msg.t === "init") {
      // The server came back as a new version: this tab's code is old (ops may be missing),
      // so sync what we have, then load the new page. The first greeting sets the version.
      this.serverVersion ??= msg.version;
      if (msg.version && msg.version !== this.serverVersion) this.reloadSoon();
      this.sent.clear();
      if (api) {
        const files = Object.values(msg.files || {});
        if (files.length) api.addFiles(files);
        for (const id of Object.keys(msg.files || {})) this.sentFiles.add(id);
        if (msg.appState?.viewBackgroundColor) api.updateScene({ appState: { viewBackgroundColor: msg.appState.viewBackgroundColor }, captureUpdate: CaptureUpdateAction.NEVER });
        this.applyRemote(msg.elements);
        // Anything drawn here while offline goes up now.
        this.ready = true;
        this.flush();
      }
    } else if (msg.t === "elements") {
      this.applyRemote(msg.elements);
    } else if (msg.t === "files") {
      api?.addFiles(Object.values(msg.files || {}));
      for (const id of Object.keys(msg.files || {})) this.sentFiles.add(id);
    } else if (msg.t === "op") {
      try {
        // A picture an op brings is already on the server: don't upload it back.
        if (msg.args?.file?.id) this.sentFiles.add(msg.args.file.id);
        const result = await runOp(api, msg.op, msg.args);
        if (result?.elements) for (const el of result.elements) this.sent.set(el.id, el.version);
        this.send({ t: "opResult", opId: msg.opId, ok: true, result });
      } catch (err) {
        this.send({ t: "opResult", opId: msg.opId, ok: false, error: err.message || String(err) });
      }
      return;
    } else if (msg.t === "ping") {
      this.send({ t: "pong" });
    }
    this.onMessage(msg);
  }

  /** Called from Excalidraw's onChange. */
  changed() {
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.flush(); }, SEND_MS);
  }

  flush() {
    const api = this.getApi();
    if (!api || !this.ready) return;
    const out = [];
    for (const el of api.getSceneElementsIncludingDeleted()) {
      if (this.sent.get(el.id) !== el.version) {
        out.push(el);
        this.sent.set(el.id, el.version);
      }
    }
    if (out.length) this.send({ t: "elements", elements: out });
    const files = api.getFiles();
    const newFiles = {};
    for (const [id, f] of Object.entries(files)) if (!this.sentFiles.has(id)) { newFiles[id] = f; this.sentFiles.add(id); }
    if (Object.keys(newFiles).length) this.send({ t: "files", files: newFiles });
    const bg = api.getAppState().viewBackgroundColor;
    if (bg !== this.bg) { this.bg = bg; this.send({ t: "appState", appState: { viewBackgroundColor: bg } }); }
  }
}
