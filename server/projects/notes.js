// excalidraw-agent-notes.md: lasting rules per project ("## All canvases") and per
// canvas ("## Canvas: <name> (<id>)"). Only this file is ever written, then committed
// and pushed with the deploy key. A rejected push is retried once after a rebase.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { NOTES_FILE } from "./projects.js";

const ALL = "All canvases";
const HEADER = "# Excalidraw agent notes\n\nRules the canvas agent follows in this project. Written by the agent when asked to remember something; edit freely.\n";

export function parseNotes(text) {
  const sections = [];
  let cur = null;
  for (const line of (text || "").split("\n")) {
    const m = line.match(/^## (.+?)\s*$/);
    if (m) {
      cur = { title: m[1], rules: [] };
      sections.push(cur);
    } else if (cur) {
      const r = line.match(/^- (.+)$/);
      if (r) cur.rules.push(r[1].trim());
    }
  }
  return sections;
}

export function renderNotes(sections) {
  const body = sections
    .filter((s) => s.rules.length)
    .map((s) => `## ${s.title}\n\n${s.rules.map((r) => `- ${r}`).join("\n")}\n`)
    .join("\n");
  return `${HEADER}\n${body}`;
}

export function canvasTitle(canvas) {
  return `Canvas: ${String(canvas.name).replace(/[\r\n#()]/g, " ").trim()} (${canvas.id})`;
}

function findCanvasSection(sections, canvas) {
  return sections.find((s) => s.title.endsWith(`(${canvas.id})`));
}

/** Rules that apply on this canvas: project-wide plus its own. */
export function rulesFor(text, canvas) {
  const sections = parseNotes(text);
  return {
    project: sections.find((s) => s.title === ALL)?.rules || [],
    canvas: findCanvasSection(sections, canvas)?.rules || [],
  };
}

/** Apply add / replace / remove; returns { text, changed, message }. */
export function editNotes(text, canvas, { scope, action, text: rule, match }) {
  const sections = parseNotes(text);
  let section = scope === "project" ? sections.find((s) => s.title === ALL) : findCanvasSection(sections, canvas);
  if (!section) {
    section = { title: scope === "project" ? ALL : canvasTitle(canvas), rules: [] };
    if (scope === "project") sections.unshift(section);
    else sections.push(section);
  }
  if (scope !== "project") section.title = canvasTitle(canvas); // follow renames
  const clean = (s) => String(s || "").replace(/[\r\n]+/g, " ").trim().slice(0, 500);
  const find = () => {
    const needle = clean(match || rule).toLowerCase();
    return section.rules.findIndex((r) => r.toLowerCase().includes(needle));
  };
  if (action === "add") {
    if (!clean(rule)) return { text, changed: false, message: "Nothing to add: the rule text is empty." };
    section.rules.push(clean(rule));
  } else if (action === "replace") {
    const i = find();
    if (i < 0) return { text, changed: false, message: `No rule matching "${clean(match)}" to replace.` };
    section.rules[i] = clean(rule);
  } else if (action === "remove") {
    const i = find();
    if (i < 0) return { text, changed: false, message: `No rule matching "${clean(match || rule)}" to remove.` };
    section.rules.splice(i, 1);
  } else {
    return { text, changed: false, message: `Unknown action ${action}.` };
  }
  return { text: renderNotes(sections), changed: true, message: "saved" };
}

export class Notes {
  constructor(projects) {
    this.projects = projects;
  }

  file(project) {
    return path.join(this.projects.folder(project), NOTES_FILE);
  }

  read(project) {
    const f = this.file(project);
    return existsSync(f) ? readFileSync(f, "utf8") : "";
  }

  rules(project, canvas) {
    return rulesFor(this.read(project), canvas);
  }

  /** Edit, commit and push. Returns a short status for Claude and the sidebar. */
  update(project, canvas, edit) {
    return this.projects.exclusive(async () => {
      const result = editNotes(this.read(project), canvas, edit);
      if (!result.changed) return { ok: false, message: result.message };
      const file = this.file(project);
      writeFileSync(file, result.text);
      const rel = path.relative(this.projects.dir, file);
      const p = this.projects;
      await p.git(["add", "--", rel]);
      await p.git(["commit", "-m", `excalidraw agent: ${edit.scope} note, ${canvas.name}`, "--", rel]);
      try {
        await p.git(["push", "origin", `HEAD:${p.branch}`]);
      } catch {
        try {
          await p.git(["fetch", "origin", p.branch]);
          await p.git(["rebase", `origin/${p.branch}`]);
          await p.git(["push", "origin", `HEAD:${p.branch}`]);
        } catch (err) {
          await p.git(["rebase", "--abort"]).catch(() => {});
          return { ok: true, pushed: false, message: `Saved and committed locally, but the push failed (${err.stderr?.trim().split("\n").pop() || err.message}). It will be pushed on the next New chat.` };
        }
      }
      return { ok: true, pushed: true, message: "Saved and pushed." };
    });
  }
}
