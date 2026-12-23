// Read-only views for Claude: the scene as text, free space, layout checks, screenshots.
import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { text } from "./shared.js";
import { describe, live, bounds, findSpace } from "../../canvas/scene.js";
import { layoutChecks } from "../../canvas/checks.js";

/** ctx and run: see index.js. */
export function readTools(ctx, run) {
  return [
    tool(
      "get_scene",
      "Read the canvas as compact text: one line per element with id, type, position, size, label, frame, groups, link and arrow ends; tags mark [locked] and [invisible: why] elements. Filter by ids or a region (elements touching it, with their labels). detail: ids (only ids, types and links), normal (labels cut at 200 characters), text (labels in full, no style), full (labels in full plus border, fill, line width and style, text colour, font and size, alignment, data and the last change time).",
      {
        ids: z.array(z.string()).max(500).optional(),
        region: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }).optional(),
        detail: z.enum(["ids", "normal", "text", "full"]).optional(),
      },
      async ({ ids, region, detail }) => {
        const all = ctx.canvas().elements;
        let els = live(all);
        if (ids?.length) {
          const want = new Set(ids);
          els = els.filter((e) => want.has(e.id) || (e.containerId && want.has(e.containerId)));
        }
        if (region) els = els.filter((e) => { const b = bounds(e); return b.x < region.x + region.w && b.x + b.w > region.x && b.y < region.y + region.h && b.y + b.h > region.y; });
        return text(els.length ? describe(els, { detail, all }) : "(no elements)");
      },
      { annotations: { readOnlyHint: true } },
    ),
    tool(
      "find_space",
      "Find a free rectangle of the given size, next to an area (default: right of all content). Use it before creating a new frame.",
      { w: z.number().positive(), h: z.number().positive(), near: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }).optional() },
      async ({ w, h, near }) => {
        const b = findSpace(ctx.canvas().elements, { w, h, near });
        return text(`Free: x=${Math.round(b.x)} y=${Math.round(b.y)} w=${Math.round(b.w)} h=${Math.round(b.h)}`);
      },
      { annotations: { readOnlyHint: true } },
    ),
    tool(
      "check_layout",
      "Check the layout for text that doesn't fit or nearly fills its box, arrows through shapes, overlapping shapes and labels, and elements that can't be seen. Limit it to a frame or ids. Fix what it reports.",
      { frameId: z.string().optional(), ids: z.array(z.string()).max(500).optional() },
      async (args) => {
        const res = await run("check", args, true);
        const issues = [...res.issues, ...layoutChecks(ctx.canvas().elements, args)];
        return text(issues.length ? `${issues.length} issue(s):\n${issues.join("\n")}` : "No layout issues found.");
      },
      { annotations: { readOnlyHint: true } },
    ),
    tool(
      "get_screenshot",
      "See the canvas as an image: a region, a frame, or the viewport (default).",
      { region: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }).optional(), frameId: z.string().optional() },
      async (args) => {
        const res = await run("screenshot", args, true);
        return { content: [{ type: "image", data: res.base64, mimeType: "image/png" }, { type: "text", text: `Region x=${Math.round(res.region.x)} y=${Math.round(res.region.y)} w=${Math.round(res.region.w)} h=${Math.round(res.region.h)}` }] };
      },
      { annotations: { readOnlyHint: true } },
    ),
  ];
}
