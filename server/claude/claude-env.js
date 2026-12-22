// The environment for the Claude Code child process. The SDK's `env` replaces the
// child's environment, so it is built here from a short allow-list plus the token.
export function childEnv({ token, configDir }) {
  const keep = ["PATH", "LANG", "TZ", "NODE_ENV", "SSL_CERT_FILE", "HTTPS_PROXY", "NO_PROXY"];
  const env = {};
  for (const k of keep) if (process.env[k]) env[k] = process.env[k];
  return {
    ...env,
    HOME: "/tmp/claude-home",
    CLAUDE_CONFIG_DIR: configDir,
    CLAUDE_CODE_OAUTH_TOKEN: token,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    DISABLE_AUTOUPDATER: "1",
  };
}
