// The browser half of Claude's canvas tools. Runs in the owner's tab because
// Excalidraw needs the page to measure text and keep labels and bindings right.
// Every op commits with CaptureUpdateAction.NEVER (Claude's edits stay out of the
// owner's undo history) and returns the elements it touched, for the server.
// One file per kind of op; this file only maps op names to them.
import { add, update, del } from "./edit.js";
import { arrange, group } from "./arrange.js";
import { diagram, mermaid } from "./diagram.js";
import { check, screenshot } from "./check.js";
import { exportSvg } from "./export.js";
import { placeholder, fill } from "./lookup.js";
import { insertLibrary, addLibrary } from "./library.js";
import { image, replaceImage } from "./image.js";
import { plugin } from "./plugins.js";

export { helpers, registerPlugins } from "./plugins.js";

const OPS = { add, update, delete: del, arrange, group, diagram, mermaid, check, screenshot, placeholder, fill, insertLibrary, addLibrary, exportSvg, image, replaceImage, plugin };

export async function runOp(api, op, args) {
  if (!api) throw new Error("The canvas isn't ready in the browser yet.");
  const fn = OPS[op];
  if (!fn) throw new Error(`unknown op ${op}`);
  return fn(api, args || {});
}
