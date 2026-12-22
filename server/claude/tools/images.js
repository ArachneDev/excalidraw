// Pictures on the canvas: from the project folder, or from the web when it is on.
import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { text, fail, summarize } from "./shared.js";
import { loadImage } from "../images.js";
import { describeCandidates } from "../page-images.js";

/** ctx and run: see index.js. */
export function imageTools(ctx, run) {
  return [
    tool(
      "add_image",
      "Place a picture (PNG, JPEG, GIF or WebP, up to 8 MB) with its top-left at x, y. source is a path in the project folder (find pictures with Glob, e.g. **/*.png) or, only when web is on, an https URL: of the picture itself, or of a web page, in which case you get the pictures on that page to choose from and call add_image again with one. The height follows the picture's aspect ratio.",
      {
        source: z.string().min(1).max(2000).describe("Project path like diagrams/flow.png, or https://… (a picture or a page)"),
        x: z.number(),
        y: z.number(),
        width: z.number().min(16).max(4000).optional().describe("Width on the canvas; default 400"),
        id: z.string().regex(/^[a-zA-Z0-9_-]{1,60}$/).optional(),
        frame: z.string().optional(),
      },
      async ({ source, x, y, width, id, frame }) => {
        let file;
        try {
          file = await loadImage({ source, root: ctx.root(), webEnabled: ctx.webEnabled() });
        } catch (err) {
          return fail(`Couldn't load ${source}: ${err.message}`);
        }
        if (file.page) {
          if (!file.candidates.length) return fail(`No pictures found on ${file.page}. It may load them with scripts; ask the owner for the picture's own link.`);
          return text(describeCandidates(file.candidates, file.page));
        }
        ctx.addFile(file);
        const res = await run("image", { file, x, y, width: width ?? 400, id, frame }, true);
        ctx.pointAt(res.created);
        return text(`Placed the picture:\n${summarize(res.created)}`);
      },
      { annotations: { destructiveHint: false, openWorldHint: true } },
    ),
  ];
}
