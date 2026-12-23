// Pictures on the canvas: from the project folder, or from the web when it is on.
import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { text, fail, summarize, MAX_RESULT_CHARS } from "./shared.js";
import { loadImage } from "../images.js";
import { describeCandidates } from "../page-images.js";
import { editImage } from "../image-edit.js";
import { imageForReading } from "../image-read.js";
import { searchImages, describeResults } from "../image-search.js";

const pct = z.number().min(0).max(100);
const hex = z.string().describe("#rrggbb");
const stepSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("remove_background"), color: z.string().optional().describe('#rrggbb, or "auto" (default) for the top-left corner'), fuzz: z.number().min(0).max(60).optional().describe("Colour tolerance in percent, default 12"), everywhere: z.boolean().optional().describe("Also inside the subject (holes in a logo); default only the area joined to the edges"), feather: z.number().min(0).max(3).optional().describe("Soften the cut edge, pixels; 1 is usually enough") }),
  z.object({ op: z.literal("trim") }).describe("Cut away empty or transparent edges"),
  z.object({ op: z.literal("crop"), x: z.number().min(0), y: z.number().min(0), width: z.number().positive(), height: z.number().positive(), unit: z.enum(["percent", "px"]).optional().describe("percent (default) of the picture, or px of the size edit_image works at (get_image or the last edit_image result gives it)") }),
  z.object({ op: z.literal("resize"), width: z.number().int().min(8).max(3000).describe("New width in pixels, at most 3000") }),
  z.object({ op: z.literal("rotate"), degrees: z.number().min(-360).max(360) }),
  z.object({ op: z.literal("flip"), direction: z.enum(["horizontal", "vertical"]) }),
  z.object({ op: z.literal("grayscale") }),
  z.object({ op: z.literal("round_corners"), radius: z.number().min(1).max(50).optional().describe("Percent of the shorter side, default 8; 50 makes a circle or pill") }),
  z.object({ op: z.literal("drop_shadow"), opacity: pct.optional().describe("default 50"), blur: z.number().min(0).max(20).optional().describe("default 4"), offset: z.number().min(0).max(50).optional().describe("px, default 6") }),
  z.object({ op: z.literal("pad"), pixels: z.number().min(1).max(500), color: z.string().optional().describe('#rrggbb for a coloured border, default "none" (transparent space)') }),
  z.object({ op: z.literal("adjust"), brightness: z.number().min(-100).max(100).optional(), contrast: z.number().min(-100).max(100).optional(), saturation: z.number().min(0).max(300).optional().describe("Percent, 100 unchanged, 0 gray") }),
  z.object({ op: z.literal("auto_level") }).describe("Stretch the colours to the full range (dull scans, screenshots)"),
  z.object({ op: z.literal("invert") }).describe("Negative; keeps transparency. Turns a black-on-white drawing light-on-dark for the dark theme"),
  z.object({ op: z.literal("tint"), color: hex, amount: pct.optional().describe("default 30") }),
  z.object({ op: z.literal("sharpen"), amount: z.number().min(0.3).max(3).optional() }),
  z.object({ op: z.literal("blur"), amount: z.number().min(0.3).max(20).optional() }),
  z.object({ op: z.literal("line_art"), threshold: z.number().min(1).max(99).optional().describe("Percent of brightness, default 50; lower keeps fewer dark lines") }).describe("Black and white only, on white"),
  z.object({ op: z.literal("opacity"), percent: pct }),
  z.object({ op: z.literal("flatten"), color: hex.optional().describe("default #ffffff") }).describe("Fill transparency with a colour"),
]);

