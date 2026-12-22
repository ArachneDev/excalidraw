// Lasting rules the owner asks Claude to remember.
import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { text, fail } from "./shared.js";

/** ctx and run: see index.js. */
export function notesTools(ctx, run) {
  return [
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
}
