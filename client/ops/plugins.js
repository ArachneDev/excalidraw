// The plugins' side of the ops: the helpers they get, their registry, and Claude's plugin_action.
import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import { setFrame } from "./elements.js";
import { rerouteArrows } from "./geometry.js";
import { Scene, bbox, live } from "./scene.js";
import { measure, refitLabel, setText, wrap } from "./text.js";

// Plugins (plugins/*/client.jsx) get these helpers instead of reaching into the op files.
export const helpers = { Scene, setText, refitLabel, rerouteArrows, setFrame, measure, wrap, bbox, live, CaptureUpdateAction };
export let plugins = [];
export function registerPlugins(list) { plugins = list; }

/** Claude's plugin_action: run a plugin's action in this tab. */
export async function plugin(api, { plugin: id, action, args }) {
  const p = plugins.find((x) => x.id === id);
  if (!p) throw new Error(`no plugin ${id}`);
  const fn = p.actions?.[action];
  if (!fn) throw new Error(`plugin ${id} has no action ${action}`);
  const res = await fn(api, args || {}, helpers);
  return { message: res?.message || "done", elements: res?.elements || [], ids: res?.ids || [] };
}
