// Finds the complete objects of a JSON array while the JSON is still being streamed,
// e.g. '{"elements":[{"id":"a"},{"id":"b' gives [{id:"a"}]. Used to draw elements
// while Claude is still writing a tool call.

export class PartialArrayReader {
  constructor(key) {
    this.key = key;
    this.buf = "";
    this.pos = 0; // scan position
    this.arrayStart = -1;
    this.depth = 0;
    this.inString = false;
    this.escape = false;
    this.objStart = -1;
    this.done = false;
  }

  /** Feed more text; returns newly completed objects (parsed). */
  push(chunk) {
    this.buf += chunk;
    const out = [];
    if (this.arrayStart < 0) {
      const m = new RegExp(`"${this.key}"\\s*:\\s*\\[`).exec(this.buf);
      if (!m) return out;
      this.arrayStart = m.index + m[0].length;
      this.pos = this.arrayStart;
    }
    for (; this.pos < this.buf.length && !this.done; this.pos++) {
      const c = this.buf[this.pos];
      if (this.inString) {
        if (this.escape) this.escape = false;
        else if (c === "\\") this.escape = true;
        else if (c === '"') this.inString = false;
        continue;
      }
      if (c === '"') { this.inString = true; continue; }
      if (c === "{" || c === "[") {
        if (this.depth === 0 && c === "{") this.objStart = this.pos;
        this.depth++;
      } else if (c === "}" || c === "]") {
        if (this.depth === 0 && c === "]") { this.done = true; break; }
        this.depth--;
        if (this.depth === 0 && c === "}" && this.objStart >= 0) {
          try { out.push(JSON.parse(this.buf.slice(this.objStart, this.pos + 1))); } catch { /* skip a broken object */ }
          this.objStart = -1;
        }
      }
    }
    return out;
  }
}
