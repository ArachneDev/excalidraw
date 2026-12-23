# Container contract for this app

This app is hosted as a container by a shared platform. The platform does not care what is inside the image, only that it follows this contract. Keep it true when you change the code.

This is a copy. The source is the container contract in the platform's blueprint, which is private; a weekly check there compares the version below with the blueprint's and flags a difference. Change the text here only when the platform changes the contract.

Contract version: 235db985147e

- **Port.** Listen on `PORT` (default 3000), above 1024.
- **Variables.** List every variable the app reads in `.env.example`, one `# description` line each.
- **Secrets.** Read app secrets only from `/run/secrets/app.json`. Pass each value to the code that needs it; never export it to the environment, log it or put it in the image or a build argument. A missing key is a clear start-up error. Never commit a real secret; `ci/app.json` holds fake values only.
- **Public address.** Build absolute and redirect URLs from `PUBLIC_URL`, not from the request. Trust the proxy headers.
- **Health.** `/healthz` returns 2xx with the build version: keep `ARG VERSION` and `ENV VERSION` in the `Containerfile`.
- **Hardened runtime.** The image runs with a read-only root, no capabilities and a memory limit. Write temporary files under `/tmp`. State any exception and why in the README.
- **Non-root.** End the `Containerfile` with a numeric `USER` above 0.
- **Persistence.** List every path that must persist under Volumes in the README. Run schema migrations on start-up.
- **No hardcoding.** No hostnames, IDs or keys in the code. Keep env files, keys and local data in `.gitignore` and `.dockerignore`.
- **README.** Keep sections Port, Volumes, Dependencies and Memory true; the pipeline fails without them.

Check your change: open a pull request. The pipeline builds the image, runs it under these limits, scans it and names any broken line with its fix.

## Release

1. Merge to `main`, then push a tag `vX.Y.Z` on that commit. Check: `ghcr.io/arachnedev/<repo>:vX.Y.Z` exists.
2. Production follows only when `.github/workflows/release.yml` has `promote: true` and `production-url: https://<first hostname>/healthz` (the app-pipeline README, "Release channels"), and the repo's `production` Environment has the owner as required reviewer. If either is missing, ask the owner: without the reviewer, `:prod` moves unapproved. The tag then waits for the owner's approval; after it, the job moves `:prod` and moves it back if `/healthz` fails.

## Secrets

- A value lives in the `ArachneDev/<stack>-secrets` repo, set with `./set-secret NAME` as its README shows. The developer or owner types it at a hidden prompt; never print, commit or ask for one.
- In code: read the key from `/run/secrets/app.json`, as the contract says, and add a fake value for it to `ci/app.json`.
- Hosting a new secret's repo, or giving an app secrets the first time, is done in `infra` (`docs/runbook/app-secrets.md`).

## This app

Excalidraw 0.18.1 (the npm package) with a Claude helper. `README.md` says what it does;
`docs/code-structure.md` says where code goes (read it before adding files);
`docs/upgrading-excalidraw.md` covers Excalidraw upgrades; `plugins/README.md` covers plugins.

Map: `server/http` (routes, WebSocket, Access), `server/canvas` (storage, sync, library),
`server/claude` (sessions, tools in `tools/`, lookups, guard), `server/mcp` (the claude.ai connector:
the same tool groups behind `/mcp`), `server/projects` (notes repo),
`client/canvas` (the Excalidraw wrapper), `client/ops` (the browser half of Claude's tools),
`client/net`, `client/sidebar`, `client/plugin-host`, `plugins/<id>`, `test/` (mirrors `server/`), `e2e/scenarios`.

Gotchas:

- **Flow.** The browser tab owns the drawing. Claude's tools (`server/claude/tools/`) ask the owner's open tab to run an op (`client/ops/`), which commits with `CaptureUpdateAction.NEVER` and returns the touched elements; the server stores them and sends them to other tabs. With no tab open, a tool returns a clear error.
- **Connector (`/mcp`).** It skips Cloudflare Access and checks `MCP_TOKEN` itself (`server/http/mcp.js`); keep that check in front of every MCP request. A new canvas tool reaches the connector only if its group is in `GROUPS` in `server/mcp/tools.js`; don't add `research`, `notes` or `plugins` there.
- **Merge rule.** `server/canvas/reconcile.js` is a port of upstream `data/reconcile.ts`. The package can't be imported in Node, so don't try.
- **Manual trigger.** Claude runs only after a `send` message. Never add timers or hooks that start a query on their own.
- **Lockdown.** Built-in tools are fixed in `server/claude/session.js` (`BUILTIN`), canvas tools in `server/claude/tools/index.js`. Web on/off is enforced in `server/claude/guard.js`, never by changing the list. Add no Write, Edit or Bash tools; `edit_image` runs ImageMagick with arguments built from checked steps, under `server/claude/imagemagick/policy.xml` (never pass Claude's text through to `magick`). The only file Claude may change is `excalidraw-agent-notes.md`, through `update_agent_notes`. Fetches (`find_images`, `add_image`, `import_scene`, `library_add`) go only through `fetchPublic` in `server/claude/public-fetch.js` (https, public addresses, 8 MB).
- **Ids reused after a delete.** `Scene.put` (`client/ops/scene.js`) gives a new element a version above the tombstone's; without that the server and other tabs keep the deleted copy. `live()` (server) and `visible()` (client) leave out label text whose shape is deleted.
- **Same prompt bytes.** `systemPrompt()` must give the same text for the same project and canvas. Per-request context goes in the user message. A test checks this.
- **Git.** ssh.github.com:443 only (port 22 is blocked); host keys pinned in `server/projects/github_known_hosts`.
- **Plugins.** State in elements' `customData`, never separate storage. App code only through `helpers` (`client/ops/plugins.js`). Claude reaches every plugin through one tool, `plugin_action`.
- **Library.** The browser owns it (Excalidraw's adapter, `/api/library`); installs only from `https://libraries.excalidraw.com` (`validateLibraryUrl` and CSP `connect-src`).
- **Excalidraw internals.** Mark any reliance on them with `EXCALIDRAW-INTERNAL:`; never patch the package.
- **Tests.** `npm run lint`, `npm test` and `e2e/run.mjs` in a node:26-alpine container, never on the host. Name containers `excalidraw-smoke-*`; on this host use `podman --cgroup-manager=cgroupfs`.
