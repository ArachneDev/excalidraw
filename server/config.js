// Settings from the environment (non-secret) and /run/secrets/app.json (secret).
// Secrets are handed to the code that needs them and never copied into process.env.
import { readFileSync } from "node:fs";
import path from "node:path";

export const SECRET_KEYS = ["CLAUDE_CODE_OAUTH_TOKEN", "MISC_CLAUDE_DEPLOY_KEY", "ACCESS_AUD", "ACCESS_TEAM_DOMAIN"];
// Optional: MCP_TOKEN turns on /mcp, the claude.ai connector (see README).

export function loadSecrets(file = process.env.APP_JSON || "/run/secrets/app.json") {
  let secrets;
  try {
    secrets = JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    throw new Error(`cannot read ${file}: ${err.message}`);
  }
  const missing = SECRET_KEYS.filter((k) => typeof secrets[k] !== "string" || !secrets[k]);
  if (missing.length) throw new Error(`${file} is missing required key(s): ${missing.join(", ")}`);
  return secrets;
}

export function loadConfig(env = process.env) {
  const dataDir = path.resolve(env.DATA_DIR || "/data");
  return {
    port: Number(env.PORT || 3000),
    publicUrl: env.PUBLIC_URL || "",
    version: env.VERSION || "dev",
    dataDir,
    publicDir: path.resolve(env.PUBLIC_DIR || new URL("../dist", import.meta.url).pathname),
    promptsDir: path.resolve(new URL("../prompts", import.meta.url).pathname),
    repoUrl: env.MISC_CLAUDE_REPO || "ssh://git@ssh.github.com:443/wilmerwennberg98/misc_claude.git", // port 22 is blocked on the platform
    repoBranch: env.MISC_CLAUDE_BRANCH || "main",
    defaultModel: env.DEFAULT_MODEL || "claude-sonnet-5-5",
    models: (env.MODELS || "claude-sonnet-5-5,claude-opus-5-5").split(",").map((s) => s.trim()).filter(Boolean),
    researchModel: env.RESEARCH_MODEL || "claude-sonnet-5-5",
    gitAuthor: env.GIT_AUTHOR || "excalidraw agent <excalidraw-agent@users.noreply.github.com>",
    // Paths inside the data volume
    dirs: {
      canvases: path.join(dataDir, "canvases"),
      files: path.join(dataDir, "files"), // backed up; images are also embedded in each canvas file
      chats: path.join(dataDir, "chats"),
      history: path.join(dataDir, "history"),
      library: path.join(dataDir, "library"), // backed up: the owner's shared Excalidraw library
      trash: path.join(dataDir, "trash"),
      repo: path.join(dataDir, "repo"),
      claude: path.join(dataDir, "claude"),
    },
    limits: {
      maxTurns: Number(env.MAX_TURNS || 40),
      runTimeoutMs: Number(env.RUN_TIMEOUT_MS || 10 * 60_000),
      sessionIdleMs: Number(env.SESSION_IDLE_MS || 15 * 60_000),
      opTimeoutMs: Number(env.OP_TIMEOUT_MS || 5_000),
      slowOpTimeoutMs: Number(env.SLOW_OP_TIMEOUT_MS || 20_000),
      lookupsConcurrent: 4,
      lookupsPerRun: 12,
      lookupTimeoutMs: Number(env.LOOKUP_TIMEOUT_MS || 3 * 60_000),
      lookupMaxTurns: 15,
      historyKeep: 50,
    },
  };
}
