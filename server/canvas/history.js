// Snapshots of a canvas taken before each Claude run. Keeps the newest N plus one per day.
import { mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { writeJsonAtomic } from "./store.js";
import { ordered, bumped } from "./reconcile.js";

export class History {
  constructor(dir, keep) {
    this.dir = dir;
    this.keep = keep;
  }

  canvasDir(id) {
    const d = path.join(this.dir, id);
    mkdirSync(d, { recursive: true });
    return d;
  }

  snapshot(canvas, label) {
    const at = Date.now();
    const name = `${at}.json`;
    writeJsonAtomic(path.join(this.canvasDir(canvas.id), name), { at, label: String(label || "").slice(0, 120), elements: ordered(canvas.elements) });
    this.prune(canvas.id);
    return name;
  }

  list(id) {
    return readdirSync(this.canvasDir(id))
      .filter((f) => /^\d+\.json$/.test(f))
      .sort()
      .reverse()
      .map((f) => {
        let label = "";
        try { label = JSON.parse(readFileSync(path.join(this.dir, id, f), "utf8")).label; } catch {}
        return { name: f, at: Number(f.slice(0, -5)), label };
      });
  }

  read(id, name) {
    if (!/^\d+\.json$/.test(name)) throw new Error("bad snapshot name");
    return JSON.parse(readFileSync(path.join(this.canvasDir(id), name), "utf8"));
  }

  prune(id) {
    const all = this.list(id);
    const days = new Set();
    all.forEach((s, i) => {
      const day = new Date(s.at).toISOString().slice(0, 10);
      const keepDaily = !days.has(day);
      days.add(day);
      if (i >= this.keep && !keepDaily) rmSync(path.join(this.dir, id, s.name), { force: true });
    });
  }
}

/** Elements that turn the current scene back into the snapshot, as new versions. */
export function restoreChanges(currentMap, snapshotElements) {
  const snap = new Map(snapshotElements.map((e) => [e.id, e]));
  const changes = [];
  for (const [id, cur] of currentMap) {
    const old = snap.get(id);
    if (!old) {
      if (!cur.isDeleted) changes.push(bumped(cur, { isDeleted: true }));
    } else if (old.version !== cur.version || old.versionNonce !== cur.versionNonce) {
      changes.push(bumped({ ...old, isDeleted: !!old.isDeleted, version: cur.version }));
    }
  }
  for (const [id, old] of snap) {
    if (!currentMap.has(id)) changes.push(bumped(old));
  }
  return changes;
}
