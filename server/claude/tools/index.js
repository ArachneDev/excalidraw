// Claude's canvas tools, as an in-process MCP server. One instance per session, fixed
// to that session's canvas and project: no shared "current canvas". Reads are answered
// on the server; every write runs in the owner's open tab (client/ops/), where
// Excalidraw measures text and keeps bindings valid. Each group is its own file.
import { createSdkMcpServer } from "@anthropic-ai/claude-agent-sdk";
import { fail, logFailure } from "./shared.js";
import { readTools } from "./read.js";
import { drawTools } from "./draw.js";
import { researchTools } from "./research.js";
import { libraryTools } from "./library.js";
import { imageTools } from "./images.js";
import { sceneFileTools } from "./scene-files.js";
import { pluginTools, PLUGIN_ACTIONS } from "./plugins.js";
import { notesTools } from "./notes.js";

export { pluginPrompt } from "./plugins.js";
export const CANVAS_SERVER = "canvas";
export const toolName = (n) => `mcp__${CANVAS_SERVER}__${n}`;

/**
 * ctx: {
 *   canvas(): the open canvas { id, elements: Map, meta }
 *   op(op, args, {slow}): run in the tab, resolves with its result
 *   streamed: { wait(): Promise, applied: Set<id>, confirm(ids) }  elements drawn while Claude was writing
 *   research: { start(args), status() }
 *   notes: { update(edit) }
 *   library: Library (server/library.js)
 *   pointAt(elements)  move Claude's cursor
 *   root(): the project folder; webEnabled(): the chat's web toggle
 *   addFile(file): store a picture and send it to the other tabs
 * }
 */
export function makeCanvasServer(ctx) {
  const run = (op, args, slow = false) => ctx.op(op, args, { slow });
  const tools = [readTools, drawTools, imageTools, sceneFileTools, researchTools, libraryTools, pluginTools, notesTools].flatMap((group) => group(ctx, run));

  // Errors thrown by a write become readable tool errors, so Claude can react. Every
  // failed call is also logged (message only, never the inputs) for debugging.
  const wrapped = tools.map((t) => ({
    ...t,
    handler: async (args, extra) => {
      try {
        const res = await t.handler(args, extra);
        if (res?.isError) logFailure(t.name, res.content?.[0]?.text);
        return res;
      } catch (err) {
        logFailure(t.name, err.message);
        return fail(err.message);
      }
    },
  }));

  return createSdkMcpServer({ name: CANVAS_SERVER, version: "1.0.0", tools: wrapped });
}

export const CANVAS_TOOL_NAMES = [
  "get_scene", "find_space", "check_layout", "get_screenshot",
  "add_elements", "add_diagram", "add_mermaid", "find_images", "add_image", "get_image", "edit_image", "export_canvas", "import_scene", "update_elements", "arrange", "group", "delete_elements",
  "research", "research_status", "library_list", "library_add", "insert_library_item",
  ...(PLUGIN_ACTIONS.length ? ["plugin_action"] : []), "update_agent_notes",
].map(toolName);
