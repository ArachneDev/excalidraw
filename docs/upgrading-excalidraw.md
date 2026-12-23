# Upgrading Excalidraw

Excalidraw comes from npm (`@excalidraw/excalidraw`, pinned in `package.json`), not from a
fork, and no file of it is patched. An upgrade is a version bump plus checks. Our own
features sit on top as plugins, so they don't conflict with upstream changes.

## Steps

1. Read the release notes from the current version up to the new one. Look for renamed
   exports, changed props and changed element fields.
2. Bump `@excalidraw/excalidraw` in `package.json` and refresh the lockfile in a container
   (`npm install`, never on the host).
3. Go through every coupling point: `grep -rn EXCALIDRAW-INTERNAL server client plugins vite.config.js`.
   Each comment says what to re-check. The list as of 0.18.1:

   | Where | What depends on Excalidraw |
   |---|---|
   | `server/canvas/reconcile.js` | a port of `data/reconcile.ts` (the merge rule); diff it against the new file |
   | `client/ops/text.js` | font ids and how labels are sized inside ellipses and diamonds |
   | `server/canvas/checks.js` | the bound-text inner box of ellipses and diamonds, as in `client/ops/text.js` |
   | `server/canvas/scene.js` | font ids (`FONT_NAMES`) |
   | `client/ops/elements.js` | frames made from skeletons |
   | `client/ops/diagram.js` | output of `@excalidraw/cli`'s layout module, restored for this version |
   | `client/ops/image.js` | image skeletons, `BinaryFileData` fields, image `status`, the image `crop` field |
   | `client/ops/check.js` | `exportToBlob`/`exportToCanvas` (renamed `exportScene` upstream, #12347); `exportToCanvas` draws `getCommonBounds` of the elements with `exportPadding` 0; `frameRendering.name` is turned off and a transparent marker rectangle pins the bounds |
   | `client/ops/layers.js` | `updateScene` re-assigning fractional indices to reordered elements with `index: null` (`syncInvalidIndices`) |
   | `client/ops/library.js` | `updateLibrary` taking a Blob (v1 and v2 library files); `BinaryFileData` for imported pictures |
   | `vite.config.js`, `server/http/static.js` | the esm.sh font fallback string and the path it requests |
   | `client/canvas/library.js` | `useHandleLibrary`'s `#addLibrary` / `#token` hash handling |
   | `client/plugin-host/PluginHost.jsx` | Excalidraw listening for paste on `document` |
   | `plugins/collapse/client.jsx` | scene-to-screen math and appState field names |

4. Run the tests and the browser test (README, "CI"). The browser test covers each point
   above; the Containerfile fails the build if any CDN address shows up in the bundle.
5. Look at the screenshots the browser test writes (labels inside shapes, the collapse
   button, pasted links) before you release.

## When something breaks

- Fix it in our code at the tagged spot, not by patching the package.
- If a coupling point is no longer needed (upstream now does it), delete our code and its
  tag rather than keeping both.
- New reliance on Excalidraw internals gets an `EXCALIDRAW-INTERNAL:` comment and a row above.

## @excalidraw/cli

`@excalidraw/cli` (pinned) supplies the diagram layout, Mermaid conversion and layout check.
It bundles its own, newer Excalidraw copy. Upgrade it separately and re-run the diagram and
mermaid checks in `e2e/scenarios/ops.mjs`.
