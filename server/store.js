// Canvas files on the data volume. One JSON scene and one meta file per canvas,
// chats and history snapshots beside them. Writes are atomic (temp file + rename).
import { mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync, existsSync, rmSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { mergeInto, ordered, pruneTombstones } from "./reconcile.js";

const ID_RE = /^[a-z0-9-]{8,64}$/;
const TOMBSTONE_MS = 24 * 3600_000;
const SAVE_DELAY_MS = 1000;

export function writeJsonAtomic(file, data) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify(data));
  renameSync(tmp, file);
}

function readJson(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

export class Store {
  constructor(dirs) {
    this.dirs = dirs;
    for (const d of Object.values(dirs)) mkdirSync(d, { recursive: true });
    this.loaded = new Map(); // id -> { elements: Map, files, appState, meta, saveTimer }
  }

  validId(id) {
    return typeof id === "string" && ID_RE.test(id);
  }

  sceneFile(id) { return path.join(this.dirs.canvases, `${id}.excalidraw`); }
  metaFile(id) { return path.join(this.dirs.canvases, `${id}.meta.json`); }
  chatFile(id) { return path.join(this.dirs.chats, `${id}.json`); }

  list() {
    return readdirSync(this.dirs.canvases)
      .filter((f) => f.endsWith(".meta.json"))
      .map((f) => readJson(path.join(this.dirs.canvases, f), null))
      .filter(Boolean)
      .sort((a, b) => (b.updated || 0) - (a.updated || 0));
  }

  create(name, project = null, fromId = null) {
    const id = randomUUID();
    const now = Date.now();
    const meta = { id, name: String(name || "Untitled").slice(0, 120), project, model: null, web: false, sessionId: null, created: now, updated: now };
    let scene = { type: "excalidraw", version: 2, source: "excalidraw-claude", elements: [], files: {}, appState: {} };
    if (fromId && this.validId(fromId) && existsSync(this.sceneFile(fromId))) {
      const src = this.open(fromId);
      scene = { ...scene, elements: ordered(src.elements).filter((e) => !e.isDeleted), files: src.files, appState: src.appState };
      meta.project = src.meta.project;
    }
    writeJsonAtomic(this.sceneFile(id), scene);
    writeJsonAtomic(this.metaFile(id), meta);
    return meta;
  }

  open(id) {
    if (!this.validId(id)) throw new Error("bad canvas id");
    let c = this.loaded.get(id);
    if (c) return c;
    if (!existsSync(this.metaFile(id))) throw new Error("no such canvas");
    const scene = readJson(this.sceneFile(id), { elements: [], files: {}, appState: {} });
    const elements = new Map();
    mergeInto(elements, scene.elements || []);
    pruneTombstones(elements, TOMBSTONE_MS);
    c = { id, elements, files: scene.files || {}, appState: scene.appState || {}, meta: readJson(this.metaFile(id), {}), saveTimer: null };
    this.loaded.set(id, c);
    return c;
  }

  updateMeta(id, fields) {
    const c = this.open(id);
    Object.assign(c.meta, fields, { updated: Date.now() });
    writeJsonAtomic(this.metaFile(id), c.meta);
    return c.meta;
  }

  /** Merge elements; returns the accepted ones and schedules a save. */
  applyElements(id, incoming) {
    const c = this.open(id);
    const accepted = mergeInto(c.elements, incoming);
    if (accepted.length) this.scheduleSave(c);
    return accepted;
  }

  addFiles(id, files) {
    const c = this.open(id);
    let added = 0;
    for (const [fid, f] of Object.entries(files || {})) {
      if (!c.files[fid] && f && typeof f.dataURL === "string" && f.dataURL.length < 15_000_000) {
        c.files[fid] = f;
        added++;
      }
    }
    if (added) this.scheduleSave(c);
    return added;
  }

  setAppState(id, appState) {
    const c = this.open(id);
    if (typeof appState?.viewBackgroundColor === "string") c.appState.viewBackgroundColor = appState.viewBackgroundColor;
    this.scheduleSave(c);
  }

  scheduleSave(c) {
    clearTimeout(c.saveTimer);
    c.saveTimer = setTimeout(() => this.save(c), SAVE_DELAY_MS);
  }

  save(c) {
    clearTimeout(c.saveTimer);
    c.saveTimer = null;
    writeJsonAtomic(this.sceneFile(c.id), { type: "excalidraw", version: 2, source: "excalidraw-claude", elements: ordered(c.elements), files: c.files, appState: c.appState });
    c.meta.updated = Date.now();
    writeJsonAtomic(this.metaFile(c.id), c.meta);
  }

  flushAll() {
    for (const c of this.loaded.values()) if (c.saveTimer) this.save(c);
  }

  trash(id) {
    const c = this.open(id);
    if (c.saveTimer) this.save(c);
    this.loaded.delete(id);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    for (const f of [this.sceneFile(id), this.metaFile(id), this.chatFile(id)]) {
      if (existsSync(f)) renameSync(f, path.join(this.dirs.trash, `${stamp}-${path.basename(f)}`));
    }
    rmSync(path.join(this.dirs.history, id), { recursive: true, force: true });
  }

  // Chat log shown in the sidebar, capped.
  readChat(id) { return this.validId(id) ? readJson(this.chatFile(id), []) : []; }
  appendChat(id, entry) {
    const chat = this.readChat(id);
    chat.push({ ...entry, at: Date.now() });
    writeJsonAtomic(this.chatFile(id), chat.slice(-200));
  }
  clearChat(id) { writeJsonAtomic(this.chatFile(id), []); }
}
