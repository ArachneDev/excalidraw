// The owner's Excalidraw library: list it, place an item.
import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { text, fail, summarize } from "./shared.js";

/** ctx and run: see index.js. */
export function libraryTools(ctx, run) {
  return [
    tool(
      "library_list",
      "List the owner's Excalidraw library: index, name, size and the text in each item. Use items from it (icons, templates, shapes) with insert_library_item.",
      {},
      async () => text(ctx.library.describe() || "The library is empty. The owner can add items or install libraries from the Library panel."),
      { annotations: { readOnlyHint: true } },
    ),
    tool(
      "insert_library_item",
      "Place a copy of a library item at x, y (its top-left). New ids are prefix-1, prefix-2, …; returns them with their positions so you can label, bind or move them.",
      {
        item: z.union([z.number().int().min(0), z.string().min(1).max(200)]).describe("Index or exact name from library_list"),
        x: z.number(),
        y: z.number(),
        frame: z.string().optional(),
        prefix: z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/).optional().describe("Id prefix, e.g. db-icon"),
      },
      async ({ item, x, y, frame, prefix }) => {
        const found = ctx.library.find(item);
        if (!found) return fail(`No library item ${JSON.stringify(item)}. Use library_list for the indexes and names.`);
        const res = await run("insertLibrary", { elements: found.elements, x, y, frame, prefix: prefix || "lib" });
        ctx.pointAt(res.created);
        return text(`Inserted ${JSON.stringify(found.name || "(unnamed)")} (${res.created.length} elements):\n${summarize(res.created)}`);
      },
      { annotations: { destructiveHint: false } },
    ),
  ];
}
