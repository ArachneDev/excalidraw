// Daily token totals, shown in the sidebar. Not dollars: on a subscription the SDK's
// cost estimate isn't what is paid.
import { readFileSync } from "node:fs";
import path from "node:path";
import { writeJsonAtomic } from "./store.js";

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
