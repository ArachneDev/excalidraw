// Daily token totals, shown in the sidebar. Not dollars: on a subscription the SDK's
// cost estimate isn't what is paid.
import { readFileSync } from "node:fs";
import path from "node:path";
import { writeJsonAtomic } from "../canvas/store.js";

export class Usage {
  constructor(dataDir) {
    this.file = path.join(dataDir, "usage.json");
    try { this.days = JSON.parse(readFileSync(this.file, "utf8")); } catch { this.days = {}; }
  }
  key() { return new Date().toISOString().slice(0, 10); }
  add(t) {
    if (!t) return;
    const k = this.key();
    const d = this.days[k] || { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, runs: 0 };
    for (const f of ["input", "output", "cacheRead", "cacheWrite"]) d[f] += t[f] || 0;
    d.runs++;
    this.days[k] = d;
    const keep = Object.keys(this.days).sort().slice(-60);
    this.days = Object.fromEntries(keep.map((x) => [x, this.days[x]]));
    writeJsonAtomic(this.file, this.days);
  }
  today() { return this.days[this.key()] || null; }
}

/** Add one API usage block to a run's token totals. */
export function addUsage(a, u) {
  if (!u) return a;
  const t = a || { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  return {
    input: t.input + (u.input_tokens || 0),
    output: t.output + (u.output_tokens || 0),
    cacheRead: t.cacheRead + (u.cache_read_input_tokens || 0),
    cacheWrite: t.cacheWrite + (u.cache_creation_input_tokens || 0),
  };
}
