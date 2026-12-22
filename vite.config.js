import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { cpSync } from "node:fs";

// Fonts are served from our own origin (window.EXCALIDRAW_ASSET_PATH = "/"), never a CDN.
const copyFonts = () => ({
  name: "copy-excalidraw-fonts",
  closeBundle() {
    cpSync("node_modules/@excalidraw/excalidraw/dist/prod/fonts", "dist/fonts", { recursive: true });
  },
});

// EXCALIDRAW-INTERNAL: the exact esm.sh template string; the Containerfile grep fails the build if it changes.
// Excalidraw's font loader adds https://esm.sh/... as a fallback after our own path
// (the copy inside @excalidraw/cli's layout module requests it too). Point it at our
// origin instead; the server maps /_esm/<pkg>/dist/prod/fonts/* to /fonts/*.
const noCdnFallback = () => ({
  name: "no-cdn-fallback",
  renderChunk(code) {
    // The fallback is a template literal (`https://esm.sh/${pkg}@${version}/dist/prod/`) used as a
    // URL base, so it needs a full origin. Any other esm.sh string fails the Containerfile check.
    const from = "`https://esm.sh/${", to = "`${globalThis.location.origin}/_esm/${";
    return code.includes(from) ? { code: code.replaceAll(from, to), map: null } : null;
  },
});

export default defineConfig({
  root: "client",
  plugins: [react(), copyFonts(), noCdnFallback()],
  define: { "process.env.IS_PREACT": JSON.stringify("false") },
  build: { outDir: "../dist", emptyOutDir: true, chunkSizeWarningLimit: 6000, sourcemap: false },
});
