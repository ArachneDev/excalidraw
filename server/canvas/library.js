// The owner's Excalidraw library: one set of items shared by every canvas, kept in
// /data/library/library.excalidrawlib. The browser loads and saves it whole
// (Excalidraw's library adapter); Claude reads it to list and insert items.
import { readFileSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import path from "node:path";

const MAX_ITEMS = 2000;
const MAX_BYTES = 16 << 20;

export class Library {
  constructor(dir) {
    this.dir = dir;
    mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, "library.excalidrawlib");
    this.items = this.read();
  }

  read() {
    try {
      const data = JSON.parse(readFileSync(this.file, "utf8"));
      return Array.isArray(data.libraryItems) ? data.libraryItems : [];
    } catch {
      return [];
    }
  }

  /** Replace the library with the items the browser sent. Returns the stored items. */
  save(items) {
    if (!Array.isArray(items)) throw new Error("libraryItems must be a list");
    if (items.length > MAX_ITEMS) throw new Error(`a library holds at most ${MAX_ITEMS} items`);
    const clean = items.filter((it) => it && typeof it.id === "string" && Array.isArray(it.elements));
    const body = JSON.stringify({ type: "excalidrawlib", version: 2, source: "draw", libraryItems: clean });
    if (body.length > MAX_BYTES) throw new Error("library too large");
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, body);
    renameSync(tmp, this.file);
    this.items = clean;
    return clean;
  }

  /** One line per item for Claude: index, name, element count, size and the element types. */
  describe() {
    if (!this.items.length) return "";
    return this.items.map((it, i) => {
      const els = it.elements.filter((e) => !e.isDeleted);
      const xs = els.flatMap((e) => [e.x, e.x + (e.width || 0)]), ys = els.flatMap((e) => [e.y, e.y + (e.height || 0)]);
      const w = Math.round(Math.max(...xs) - Math.min(...xs)) || 0, h = Math.round(Math.max(...ys) - Math.min(...ys)) || 0;
      const types = [...new Set(els.map((e) => e.type))].join(",");
      const texts = els.filter((e) => e.type === "text" && e.text).map((e) => e.text.replace(/\s+/g, " ").slice(0, 40));
      return `${i} ${JSON.stringify(it.name || "(unnamed)")}  ${els.length} elements ${w}x${h}  ${types}${texts.length ? `  text: ${texts.slice(0, 3).map((t) => JSON.stringify(t)).join(", ")}` : ""}`;
    }).join("\n");
  }

  /** Find an item by index or by exact (case-insensitive) name. */
  find(ref) {
    if (typeof ref === "number" || /^\d+$/.test(String(ref))) return this.items[Number(ref)] || null;
    const want = String(ref).trim().toLowerCase();
    return this.items.find((it) => (it.name || "").trim().toLowerCase() === want) || null;
  }
}