/** ctx and run: see index.js. */
export function imageTools(ctx, run) {
  return [
    tool(
      "find_images",
      "Search for pictures (only when web is on): Wikimedia Commons (logos, people, places, objects, diagrams) and Openverse (openly licensed photos and art). Returns direct picture URLs with size, creator and licence; place one with add_image. For something these don't have, such as a product's own photo, search the web and give add_image the page URL.",
      {
        query: z.string().min(2).max(200).describe("What the picture shows, in a few words"),
        limit: z.number().int().min(1).max(20).optional().describe("Per source, default 8"),
      },
      async ({ query, limit }) => {
        if (!ctx.webEnabled()) return fail("Web is off for this chat, so pictures can't be searched. The owner can turn on Web in the sidebar.");
        try {
          return text(describeResults(query, await searchImages(query, limit ?? 8)));
        } catch (err) {
          return fail(err.message);
        }
      },
      { annotations: { readOnlyHint: true, openWorldHint: true } },
    ),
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
    tool(
      "get_image",
      "Get a picture on the canvas at its own resolution (not as drawn on the canvas): its pixel size, type, file size and the image itself. A picture too large to send whole comes scaled down, and the result says so.",
      { id: z.string().describe("The image element's id") },
      async ({ id }) => {
        const c = ctx.canvas();
        const el = c.elements.get(id);
        if (!el || el.isDeleted || el.type !== "image") return fail(`${id} isn't a picture on this canvas. Use get_scene to find image elements.`);
        const src = c.files?.[el.fileId];
        if (!src) return fail(`The picture data for ${id} isn't stored on the server yet; ask the owner to wait a moment and try again.`);
        let res;
        try {
          res = await imageForReading(src, MAX_RESULT_CHARS);
        } catch (err) {
          return fail(`Couldn't read ${id}: ${err.message}`);
        }
        const o = res.original;
        const scaled = res.sent.w !== o.w || res.sent.h !== o.h || res.mimeType !== o.mimeType;
        const note = `${id}: ${o.w}x${o.h} px ${o.mimeType}, ${Math.round(o.bytes / 1024)} KB${el.crop ? " (cropped on the canvas; this is the whole picture)" : ""}.${scaled ? ` Sent scaled down to ${res.sent.w}x${res.sent.h} ${res.mimeType} to fit the tool result.` : ""} edit_image works on it at ${res.edit.w}x${res.edit.h} px (use these pixels for crop unit px).`;
        return { content: [{ type: "image", data: res.base64, mimeType: res.mimeType }, { type: "text", text: note }] };
      },
      { annotations: { readOnlyHint: true } },
    ),
    tool(
      "edit_image",
      "Edit a picture on the canvas with steps, applied in order. Cut-outs: remove_background (plain or near-plain backgrounds only, not busy photos; feather 1 softens the edge), trim. Framing: crop (percent), resize, rotate, flip, round_corners, drop_shadow, pad (space or a coloured border). Colour: adjust (brightness, contrast, saturation), auto_level, grayscale, invert, tint, line_art, opacity, flatten. Sharpen, blur. Photos are turned upright first. The result is a PNG and replaces the picture in place, keeping its scale; copy: true places the edited version beside it instead. Check the result with get_screenshot.",
      {
        id: z.string().describe("The image element's id"),
        steps: z.array(stepSchema).min(1).max(10),
        copy: z.boolean().optional(),
      },
      async ({ id, steps, copy }) => {
        const c = ctx.canvas();
        const el = c.elements.get(id);
        if (!el || el.isDeleted || el.type !== "image") return fail(`${id} isn't a picture on this canvas. Use get_scene to find image elements.`);
        const src = c.files?.[el.fileId];
        if (!src) return fail(`The picture data for ${id} isn't stored on the server yet; ask the owner to wait a moment and try again.`);
        let res;
        try {
          res = await editImage(src, steps);
        } catch (err) {
          return fail(`Couldn't edit ${id}: ${err.message}`);
        }
        ctx.addFile(res.file);
        const out = await run("replaceImage", { id, file: res.file, before: res.before, after: res.after, copy: !!copy }, true);
        ctx.pointAt(out.created);
        return text(`Edited ${id}: ${res.before.w}x${res.before.h} px -> ${res.after.w}x${res.after.h} px PNG.\n${summarize(out.created)}`);
      },
      { annotations: { destructiveHint: false } },
    ),
  ];
}
