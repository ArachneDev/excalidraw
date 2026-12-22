// Background lookups: start one with a placeholder, list their state.
import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { text, fail } from "./shared.js";

/** ctx and run: see index.js. */
export function researchTools(ctx, run) {
  return [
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
  ];
}
