// The canvas tools for Claude chat (the claude.ai connector), as one MCP server per
// request. They are the sidebar agent's own tool groups: each call names its canvas,
// gets a context bound to that canvas's agent, and runs the same handler. Writes need
// the owner's open tab (Excalidraw measures text there); without one, Claude is told
// to ask the owner to open the link.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { readTools } from "../claude/tools/read.js";
import { drawTools } from "../claude/tools/draw.js";
import { imageTools } from "../claude/tools/images.js";
import { libraryTools } from "../claude/tools/library.js";
import { sceneFileTools } from "../claude/tools/scene-files.js";
import { fail, logFailure } from "../claude/tools/shared.js";
import { canvasTools, canvasLink, resolveCanvas } from "./canvases.js";

const GROUPS = [readTools, drawTools, imageTools, sceneFileTools, libraryTools];
const BURST_MS = 10 * 60_000; // a new snapshot and chat line after this long without a chat write

const INSTRUCTIONS = `Tools for the owner's Excalidraw whiteboards at draw.doublew.nu.
- Start with list_canvases, or create_canvas for a new one. Every other tool takes "canvas" (id or exact name).
- Drawing runs in the owner's open browser tab. If a tool says no tab is open, give the owner the canvas link and ask them to open it, then retry.
- Read before you add: get_scene for what is there, find_space for a free spot. Group a topic's work in one frame titled after it.
- Style: short labels, one accent colour for what matters, about 80 px between connected shapes. Check your work with get_screenshot or check_layout.
- Pictures: find_images searches free picture libraries; add_image takes a picture URL or a web page; get_image returns a placed picture at its own resolution. Credit CC BY / BY-SA pictures in a small text under them.
- get_scene detail: ids (ids and links), text (full text), full (style and last change). group takes several groups at once, or addTo to join an existing group.
- Later elements in one add_elements call are drawn on top; update_elements can change layer, lock, text colour, alignment, font, line width and roughness.
- Files: export_canvas (.excalidraw or SVG, a frame at a time for big canvases), import_scene (.excalidraw JSON or URL), library_add (a .excalidrawlib link).`;

/** The tools as built for one canvas: { name: definition }. */
function toolsFor(ctx) {
  const run = (op, args, slow = false) => ctx.op(op, args, { slow });
  return Object.fromEntries(GROUPS.flatMap((g) => g(ctx, run)).map((t) => [t.name, t]));
}

export function makeMcpServer({ config, store, history, hub, library, agentFor }) {
  const lastWrite = new Map(); // canvasId -> time of the last chat write

  function contextFor(id) {
    const agent = agentFor(id);
    return {
      agent,
      ctx: {
        canvas: () => agent.canvas(),
        op: (op, args, o) => {
          if (!hub.driver(id)) throw new Error(noTab(id));
          return agent.op(op, args, o);
        },
        streamed: { wait: async () => {}, applied: new Set(), confirm() {} },
        library,
        pointAt: (l) => agent.pointAt(l),
        root: () => agent.emptyDir, // no project files over the connector
        webEnabled: () => true,
        addFile: (f) => agent.addFile(f),
      },
    };
  }

  const noTab = (id) => `No browser tab is open on canvas "${store.open(id).meta.name}". Ask the owner to open ${canvasLink(config, id)} and then try again.`;

  /** The first write of a burst: a history snapshot (so it can be undone) and one line in the canvas chat. */
  function beforeWrite(id, agent) {
    const now = Date.now();
    const last = lastWrite.get(id) || 0;
    lastWrite.set(id, now);
    if (now - last < BURST_MS) return;
    history.snapshot(agent.canvas(), "Claude chat (connector)");
    hub.broadcast(id, { t: "historyChanged" });
    agent.log({ role: "system", text: "Claude chat is drawing on this canvas (connector). Undo it from History." });
  }

  // Names, descriptions and schemas come from one build with a placeholder context.
  const shapes = Object.values(toolsFor({ op: async () => {}, canvas: () => null, streamed: {}, pointAt() {}, root: () => "", webEnabled: () => true, addFile() {}, library }));

  return function build() {
    const server = new McpServer({ name: "excalidraw", version: config.version }, { instructions: INSTRUCTIONS });
    for (const t of canvasTools({ config, store, hub })) server.registerTool(t.name, t.config, t.handler);
    for (const def of shapes) {
      const readOnly = !!def.annotations?.readOnlyHint;
      server.registerTool(def.name, {
        description: def.description,
        inputSchema: { canvas: z.string().min(1).max(200).describe("Canvas id or exact name (see list_canvases)"), ...def.inputSchema },
        annotations: def.annotations,
      }, async ({ canvas, ...args }, extra) => {
        try {
          const id = resolveCanvas(store, canvas);
          const { agent, ctx } = contextFor(id);
          if (!readOnly) {
            if (!hub.driver(id)) return fail(noTab(id));
            beforeWrite(id, agent);
          }
          const res = await toolsFor(ctx)[def.name].handler(args, extra);
          if (res?.isError) logFailure(`chat:${def.name}`, res.content?.[0]?.text);
          return res;
        } catch (err) {
          logFailure(`chat:${def.name}`, err.message);
          return fail(err.message);
        }
      });
    }
    return server;
  };
}
