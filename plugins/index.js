// The browser half of every plugin. Add a plugin here and in manifests.js.
import collapse from "./collapse/client.jsx";
import pasteLinks from "./paste-links/client.jsx";

export const PLUGINS = [collapse, pasteLinks];
