# excalidraw

A private Excalidraw (0.18.1, the npm package) with Claude as a helper in a sidebar. You draw. When you press Send, Claude reads the canvas and edits it live: you see elements appear while it writes them, and its cursor shows where it works. Claude does nothing and uses no tokens until you press Send.

- **Owner only.** It sits behind Cloudflare Access, and the app checks the Access token itself on every request and on the WebSocket upgrade.
- **Canvases** are stored on the server, with a switcher, rename, duplicate and trash.
- **Projects** are the top-level folders of `wilmerwennberg98/misc_claude`. Claude works inside the chosen folder: it reads its `.md` notes and nothing outside it. Changing the project, or pressing New chat, starts a fresh session.
- **Lookups** run in the background. Claude draws a "⏳ Looking up…" placeholder, a separate short Claude query reads the notes (or the web, if you turned it on), and the result fills the placeholder or goes back to Claude.
- **Rules.** Say "remember…" and Claude saves a rule to `<project>/excalidraw-agent-notes.md`, for the whole project or this canvas only. The file is committed and pushed to misc_claude.
- **Library.** One Excalidraw library shared by every canvas, saved on the server. Import `.excalidrawlib` files, or use "Browse libraries" in the Library panel to install from libraries.excalidraw.com. Claude can list the library and place items from it.
- **Pictures.** Claude places PNG, JPEG, GIF and WebP pictures (up to 8 MB) from the project folder, or from an https URL when web is on for the chat: a picture, or a page (Claude gets the pictures on it, the page's preview image first, and picks one). With Web on, Claude can also search for pictures (`find_images`) in Wikimedia Commons and Openverse: free, no key, each result with its creator and licence. (Google's image search API is closed to new users and ends on 2027-01-01.) The server loads and checks each one (by content, no SVG; URLs only to public addresses, checked again when the connection opens so a DNS change can't point a fetch at the LAN: `server/claude/public-fetch.js`) and stores it with the canvas.
- **Files and libraries.** Claude can export the canvas, a frame or some elements as a `.excalidraw` file or SVG (`export_canvas`), add the elements of a `.excalidraw` file (`import_scene`, pasted or from an https URL with Web on), install a library from a `.excalidrawlib` link (`library_add`, Web on, needs the open tab), and read a placed picture at its own resolution (`get_image`; over the connector a picture larger than about 100 KB comes scaled down, because claude.ai limits a tool result to about 150,000 characters).
- **Picture edits.** Claude can edit a placed picture with `edit_image`: make a plain background transparent (with a soft edge), trim, crop (in percent or pixels), resize, rotate, flip, round the corners, add a drop shadow, padding or a border, adjust brightness, contrast and saturation, auto-level, grayscale, invert, tint, line art, opacity, flatten, sharpen or blur. Pictures are turned upright and edited at most 3000 px a side. ImageMagick does the work on the server with fixed arguments (Claude gets no shell) under our own deny-by-default policy (`server/claude/imagemagick/policy.xml`): PNG, JPEG, GIF and WebP only, no external programs, 256 MiB and 30 s per edit.
- **Plugins** add features without changing Excalidraw (`plugins/`, see `plugins/README.md`). The first: **collapse long text**. A box or text shrinks to its first line with "⋯ N more lines"; toggle it with the ▸/▾ button beside it, Alt+C, or the main menu. Claude sees the full text and can collapse or expand boxes too. The second: **keep links when pasting**. Text copied from a web page keeps its links; each linked line becomes its own text element with that link (in blue), grouped with the rest.
- **Dark mode** by default. Switching the theme in the main menu is remembered in that browser.
- **Undo Claude's last run** and a snapshot history. Stop interrupts a run. Model choice: Sonnet 5.5 by default, or Opus 5.5. Web search is a toggle.

The code: `server/` (Node, no framework), `client/` (React and Vite), `plugins/` (features built on top), `prompts/` (Claude's instructions). See `AGENTS.md` for how the parts fit.

## Port

3000 (`PORT` overrides it). `/healthz` returns `ok <version>` and needs no Access token. Every other path, and the WebSocket at `/ws`, returns 403 without a valid Access token for this app.

## Volumes

`/data` (`DATA_DIR`), made at start-up:

| Path | What | Back up |
|---|---|---|
| `/data/canvases` | `<id>.excalidraw` scenes (images embedded) and `<id>.meta.json` | yes |
| `/data/files` | image files | yes |
| `/data/history` | snapshots taken before each Claude run (the newest 50, plus one a day) | yes |
| `/data/library` | the shared Excalidraw library (`library.excalidrawlib`) | yes |
| `/data/chats`, `/data/trash`, `/data/usage.json` | the chat logs, deleted canvases and daily token totals | optional |
| `/data/repo` | the misc_claude clone; re-cloned when missing | no |
| `/data/claude` | Claude session files, so a chat survives a restart | no |

## Dependencies

- `api.anthropic.com` on 443, through the Claude Agent SDK, which runs the bundled Claude Code binary as a child process.
- GitHub over SSH on **port 443** (`ssh.github.com:443`; port 22 is blocked on the platform). This clones misc_claude and pushes the agent-notes commits. The host keys are pinned in `server/projects/github_known_hosts`.
- Cloudflare Access: the app fetches the team's public keys from `https://<team>/cdn-cgi/access/certs`.
- `libraries.excalidraw.com`, from the owner's browser only: installing a library fetches its file from there (the one outside address the page's security policy allows). The server never contacts it.
- With Web on in a chat, the server fetches pictures over https from public addresses only: `add_image` URLs and pages, and `find_images` searches at `commons.wikimedia.org` and `api.openverse.org` (both free, no key).

## Memory

Measured on 2026-12-22 in production [Local test]: idle about 170 MB; peak 322 MiB during a real Claude run with one session and no background lookups. Not yet measured: a run with lookups (each running lookup is one more Claude process, probably 70 to 100 MB [Inference]) and `edit_image`, which ImageMagick's policy caps at 256 MiB per edit. A worst case of one run, 4 lookups and an edit stays near 1 GB, so keep `memory: 1024m`; measure again before lowering it.

## Secrets

The app reads them from `/run/secrets/app.json` only, never from the environment. Set them with `./set-secret NAME --container web`. `ci/app.json` holds fake values for the pipeline's contract test.

| Key | What |
|---|---|
| `CLAUDE_CODE_OAUTH_TOKEN` | from `claude setup-token` on the owner's subscription. It is passed only to the Claude child process. |
| `MISC_CLAUDE_DEPLOY_KEY` | an SSH private key, added to misc_claude as a deploy key **with write access** (for the notes commits) |
| `ACCESS_AUD` | the Access application's AUD tag |
| `ACCESS_TEAM_DOMAIN` | for example `<team>.cloudflareaccess.com` |
| `MCP_TOKEN` | optional: turns on `/mcp`, the Claude chat connector (below). A long random string, for example from `openssl rand -base64 48`. Without it `/mcp` answers 404. |

**On the write key.** GitHub can't limit a deploy key to one file, so a compromised container could push anything to misc_claude. The app only ever commits `excalidraw-agent-notes.md`. Protect `main` in misc_claude against force-pushes, so any damage is limited to new commits that can be reverted.

## Claude chat connector (`/mcp`)

Claude chat (claude.ai, the mobile app, and Claude Code cloud sessions signed in with the same account) can draw on the canvases through a custom connector. `/mcp` is an MCP server over Streamable HTTP. It offers `list_canvases`, `create_canvas` and the sidebar agent's drawing, picture, file (`export_canvas`, `import_scene`) and library tools; each tool takes the canvas id or name. Project notes, lookups and plugins are not offered. claude.ai keeps a chat's tool list from when the chat started, so after an update start a new chat to get new tools and options.

- **Login.** Anthropic's servers make the calls, so Cloudflare Access can't log them in. `/mcp` skips the Access check and needs `Authorization: Bearer <MCP_TOKEN>` instead (checked in constant time; failures are logged without the header).
- **Drawing needs an open tab.** With no tab on that canvas, the tool tells Claude to ask you to open the canvas link. Reading the canvas works without a tab.
- **Undo.** The first chat write after 10 quiet minutes takes a history snapshot and adds one line to the canvas chat, so you can undo the chat's work from History.

Setup:
1. Set the secret: `./set-secret MCP_TOKEN --container web`.
2. Cloudflare Zero Trust → Access → Applications: add a self-hosted application for `draw.doublew.nu`, path `mcp`, with one **Bypass** policy that includes the IP ranges `160.79.104.0/21` and `153.61.208.0/20` (Anthropic's connector ranges). Confirm that this stays within the free plan before you create it.
3. claude.ai → Settings → Connectors → Add custom connector: URL `https://draw.doublew.nu/mcp`, header `Authorization` with value `Bearer <the token>`.

To rotate the token: set a new secret, restart, then remove and re-add the connector.

## Settings

See `.env.example`: `PUBLIC_URL`, `DATA_DIR`, `MISC_CLAUDE_REPO`, `MISC_CLAUDE_BRANCH`, `DEFAULT_MODEL`, `MODELS`, `RESEARCH_MODEL` and `GIT_AUTHOR`.

## Hosting values

For the infra agent (ArachneDev/infra#271):

- `egress: true` (api.anthropic.com on 443, ssh.github.com on 443, the Access keys)
- volume `/data`. Back up `/data/canvases`, `/data/chats`, `/data/files`, `/data/history` and `/data/library` (new in v1.1.1), not `/data/repo` or `/data/claude`.
- `secrets_repo: excalidraw-secrets`, `app_secrets: true`, container name `web`
- `port: 3000`. `health_cmd`: `node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"`
- `memory: 1024m` until it is measured (see Memory)
- `hostnames: [draw.doublew.nu]`, with an Access app on the `whitelistusers` policy
- release: production-url `https://draw.doublew.nu/healthz`, `promote: true`

## CI

`.github/workflows/release.yml` calls the shared build in `ArachneDev/app-pipeline`. Tests: `npm test` (node:test; it needs `git`). Run it in a container, never on the host.

## Before the first commit

Install the gitleaks hook: `pip install pre-commit && pre-commit install`. Turn on GitHub push protection for the repo.
