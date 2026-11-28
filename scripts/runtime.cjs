const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { LocalDatabase } = require("../packages/local/database.cjs");
const {
  SecretStore,
  localMasterKey,
} = require("../packages/local/secrets.cjs");
async function startRuntime({
  dev = false,
  directory = process.env.UNMATT_DATA_DIR || path.join(os.homedir(), ".unmatt"),
  port = Number(process.env.UNMATT_PORT || 0),
  masterKey,
} = {}) {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const lock = path.join(directory, "instance.lock");
  if (fs.existsSync(lock)) {
    const pid = Number(fs.readFileSync(lock, "utf8"));
    try {
      process.kill(pid, 0);
      throw new Error("Unmatt è già aperto su questo archivio.");
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
      fs.unlinkSync(lock);
    }
  }
  fs.writeFileSync(lock, String(process.pid), { flag: "wx", mode: 0o600 });
  let db, server, nextApp;
  const sessionToken = crypto.randomBytes(32).toString("hex");
  process.env.INTERNAL_JWT_SECRET = crypto.randomBytes(32).toString("hex");
  process.env.NODE_ENV = dev ? "development" : "production";
  process.env.CONCLAVIA_ONBOARDING_ENABLED = "false";
  process.env.PORTFOLIO_AUDIT_EXPORTS = "false";
  try {
    db = await LocalDatabase.open(path.join(directory, "unmatt.sqlite"));
    const secrets = new SecretStore(
      directory,
      masterKey || localMasterKey(directory),
    );
    const { createLocalApp } = require("../apps/server/local-server.cjs");
    const result = await createLocalApp({ db, secrets, sessionToken });
    server = await new Promise((resolve, reject) => {
      const s = result.app.listen(port, "127.0.0.1", () => resolve(s));
      s.once("error", reject);
    });
    const origin = `http://127.0.0.1:${server.address().port}`;
    process.env.API_BASE_URL = origin;
    process.env.NEXTAUTH_URL = origin;
    process.env.UNMATT_SESSION_TOKEN = sessionToken;
    const next = require("next");
    nextApp = next({
      dev,
      dir: path.join(__dirname, "../apps/client"),
      hostname: "127.0.0.1",
      port: server.address().port,
    });
    await nextApp.prepare();
    result.app.use((req, res) => nextApp.getRequestHandler()(req, res));
    result.app.use((error, _req, res, _next) => {
      console.error("Local request failed:", error.name);
      res.status(500).json({ error: "Operazione non riuscita. Riprova." });
    });
    let closing = false;
    const close = async () => {
      if (closing) return;
      closing = true;
      await nextApp.close();
      await new Promise((resolve) => server.close(resolve));
      db.close();
      fs.rmSync(lock, { force: true });
    };
    return {
      origin,
      launchUrl: `${origin}/launch?token=${result.launchToken}`,
      sessionToken,
      close,
      db,
    };
  } catch (error) {
    if (server) server.close();
    if (nextApp) await nextApp.close();
    if (db) db.close();
    fs.rmSync(lock, { force: true });
    throw error;
  }
}
module.exports = { startRuntime };
