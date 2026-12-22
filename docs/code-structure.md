# Code structure

Soft guidelines for this repo. They exist so that an agent (or a person) finds the
right code from file names and a grep, and reads a short file instead of a long one.
Break a rule when following it would make the code worse, and say why in the commit.

## Where things go

```
server/            Node, no framework
  main.js          entry: config, secrets, start, signals
  config.js        every setting and data path
  http/            the edge: app wiring, API routes, static files, WebSocket, Access, headers
  canvas/          scene storage and sync: store, merge rule, history, hub, scene text, library
  claude/          Claude sessions: agent (runs), session options, live drawing, lookups, guard
    tools/         Claude's canvas tools, one file per group (read, draw, research, …)
  projects/        the misc_claude clone and the agent-notes file
client/            React and Vite (Vite's root; index.html, main.jsx, styles.css)
  App.jsx          which canvas is open
  canvas/          one open canvas: Excalidraw, library, Claude's cursor
  net/             the server: REST (api.js) and the WebSocket sync
  sidebar/         Claude's sidebar
  ops/             the browser half of Claude's tools, one file per kind of op
  plugin-host/     runs the plugins (overlay, menu, shortcuts, paste)
plugins/<id>/      features built on top: manifest.js (shared) + client.jsx (browser)
prompts/           Claude's instructions
test/              mirrors server/ and plugins/; support/ holds shared setup
e2e/               browser test: run.mjs (harness) + scenarios/, one per area
docs/              guides like this one
```

The top level and `.github/`, `ci/`, `secrets-template/`, `docs/developer-guide.md` come from
the app template; keep their layout.

## Files

- **One concern per file, named for it.** `claude/tools/library.js` holds the library tools and
  nothing else. If you can't name a file without "and" or "utils", split it.
- **Aim for under 150 lines; above 250, split.** Not a hard limit: a long switch or table can
  stay whole. A class whose methods all share state can be longer; move self-contained parts
  out of it (see `claude/live-draw.js`, `claude/session.js`).
- **Start every file with one or two comment lines** saying what it is for and, if it is not
  obvious, what it is not for. That line is what an agent sees first.
- **A folder gets an `index.js` only when outside code imports the folder as one unit**
  (`client/ops/`, `server/claude/tools/`). The index maps names to files; it holds no logic.
- **Tests sit in the mirror path**: `server/canvas/library.js` → `test/canvas/library.test.js`.
  Browser behaviour goes in an `e2e/scenarios/` file for that area.
- **No new top-level folders** without updating this page and `AGENTS.md`.
- **After moving code between files, run `npm run lint`.** It catches a missing or unused import before the tests do.

## Names

- Folders are nouns for an area (`canvas`, `claude`, `projects`); files are the thing inside
  it (`store.js`, `session.js`). Avoid generic names: `utils`, `helpers`, `misc`, `common`.
- React components are `PascalCase.jsx`; everything else is `kebab-case.js`.
- Functions say what they do (`startQuery`, `refitLabel`); exports are named, not default
  (plugins and e2e scenarios are the exception: one default export each).

## Imports

- Import from the file that defines a thing, except through a folder's `index.js`.
- Layers point one way: `http` → `mcp`, `claude`, `canvas`, `projects`; `mcp` → `claude/tools`, `canvas`; `claude` → `canvas`,
  `projects`; `canvas` and `projects` import none of the others. In the client: `canvas` →
  `net`, `sidebar`, `plugin-host`; `sidebar` → `net`; `plugin-host` → `ops`, `plugins/`; `net` → `ops`; `ops` imports no React.
- Plugins reach app code only through `helpers` (from `client/ops/plugins.js`) and the
  manifest fields in `plugins/README.md`.

## Excalidraw

- Use the package's public API (`@excalidraw/excalidraw` exports and component props).
- Where the code relies on how Excalidraw behaves inside, put a comment starting with
  `EXCALIDRAW-INTERNAL:` saying what to re-check. `grep -rn EXCALIDRAW-INTERNAL` is the
  checklist for an upgrade; see `docs/upgrading-excalidraw.md`.
- Never edit files in `node_modules`, and don't fork or patch the package. Behaviour we want
  on top of Excalidraw is a plugin.

## Guide files for agents

- `AGENTS.md` at the root: the contract, a map of the folders and the gotchas. Pointers, not
  explanations; it is loaded into every session, so keep it short.
- A folder with its own rules gets a short `README.md` (like `plugins/README.md`). Long
  explanations go in `docs/`.
