// The owner's library on the canvas: one library for every canvas, kept on the server
// (Excalidraw loads it once and saves it on change), and installs from the library site.
import { api } from "../net/api.js";

export const ID = /^[a-z0-9-]{8,64}$/;
// EXCALIDRAW-INTERNAL: useHandleLibrary's hash handling (#addLibrary, #token); the e2e install check covers it.
// Back from libraries.excalidraw.com the hash is "#addLibrary=…&token=…" (then "#token=…"
// once imported), not a canvas id: stay on the canvas the owner left from.
export const libraryReturn = () => /(^|&)(addLibrary|token)=/.test(location.hash.slice(1));

export function canvasFromHash() {
  const id = location.hash.replace(/^#/, "");
  if (ID.test(id)) return id;
  const last = localStorage.getItem("lastCanvas");
  return libraryReturn() && last && ID.test(last) ? last : null;
}

// One library for every canvas, kept on the server. Excalidraw loads it once and
// saves it whenever it changes.
export const libraryAdapter = {
  load: async () => ({ libraryItems: (await api.library()).libraryItems }),
  save: async ({ libraryItems }) => { await api.saveLibrary(libraryItems); },
};
// Library installs come only from the official library site.
export const validateLibraryUrl = (url) => {
  try { const u = new URL(url); return u.protocol === "https:" && u.host === "libraries.excalidraw.com"; } catch { return false; }
};
