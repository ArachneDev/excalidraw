// Tools that change the canvas: add, lay out, update, arrange, group, delete.
import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { elementSchema, changeSchema } from "./schemas.js";
import { text, fail, summarize } from "./shared.js";
import { live, bounds } from "../../canvas/scene.js";

/** ctx and run: see index.js. */
export function drawTools(ctx, run) {
  return [
    tool(
      "add_elements",
      "Create elements: shapes with labels, text, frames, arrows between ids (start/end). Shapes need x, y, width, height. Later elements in the list are drawn on top (frames always at the bottom). Elements appear on the canvas while you write them. Returns each element's final position and size.",
      { elements: z.array(elementSchema).min(1).max(80) },
      async ({ elements }) => {
        await ctx.streamed.wait();
        const ids = new Set();
        for (const e of elements) {
          if (ids.has(e.id)) return fail(`Duplicate id ${e.id} in this call; give every element its own id.`);
          ids.add(e.id);
        }
        const rest = elements.filter((e) => !ctx.streamed.applied.has(e.id));
        const already = elements.filter((e) => ctx.streamed.applied.has(e.id)).map((e) => e.id);
        let created = [];
        if (rest.length) {
          const res = await run("add", { elements: rest });
          created = res.created;
          if (res.errors?.length) {
            ctx.streamed.confirm(already);
            return fail(`Some elements failed:\n${res.errors.join("\n")}\nCreated:\n${summarize(created)}`);
          }
        }
        ctx.streamed.confirm([...already, ...created.map((c) => c.id)]);
        const all = [...new Set([...elements.map((e) => e.id), ...created.map((c) => c.id)])];
        const placed = live(ctx.canvas().elements).filter((e) => all.includes(e.id)).map((e) => ({ id: e.id, type: e.type, ...bounds(e) }));
        ctx.pointAt(placed);
        return text(`Created ${all.length}:\n${summarize(placed)}`);
      },
      { annotations: { destructiveHint: false } },
    ),
    tool(
      "add_diagram",
      "Lay out a diagram from nodes and edges; shapes are sized for their labels and placed for you. Node kinds: default, service, database, queue, client, external, warning, decision, terminal, note. Edge kinds: success, failure, warning, info. Groups draw boxes around nodes. Placed at origin (use find_space).",
      {
        origin: z.object({ x: z.number(), y: z.number() }),
        frame: z.string().optional().describe("Frame to put the diagram in"),
        title: z.string().max(200).optional(),
        direction: z.enum(["DOWN", "RIGHT"]).optional(),
        nodes: z.array(z.object({ id: z.string(), label: z.string().max(300), kind: z.string().optional(), group: z.string().optional() })).min(1).max(150),
        edges: z.array(z.object({ from: z.string(), to: z.string(), label: z.string().max(200).optional(), kind: z.string().optional() })).max(300).optional(),
        groups: z.array(z.object({ id: z.string(), label: z.string().max(200) })).max(40).optional(),
        source: z.string().max(500).optional(),
      },
      async (args) => {
        const res = await run("diagram", args, true);
        ctx.pointAt(res.created);
        return text(`Diagram created (${res.created.length} elements, ids prefixed as returned):\n${summarize(res.created)}${res.issues?.length ? `\nLayout notes:\n${res.issues.join("\n")}` : ""}`);
      },
    ),
    tool(
      "add_mermaid",
      "Convert Mermaid to editable shapes at origin: flowcharts, sequence, class, ER and state diagrams, mind maps, Gantt, quadrant charts, timelines. Other types become a single image.",
      { code: z.string().min(3).max(20000), origin: z.object({ x: z.number(), y: z.number() }), frame: z.string().optional(), source: z.string().max(500).optional() },
      async (args) => {
        const res = await run("mermaid", args, true);
        ctx.pointAt(res.created);
        return text(`Mermaid converted (${res.created.length} elements):\n${summarize(res.created)}`);
      },
    ),
    tool(
      "update_elements",
      "Change existing elements: text or label, position, size, colours (border, fill, text), line width and roughness, font, alignment, lock, layer order, a frame's title (name), frame, link. Moving a shape moves its label and re-routes arrows bound to it.",
      { changes: z.array(changeSchema).min(1).max(200) },
      async ({ changes }) => {
        const res = await run("update", { changes });
        ctx.pointAt(res.updated);
        return res.errors?.length ? fail(`Updated ${res.updated.length}; failed:\n${res.errors.join("\n")}`) : text(`Updated ${res.updated.length}:\n${summarize(res.updated)}`);
      },
      { annotations: { destructiveHint: false } },
    ),
    tool(
      "arrange",
      "Tidy elements: align them, distribute them evenly, or lay them out as a row, column or grid with a gap.",
      {
        ids: z.array(z.string()).min(2).max(200),
        layout: z.enum(["row", "column", "grid", "align-left", "align-top", "align-center-x", "align-center-y", "distribute-x", "distribute-y"]),
        gap: z.number().min(0).max(1000).optional(),
        columns: z.number().int().min(1).max(20).optional(),
      },
      async (args) => {
        const res = await run("arrange", args);
        ctx.pointAt(res.updated);
        return text(`Arranged ${res.updated.length}.`);
      },
      { annotations: { destructiveHint: false } },
    ),
    tool(
      "group",
      "Group elements so they move together, or ungroup them. ids makes one group; groups makes several in one call (a list of id lists); addTo (an element or group id) adds ids to that element's existing group instead of wrapping a new group around it.",
      { ids: z.array(z.string()).min(1).max(200).optional(), groups: z.array(z.array(z.string()).min(1).max(200)).min(1).max(100).optional(), addTo: z.string().optional(), ungroup: z.boolean().optional() },
      async (args) => {
        if (!args.ids?.length === !args.groups?.length) return fail("Give either ids (one group) or groups (several).");
        if (args.addTo && (args.groups || args.ungroup)) return fail("addTo works with ids only.");
        const res = await run("group", args);
        return text(res.message);
      },
      { annotations: { destructiveHint: false } },
    ),
    tool(
      "delete_elements",
      "Delete elements by id (labels bound to them go too). Only delete the owner's elements when asked.",
      { ids: z.array(z.string()).min(1).max(500) },
      async ({ ids }) => {
        const res = await run("delete", { ids });
        return text(`Deleted ${res.deleted.length}${res.missing.length ? `; not found: ${res.missing.join(", ")}` : ""}.`);
      },
      { annotations: { destructiveHint: true } },
    ),
  ];
}
