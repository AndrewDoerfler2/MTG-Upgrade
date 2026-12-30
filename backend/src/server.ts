import { createApp } from "./app.js";
import { loadConfig } from "./config.js";

const base = loadConfig();
if (base.isProduction && base.sessionSecret.length < 32) {
  console.error("SESSION_SECRET must be set to at least 32 characters in production");
  process.exit(1);
}
if (!base.sessionSecret || base.sessionSecret.startsWith("dev-only")) {
  console.warn("[warn] Using the development session secret. Set SESSION_SECRET before deploying.");
}

const { server, config } = createApp();
server.listen(config.port, () => {
  console.log(`MTG-Connect API listening on http://localhost:${config.port}/api`);
  console.log(`Database: ${config.databasePath}`);
  if (!config.discord) console.log("Discord login is disabled (DISCORD_* env vars not set). Use /api/auth/dev-login.");
});

const shutdown = () => server.close(() => process.exit(0));
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
