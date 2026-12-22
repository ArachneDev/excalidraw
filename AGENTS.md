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

Excalidraw 0.18.1 (the npm package) with a Claude helper. Read `README.md` first.

- **Flow.** The browser tab owns the drawing. Claude's tools (`server/tools.js`) ask the owner's open tab to carry out an op (`client/ops.js`): add, update, arrange, group, delete, diagram, mermaid, check, screenshot, placeholder or fill. The tab runs it with Excalidraw's own helpers and `CaptureUpdateAction.NEVER`, and returns the elements it touched. The server stores them and sends them to other tabs. With no tab open, a tool returns a clear error.
- **Merge rule.** `server/reconcile.js` is a port of upstream `data/reconcile.ts`. The package can't be imported in Node, so don't try.
- **Manual trigger.** Claude runs only after a `send` message. Never add timers or hooks that start a query on their own.
- **Lockdown.** The tool list is fixed in `server/agent.js` (`BUILTIN` plus `CANVAS_TOOL_NAMES`). Keep its order: changing it breaks the prompt cache. Web on/off is enforced in `server/guard.js`, never by changing the list. Add no Write, Edit or Bash tools. The only file Claude may change is `excalidraw-agent-notes.md`, through `update_agent_notes`.
- **Same prompt bytes.** `systemPrompt()` must give the same text for the same project and canvas. Per-request context (viewport, selection, web state) goes in the user message. A test checks this.
- **Git.** Use ssh.github.com:443 only (port 22 is blocked). The host keys are pinned in `server/github_known_hosts`.
- **Plugins** live in `plugins/<id>/` (`manifest.js` shared with the server, `client.jsx` for the browser) and are listed in `plugins/manifests.js` and `plugins/index.js`. Their state goes in elements' `customData`, never in separate storage. They use `helpers` from `client/ops.js`. Claude reaches them through one tool, `plugin_action`, so adding a plugin never adds tools. See `plugins/README.md`.
- **Library.** The browser owns it (Excalidraw's library adapter loads and saves it whole through `/api/library`); the server only stores it and lets Claude read and insert items. Installs come only from `https://libraries.excalidraw.com` (`validateLibraryUrl` and the CSP `connect-src`).
- **Tests.** Run `npm test` in a node:26-alpine container with `git`, never on the host. Name smoke containers `excalidraw-smoke-*`, and on this host use `podman --cgroup-manager=cgroupfs`.
