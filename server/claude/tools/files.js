// Excalidraw files in and out: export the canvas (or part of it) as .excalidraw JSON or
// SVG, and import a .excalidraw scene as new elements.
import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { text, fail, summarize } from "./shared.js";
import { live } from "../../canvas/scene.js";
import { ordered } from "../../canvas/reconcile.js";
import { fetchPublic, sniffImage } from "../images.js";

// claude.ai caps a tool result near 150k characters.
const MAX_RESULT_CHARS = 140_000;
const MAX_IMPORT_ELEMENTS = 2000;

/** The elements to export: everything, a frame with its contents, or ids (with their labels). */
function pick(c, { frame, ids }) {
  const map = c.elements;
  const shown = new Set(live(map).map((e) => e.id));
  let els = ordered(map).filter((e) => shown.has(e.id));
  if (frame) els = els.filter((e) => e.id === frame || e.frameId === frame || (e.containerId && map.get(e.containerId)?.frameId === frame));
  if (ids?.length) {
    const want = new Set(ids);
    els = els.filter((e) => want.has(e.id) || (e.containerId && want.has(e.containerId)));
  }
  return els;
}

/** Parse .excalidraw JSON (or a clipboard copy of elements); throws a readable error. */
export function parseScene(raw) {
  let data;
  try { data = JSON.parse(raw); } catch { throw new Error("that isn't JSON; give the contents of a .excalidraw file"); }
  if (data?.type === "excalidrawlib") throw new Error("that is a library (.excalidrawlib); use library_add for it");
  const elements = Array.isArray(data) ? data : data?.elements;
  if (!Array.isArray(elements)) throw new Error("no elements in it; give the contents of a .excalidraw file");
  const valid = elements.filter((e) => e && typeof e.id === "string" && typeof e.type === "string" && !e.isDeleted);
  if (!valid.length) throw new Error("the file has no elements");
  if (valid.length > MAX_IMPORT_ELEMENTS) throw new Error(`the file has ${valid.length} elements; at most ${MAX_IMPORT_ELEMENTS} can be imported at once`);
  // Pictures: only image data URLs that really are PNG, JPEG, GIF or WebP.
  const files = [];
  for (const [id, f] of Object.entries(data.files || {})) {
    const m = /^data:([^;]+);base64,(.*)$/s.exec(f?.dataURL || "");
    if (!m || !valid.some((e) => e.fileId === id)) continue;
    const mime = sniffImage(Buffer.from(m[2].slice(0, 64), "base64"));
    if (mime) files.push({ id, mimeType: mime, dataURL: `data:${mime};base64,${m[2]}`, created: Date.now() });
  }
  return { elements: valid, files };
}

/** ctx and run: see index.js. */
export function fileTools(ctx, run) {
  return [
    tool(
      "export_canvas",
      "Export the canvas, one frame, or some elements as a file: format excalidraw (the .excalidraw JSON the owner can open with Excalidraw's Open, or that import_scene reads) or svg. Pictures are included in excalidraw exports unless pictures: false. Results over about 140,000 characters are refused: export a frame, or leave out pictures.",
      {
        format: z.enum(["excalidraw", "svg"]),
        frame: z.string().optional().describe("Export only this frame and its contents"),
        ids: z.array(z.string()).max(2000).optional(),
        pictures: z.boolean().optional().describe("Include picture data (excalidraw format), default true"),
      },
      async ({ format, frame, ids, pictures = true }) => {
        const c = ctx.canvas();
        const els = pick(c, { frame, ids });
        if (!els.length) return fail(frame || ids?.length ? "None of those elements are on the canvas." : "The canvas is empty.");
        let out;
        if (format === "svg") {
          out = (await run("exportSvg", { ids: els.map((e) => e.id), frame }, true)).svg;
        } else {
          const used = new Set(els.filter((e) => e.type === "image").map((e) => e.fileId));
          const files = pictures ? Object.fromEntries(Object.entries(c.files || {}).filter(([id]) => used.has(id))) : {};
          out = JSON.stringify({ type: "excalidraw", version: 2, source: "https://excalidraw.com", elements: els, appState: { viewBackgroundColor: "#ffffff", gridSize: null }, files });
        }
        if (out.length > MAX_RESULT_CHARS) return fail(`The export is ${out.length} characters, over the ${MAX_RESULT_CHARS} a tool result can hold. Export one frame at a time${format === "excalidraw" ? ", or set pictures: false" : ""}.`);
        return text(out);
      },
      { annotations: { readOnlyHint: true } },
    ),
    tool(
      "import_scene",
      "Add the elements of a .excalidraw file to the canvas with their top-left at x, y, keeping their look, bindings and pictures. Give the file's JSON as data or, only when web is on, an https url to the file. New ids are prefix-1, prefix-2, …",
      {
        data: z.string().max(6_000_000).optional().describe("The .excalidraw file's contents"),
        url: z.string().url().max(2000).optional(),
        x: z.number(),
        y: z.number(),
        frame: z.string().optional(),
        prefix: z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/).optional().describe("Id prefix, default imp"),
      },
      async ({ data, url, x, y, frame, prefix }) => {
        if (!data === !url) return fail("Give either data (the file's contents) or url.");
        let raw = data;
        if (url) {
          if (!ctx.webEnabled()) return fail("Web is off for this chat, so files can't be fetched. Give the file's contents as data, or ask the owner to turn on Web.");
          try { raw = (await fetchPublic(url, "application/json,*/*;q=0.5")).buf.toString("utf8"); } catch (err) { return fail(`Couldn't fetch ${url}: ${err.message}`); }
        }
        let scene;
        try { scene = parseScene(raw); } catch (err) { return fail(`Couldn't import: ${err.message}`); }
        for (const f of scene.files) ctx.addFile(f);
        const res = await run("insertLibrary", { elements: scene.elements, files: scene.files, x, y, frame, prefix: prefix || "imp" }, true);
        ctx.pointAt(res.created);
        const more = res.created.length > 60 ? `\n… and ${res.created.length - 60} more (get_scene lists them)` : "";
        return text(`Imported ${res.created.length} elements${scene.files.length ? ` and ${scene.files.length} pictures` : ""}:\n${summarize(res.created.slice(0, 60))}${more}`);
      },
      { annotations: { destructiveHint: false, openWorldHint: true } },
    ),
  ];
}
