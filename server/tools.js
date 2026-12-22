// The canvas tools Claude uses, as an in-process MCP server. One instance per
// session, fixed to that session's canvas and project: no shared "current canvas".
// Reads are answered on the server; every write runs in the owner's open tab,
// where Excalidraw measures text and keeps bindings valid.
import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { describe, live, bounds, unionBounds, findSpace } from "./scene.js";
import { MANIFESTS } from "../plugins/manifests.js";

// Plugin actions Claude may call, fixed per build (the tool list and prompt stay byte-stable).
const PLUGIN_ACTIONS = MANIFESTS.flatMap((m) => Object.entries(m.agent?.actions || {}).map(([name, a]) => ({ plugin: m.id, name, ...a })));

export const CANVAS_SERVER = "canvas";
export const toolName = (n) => `mcp__${CANVAS_SERVER}__${n}`;

const text = (s) => ({ content: [{ type: "text", text: s }] });
const fail = (s) => ({ content: [{ type: "text", text: s }], isError: true });

const point = z.tuple([z.number(), z.number()]);
const color = z.string().regex(/^(#[0-9a-fA-F]{3,8}|transparent)$/);

export const elementSchema = z.object({
  id: z.string().min(1).max(64).describe("Unique, short, meaningful id, e.g. risk-1"),
  type: z.enum(["rectangle", "ellipse", "diamond", "text", "arrow", "line", "frame"]),
  x: z.number().optional(),
  y: z.number().optional(),
  width: z.number().positive().optional(),
  height: z.number().positive().optional(),
  text: z.string().max(5000).optional().describe("For type text: the text"),
  label: z.string().max(2000).optional().describe("Text inside a shape, or on an arrow"),
  name: z.string().max(200).optional().describe("For type frame: the frame title"),
  start: z.string().optional().describe("For arrows: id of the element the arrow starts at"),
  end: z.string().optional().describe("For arrows: id of the element the arrow ends at"),
  points: z.array(point).min(2).max(50).optional().describe("For free arrows and lines: points relative to x,y"),
  frame: z.string().optional().describe("Id of the frame this element belongs in"),
  strokeColor: color.optional(),
  backgroundColor: color.optional(),
  fillStyle: z.enum(["solid", "hachure", "cross-hatch"]).optional(),
  strokeStyle: z.enum(["solid", "dashed", "dotted"]).optional(),
  fontSize: z.number().min(8).max(120).optional(),
  textAlign: z.enum(["left", "center", "right"]).optional(),
  link: z.string().max(2000).optional(),
  source: z.string().max(500).optional().describe("Note path or URL this element is based on"),
});

const changeSchema = z.object({
  id: z.string(),
  text: z.string().max(5000).optional().describe("New text (text element) or new label (shape)"),
  x: z.number().optional(),
  y: z.number().optional(),
  width: z.number().positive().optional(),
  height: z.number().positive().optional(),
  strokeColor: color.optional(),
  backgroundColor: color.optional(),
  strokeStyle: z.enum(["solid", "dashed", "dotted"]).optional(),
  fontSize: z.number().min(8).max(120).optional(),
  frame: z.string().nullable().optional(),
  link: z.string().max(2000).nullable().optional(),
  source: z.string().max(500).optional(),
});

/**
 * ctx: {
 *   canvas(): the open canvas { id, elements: Map, meta }
 *   op(op, args, {slow}): run in the tab, resolves with its result
 *   streamed: { wait(): Promise, applied: Set<id>, confirm(ids) }  elements drawn while Claude was writing
 *   research: { start(args), status() }
 *   notes: { update(edit) }
 *   library: Library (server/library.js)
 *   pointAt(elements)  move Claude's cursor
 * }
 */
export function makeCanvasServer(ctx) {
  const summarize = (els) => els.map((e) => `${e.id} ${e.type} @${Math.round(e.x)},${Math.round(e.y)} ${Math.round(e.w)}x${Math.round(e.h)}`).join("\n");

  const run = async (op, args, slow = false) => {
    try {
      const result = await ctx.op(op, args, { slow });
      return result;
    } catch (err) {
      throw new Error(err.message);
    }
  };

  const tools = [
    tool(
      "get_scene",
      "Read the canvas as compact text: one line per element with id, type, position, size, label, frame, groups and arrow ends. Filter by ids or a region; detail 'full' adds colors, links and sources.",
      {
        ids: z.array(z.string()).max(500).optional(),
        region: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }).optional(),
        detail: z.enum(["normal", "full"]).optional(),
      },
      async ({ ids, region, detail }) => {
        let els = live(ctx.canvas().elements);
        if (ids?.length) {
          const want = new Set(ids);
          els = els.filter((e) => want.has(e.id) || (e.containerId && want.has(e.containerId)));
        }
        if (region) els = els.filter((e) => { const b = bounds(e); return b.x < region.x + region.w && b.x + b.w > region.x && b.y < region.y + region.h && b.y + b.h > region.y; });
        return text(els.length ? describe(els, { detail }) : "(no elements)");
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
      "add_elements",
      "Create elements: shapes with labels, text, frames, arrows between ids (start/end). Shapes need x, y, width, height. Elements appear on the canvas while you write them. Returns each element's final position and size.",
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
        const all = elements.map((e) => e.id);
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
      "Change existing elements: text or label, position, size, colors, frame, link. Moving a shape moves its label and re-routes arrows bound to it.",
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
      "Group elements so they move together, or ungroup them.",
      { ids: z.array(z.string()).min(1).max(200), ungroup: z.boolean().optional() },
      async (args) => {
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
    tool(
      "check_layout",
      "Check the layout for text that doesn't fit, arrows through shapes, overlapping shapes and labels. Limit it to a frame or ids. Fix what it reports.",
      { frameId: z.string().optional(), ids: z.array(z.string()).max(500).optional() },
      async (args) => {
        const res = await run("check", args, true);
        return text(res.issues.length ? `${res.issues.length} issue(s):\n${res.issues.join("\n")}` : "No layout issues found.");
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
    tool(
      "research",
      "Look something up in the background while you keep drawing. Draws a 'Looking up…' placeholder at the given spot (or reuses an element). fill 'auto' writes the answer into the placeholder by itself; fill 'agent' sends it back to you to place. Use for anything needing several notes or the web.",
      {
        question: z.string().min(3).max(1000),
        placeholder: z.union([
          z.object({ x: z.number(), y: z.number(), w: z.number().optional(), h: z.number().optional(), frame: z.string().optional() }),
          z.object({ elementId: z.string() }),
        ]),
        fill: z.enum(["auto", "agent"]),
        maxChars: z.number().int().min(20).max(4000).optional(),
      },
      async (args) => {
        try {
          const job = await ctx.research.start(args);
          return text(`Lookup ${job.id} started; placeholder ${job.placeholderId}. ${args.fill === "auto" ? "It fills itself in." : "You'll get the result in a message."}`);
        } catch (err) {
          return fail(err.message);
        }
      },
    ),
    tool(
      "research_status",
      "List this run's lookups and their state.",
      {},
      async () => text(ctx.research.status() || "No lookups."),
      { annotations: { readOnlyHint: true } },
    ),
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
    ...(PLUGIN_ACTIONS.length ? [tool(
      "plugin_action",
      `Run an action from one of the app's plugins. Available:\n${PLUGIN_ACTIONS.map((a) => `- ${a.plugin}.${a.name} ${a.args}: ${a.description}`).join("\n")}`,
      {
        plugin: z.enum([...new Set(PLUGIN_ACTIONS.map((a) => a.plugin))]),
        action: z.string().min(1).max(60),
        args: z.record(z.string(), z.any()).optional(),
      },
      async ({ plugin, action, args }) => {
        if (!PLUGIN_ACTIONS.some((a) => a.plugin === plugin && a.name === action)) return fail(`Plugin ${plugin} has no action ${action}.`);
        const res = await run("plugin", { plugin, action, args: args || {} });
        if (res.ids?.length) ctx.pointAt(live(ctx.canvas().elements).filter((e) => res.ids.includes(e.id)));
        return text(res.message);
      },
      { annotations: { destructiveHint: false } },
    )] : []),
    tool(
      "update_agent_notes",
      "Save, change or remove a lasting rule the owner asked you to remember. scope 'canvas' = this canvas only, 'project' = every canvas in this project. Only when the owner asks.",
      { scope: z.enum(["canvas", "project"]), action: z.enum(["add", "replace", "remove"]), text: z.string().max(500).optional(), match: z.string().max(200).optional().describe("For replace/remove: part of the existing rule") },
      async (edit) => {
        try {
          const res = await ctx.notes.update(edit);
          return res.ok ? text(res.message) : fail(res.message);
        } catch (err) {
          return fail(`Couldn't save the note: ${err.message}`);
        }
      },
      { annotations: { destructiveHint: true } },
    ),
  ];

  // Errors thrown by a write become readable tool errors, so Claude can react.
  const wrapped = tools.map((t) => ({
    ...t,
    handler: async (args, extra) => {
      try {
        return await t.handler(args, extra);
      } catch (err) {
        return fail(err.message);
      }
    },
  }));

  return createSdkMcpServer({ name: CANVAS_SERVER, version: "1.0.0", tools: wrapped });
}

export const CANVAS_TOOL_NAMES = [
  "get_scene", "find_space", "add_elements", "add_diagram", "add_mermaid", "update_elements", "arrange", "group",
  "delete_elements", "check_layout", "get_screenshot", "research", "research_status",
  "library_list", "insert_library_item", ...(PLUGIN_ACTIONS.length ? ["plugin_action"] : []), "update_agent_notes",
].map(toolName);

/** The prompt section on plugins: same bytes for a given build. */
export function pluginPrompt() {
  const about = MANIFESTS.filter((m) => m.agent?.about).map((m) => `- **${m.name}** (${m.id}): ${m.agent.about}`);
  return about.length ? `# Plugins\n\nThis canvas has plugins. Call their actions with \`plugin_action\`.\n${about.join("\n")}` : "";
}

export { unionBounds };
