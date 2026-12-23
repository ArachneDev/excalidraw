// The owner's Excalidraw library: list it, place an item, add a library from a link.
import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { text, fail, summarize } from "./shared.js";
import { fetchPublic } from "../public-fetch.js";

/** The .excalidrawlib URL in a link: the file itself, or a library site link with #addLibrary=… */
export function libraryUrl(link) {
  const u = new URL(link);
  const param = new URLSearchParams(u.hash.slice(1)).get("addLibrary") || u.searchParams.get("addLibrary");
  return param ? new URL(param).href : u.href;
}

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
      "library_add",
      "Add a published library to the owner's library (only when web is on): an https link to a .excalidrawlib file, such as https://libraries.excalidraw.com/libraries/…/name.excalidrawlib, or a library site link with #addLibrary=. Items already there aren't added twice. Then use library_list and insert_library_item.",
      { url: z.string().url().max(2000) },
      async ({ url }) => {
        if (!ctx.webEnabled()) return fail("Web is off for this chat, so libraries can't be fetched. The owner can turn on Web in the sidebar, or install it from the Library panel.");
        let file;
        try {
          file = await fetchPublic(libraryUrl(url), "application/vnd.excalidrawlib+json,application/json,*/*;q=0.5");
        } catch (err) {
          return fail(`Couldn't fetch the library: ${err.message}`);
        }
        const json = file.buf.toString("utf8");
        try {
          const data = JSON.parse(json);
          if (data?.type !== "excalidrawlib") throw new Error();
        } catch {
          return fail(`${file.url} isn't an Excalidraw library file (.excalidrawlib).`);
        }
        const res = await run("addLibrary", { json }, true);
        return text(res.added.length ? `Added ${res.added.length} items (${res.total} in the library now): ${res.added.slice(0, 30).map((n) => JSON.stringify(n)).join(", ")}${res.added.length > 30 ? ", …" : ""}` : `Nothing new: the library already has those items (${res.total} in all).`);
      },
      { annotations: { destructiveHint: false, openWorldHint: true } },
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
