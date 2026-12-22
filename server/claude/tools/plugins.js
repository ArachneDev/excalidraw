// Plugins' actions for Claude (one tool, plugin_action) and the prompt section about them.
import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { MANIFESTS } from "../../../plugins/manifests.js";
import { text, fail } from "./shared.js";
import { live } from "../../canvas/scene.js";

// Plugin actions Claude may call, fixed per build (the tool list and prompt stay byte-stable).
export const PLUGIN_ACTIONS = MANIFESTS.flatMap((m) => Object.entries(m.agent?.actions || {}).map(([name, a]) => ({ plugin: m.id, name, ...a })));

export function pluginTools(ctx, run) {
  return PLUGIN_ACTIONS.length ? [
    tool(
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
    ),
  ] : [];
}

/** The prompt section on plugins: same bytes for a given build. */
export function pluginPrompt() {
  const about = MANIFESTS.filter((m) => m.agent?.about).map((m) => `- **${m.name}** (${m.id}): ${m.agent.about}`);
  return about.length ? `# Plugins\n\nThis canvas has plugins. Call their actions with \`plugin_action\`.\n${about.join("\n")}` : "";
}

