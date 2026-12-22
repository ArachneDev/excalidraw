// Every plugin's manifest. The server reads these for Claude (prompt, plugin_action,
// get_scene); the browser loads each plugin's client module from plugins/index.js.
import collapse from "./collapse/manifest.js";
import pasteLinks from "./paste-links/manifest.js";

export const MANIFESTS = [collapse, pasteLinks];
