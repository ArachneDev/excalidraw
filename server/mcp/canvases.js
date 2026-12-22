// Canvas tools for Claude chat: list and create canvases, and turn a name into an id.
import { z } from "zod";
import { text } from "../claude/tools/shared.js";

export const canvasLink = (config, id) => `${config.publicUrl || ""}/#${id}`;

/** A canvas id, or an exact (case-insensitive) name, to an id. Throws a readable error. */
export function resolveCanvas(store, ref) {
  const want = String(ref || "").trim();
  if (store.validId(want) && store.list().some((m) => m.id === want)) return want;
  const hits = store.list().filter((m) => m.name.toLowerCase() === want.toLowerCase());
  if (hits.length === 1) return hits[0].id;
  if (hits.length > 1) throw new Error(`Several canvases are named "${want}": ${hits.map((m) => m.id).join(", ")}. Use the id.`);
  throw new Error(`No canvas "${want}". Call list_canvases, or create_canvas to make one.`);
}

export function canvasTools({ config, store, hub }) {
  const line = (m) => `- ${m.name} (id ${m.id})${m.project ? `, project ${m.project}` : ""}, ${hub.count(m.id) ? "open in a tab" : "no tab open"}: ${canvasLink(config, m.id)}`;
  return [
    {
      name: "list_canvases",
      config: { description: "List the owner's canvases, newest first: name, id, project, whether a browser tab is open on it (drawing needs one), and its link.", inputSchema: {}, annotations: { readOnlyHint: true } },
      handler: async () => {
        const all = store.list();
        return text(all.length ? all.slice(0, 50).map(line).join("\n") : "No canvases yet. Use create_canvas.");
      },
    },
    {
      name: "create_canvas",
      config: {
        description: "Create a new, empty canvas. Returns its id and link; ask the owner to open the link so you can draw on it.",
        inputSchema: { name: z.string().min(1).max(120).describe("Canvas name") },
      },
      handler: async ({ name }) => {
        const meta = store.create(name.trim());
        return text(`Created canvas "${meta.name}" (id ${meta.id}). Ask the owner to open ${canvasLink(config, meta.id)} — drawing needs that tab open.`);
      },
    },
  ];
}
