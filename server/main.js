// Entry point: settings, secrets, the Access check, then the server.
import { loadConfig, loadSecrets } from "./config.js";
import { makeAccessCheck } from "./http/access.js";
import { createApp } from "./http/app.js";

let app;
try {
  const config = loadConfig();
  const secrets = loadSecrets();
  const accessCheck = makeAccessCheck({ teamDomain: secrets.ACCESS_TEAM_DOMAIN, aud: secrets.ACCESS_AUD });
  app = createApp({ config, secrets, accessCheck });
  const port = await app.start();
  console.log(`listening on ${port}, version ${config.version}`);
} catch (err) {
  console.error(`startup error: ${err.message}`);
  process.exit(1);
}
// PID 1 gets no default signal handling: save and stop cleanly so restarts are fast.
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => app.stop().finally(() => process.exit(0)));
