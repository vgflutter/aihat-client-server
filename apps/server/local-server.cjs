const express = require("express");
const crypto = require("node:crypto");
const path = require("node:path");
const { atomicWrite } = require("../../packages/local/database.cjs");
const { ObjectId } = require("mongodb");
const {
  installUniverse,
  bundledUniverse,
  currentUniverse,
} = require("../../packages/local/universe.cjs");
const {
  encryptBackup,
  decryptBackup,
} = require("../../packages/local/secrets.cjs");
const requireInternalJwt = require("./src/middlewares/requireInternalJwt");
const validId = (value) =>
  typeof value === "string" && /^[a-z0-9-]{1,60}$/.test(value);
const emailFor = (id) => `${id}@local.unmatt.invalid`;
async function createLocalApp({
  db,
  secrets,
  sessionToken,
  launchToken = crypto.randomBytes(32).toString("hex"),
}) {
  const app = express();
  app.disable("x-powered-by");
  app.locals.db = db;
  for (const key of ["executableUniverseCache", "universeCache"]) {
    const projectCaches = new Map();
    Object.defineProperty(app.locals, key, {
      configurable: true,
      get() {
        const id = db.projectId();
        if (!projectCaches.has(id)) projectCaches.set(id, new Map());
        return projectCaches.get(id);
      },
      set(value) {
        projectCaches.set(db.projectId(), value);
      },
    });
  }
  let financialRequests = 0;
  let launchUsed = false;
  async function makeProject(id, name) {
    await db
      .collection("local_projects")
      .insertOne({ _id: id, name, createdAt: new Date() });
    await db.collection("users").insertOne({
      email: emailFor(id),
      name,
      profile: "premium",
      preferences: { contentLocale: "it", contentLanguage: "it" },
    });
    db.runInProject(id, () => installUniverse(db, bundledUniverse()));
  }
  if (!(await db.collection("local_projects").findOne({ _id: "personal" })))
    await makeProject("personal", "Il mio portafoglio");
  function applySettings() {
    const s = secrets.get();
    if (s.openaiKey) process.env.OPENAI_API_KEY = s.openaiKey;
    if (s.eodhdKey) process.env.EODHD_API_TOKEN = s.eodhdKey;
    delete process.env.UNMATT_AI_MODEL; // Ignore the global override from older previews.
  }
  delete process.env.OPENAI_API_KEY;
  delete process.env.EODHD_API_TOKEN;
  applySettings();
  app.use((req, res, next) => {
    const host = req.headers.host || "";
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host))
      return res.status(403).json({ error: "Host non consentito" });
    if (req.headers.origin && req.headers.origin !== `http://${host}`)
      return res.status(403).json({ error: "Origine non consentita" });
    if (req.headers["sec-fetch-site"] === "cross-site")
      return res.status(403).json({ error: "Richiesta esterna bloccata" });
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  app.get("/launch", (req, res) => {
    if (
      launchUsed ||
      typeof req.query.token !== "string" ||
      req.query.token !== launchToken
    )
      return res
        .status(403)
        .send("Collegamento scaduto. Riapri Unmatt dal programma di avvio.");
    launchUsed = true;
    res.cookie("unmatt_session", sessionToken, {
      httpOnly: true,
      sameSite: "strict",
      path: "/",
    });
    res.redirect("/");
  });
  app.get("/health", (_req, res) =>
    res.json({
      status: "ok",
      application: "unmatt-local",
      version: require("../../package.json").version,
    }),
  );
  // Backend requests are authenticated by short-lived, signed BFF tokens.
  app.use("/api/v1", requireInternalJwt, async (req, res, next) => {
    const id = req.auth.projectId;
    if (
      !validId(id) ||
      req.auth.email !== emailFor(id) ||
      !(await db.collection("local_projects").findOne({ _id: id }))
    )
      return res.status(403).json({ error: "Progetto non valido" });
    return db.runInProject(id, () => {
      const endpoint = req.path.replace(/\/$/, "");
      const aiEndpoints = new Set([
        "/investor/risk-profile",
        "/portfolio",
        "/portfolio/rebalance/suggest",
        "/portfolio/rebalance/constrained-alternative",
        "/portfolio/insights",
        "/portfolio/interest-rates-check",
        "/portfolio/chat",
      ]);
      if (
        req.method === "POST" &&
        aiEndpoints.has(endpoint) &&
        !secrets.status().llmConfigured
      )
        return res.status(503).json({
          error: "LLM_NOT_CONFIGURED",
          message:
            "Configura la chiave LLM in Importazioni e API prima di avviare questa elaborazione.",
        });
      if (
        req.method === "POST" &&
        endpoint === "/portfolio" &&
        !secrets.status().eodhdConfigured
      )
        return res.status(503).json({
          error: "MARKET_DATA_NOT_CONFIGURED",
          message:
            "Configura EODHD in Importazioni e API prima di generare il portafoglio.",
        });
      if (req.method !== "GET") {
        financialRequests++;
        res.once("finish", () => financialRequests--);
      }
      next();
    });
  });
  const { configureEodhdCache } = require("./src/utils/eodhdClient");
  configureEodhdCache(db);
  app.use("/api/v1", express.json({ limit: "12mb" }));
  app.get("/api/v1/users/me", async (req, res) =>
    res.json({
      user: await db.collection("users").findOne({ email: req.auth.email }),
    }),
  );
  app.patch("/api/v1/users/preferences", async (req, res) => {
    const locale = req.body?.contentLocale === "en" ? "en" : "it";
    await db.collection("users").updateOne(
      { email: req.auth.email },
      {
        $set: {
          "preferences.contentLocale": locale,
          "preferences.contentLanguage": locale,
        },
      },
    );
    res.json({ ok: true });
  });
  app.use("/api/v1/portfolio", require("./src/routes/v1/portfolioHat.route"));
  app.use("/api/v1/investor", require("./src/routes/v1/investor.route"));
  app.use("/api/v1/market", require("./src/routes/v1/market.route"));
  app.use("/api/v1/goals", require("./src/routes/v1/goals.route"));
  app.use("/api/v1/universe", require("./src/routes/v1/universe.route"));
  app.use("/api/v1", (_req, res) =>
    res.status(404).json({ error: "Funzione non disponibile" }),
  );
  app.use(async (req, res, next) => {
    const cookies = Object.fromEntries(
      (req.headers.cookie || "")
        .split(";")
        .filter(Boolean)
        .map((c) => {
          const i = c.indexOf("=");
          return [c.slice(0, i).trim(), decodeURIComponent(c.slice(i + 1))];
        }),
    );
    if (cookies.unmatt_session !== sessionToken)
      return res
        .status(401)
        .send("Apri Unmatt dal programma di avvio sul tuo computer.");
    const requested = req.headers["x-unmatt-project"];
    const id =
      requested === undefined
        ? validId(cookies.unmatt_project)
          ? cookies.unmatt_project
          : "personal"
        : requested;
    if (
      !validId(id) ||
      !(await db.collection("local_projects").findOne({ _id: id }))
    )
      return res.status(404).json({
        error: "Progetto non trovato. Riapri il progetto dalla panoramica.",
      });
    req.headers.cookie = (req.headers.cookie || "")
      .split(";")
      .filter((c) => !c.trim().startsWith("unmatt_project="))
      .concat(`unmatt_project=${id}`)
      .join(";");
    req.localProject = id;
    return db.runInProject(id, () => next());
  });
  app.use("/api/local", express.json({ limit: "64mb" }));
  const wrap = (handler) => async (req, res, next) => {
    try {
      await handler(req, res);
    } catch (error) {
      next(error);
    }
  };
  app.get(
    "/api/local/state",
    wrap(async (req, res) => {
      const projects = await db
        .collection("local_projects")
        .find({})
        .sort({ createdAt: 1 })
        .toArray();
      const universe = await currentUniverse(db);
      res.json({
        version: require("../../package.json").version,
        settings: secrets.status(),
        projectId: req.localProject,
        projects,
        universe: universe
          ? {
              name: universe.package.name,
              id: universe.package.id,
              version: universe.package.version,
              count: universe.package.assets.length,
              hash: universe.hash,
            }
          : null,
      });
    }),
  );
  app.post(
    "/api/local/projects",
    wrap(async (req, res) => {
      const name = String(req.body.name || "").trim();
      if (!name || name.length > 100)
        return res
          .status(400)
          .json({ error: "Inserisci un nome di massimo 100 caratteri." });
      const id = crypto.randomUUID();
      await makeProject(id, name);
      res.cookie("unmatt_project", id, {
        httpOnly: true,
        sameSite: "strict",
        path: "/",
      });
      res.json({ id, name });
    }),
  );
  app.post(
    "/api/local/projects/select",
    wrap(async (req, res) => {
      const id = req.body.id;
      if (
        !validId(id) ||
        !(await db.collection("local_projects").findOne({ _id: id }))
      )
        return res.status(404).json({ error: "Progetto non trovato" });
      res.cookie("unmatt_project", id, {
        httpOnly: true,
        sameSite: "strict",
        path: "/",
      });
      res.json({ ok: true });
    }),
  );
  app.post(
    "/api/local/settings",
    wrap(async (req, res) => {
      if (financialRequests)
        return res
          .status(409)
          .json({ error: "Attendi la conclusione delle operazioni in corso." });
      const values = {};
      for (const field of ["openaiKey", "eodhdKey"]) {
        if (req.body[field] === null) values[field] = "";
        else if (
          typeof req.body[field] === "string" &&
          req.body[field].trim()
        ) {
          if (req.body[field].length > 1024)
            return res.status(400).json({ error: "Credenziale troppo lunga" });
          values[field] = req.body[field].trim();
        }
      }
      secrets.save(values);
      delete process.env.OPENAI_API_KEY;
      delete process.env.EODHD_API_TOKEN;
      applySettings();
      require("./src/services/ai.service").instance = null;
      res.json(secrets.status());
    }),
  );
  app.post(
    "/api/local/settings/verify",
    wrap(async (req, res) => {
      const s = secrets.get();
      const provider = req.body.provider;
      let response;
      if (provider === "llm" && s.openaiKey) {
        const models = await Promise.all(
          require("./src/services/ai.service")
            .getRequiredModels()
            .map(async (model) => {
              const result = await fetch(
                `https://api.openai.com/v1/models/${encodeURIComponent(model)}`,
                {
                  headers: { Authorization: `Bearer ${s.openaiKey}` },
                  signal: AbortSignal.timeout(12000),
                },
              );
              return { model, ok: result.ok, status: result.status };
            }),
        );
        const unavailable = models.filter((model) => !model.ok);
        return res.status(unavailable.length ? 422 : 200).json({
          ok: unavailable.length === 0,
          models,
          message: unavailable.some((model) => model.status === 401)
            ? "OpenAI ha rifiutato la chiave API (HTTP 401). Controllala o sostituiscila in Importazioni e API."
            : unavailable.length
              ? `Non è stato possibile verificare l’accesso a: ${unavailable.map((item) => `${item.model} (HTTP ${item.status})`).join(", ")}. Controlla i permessi della chiave e del progetto OpenAI.`
              : "Chiave riconosciuta. Accesso ai modelli usati da Unmatt verificato; disponibilità e utilizzo dipendono dal tuo account OpenAI.",
        });
      } else if (provider === "eodhd" && s.eodhdKey) {
        const url = new URL("https://eodhd.com/api/user");
        url.searchParams.set("api_token", s.eodhdKey);
        url.searchParams.set("fmt", "json");
        response = await fetch(url, { signal: AbortSignal.timeout(12000) });
      } else
        return res.status(400).json({ error: "Salva prima la credenziale." });
      res.status(response.ok ? 200 : 422).json({
        ok: response.ok,
        message: response.ok
          ? "Credenziale riconosciuta. Le funzioni disponibili dipendono dal piano del fornitore."
          : `Il fornitore ha rifiutato la verifica (HTTP ${response.status}).`,
      });
    }),
  );
  app.get(
    "/api/local/universe",
    wrap(async (_req, res) => {
      const item = await currentUniverse(db);
      res.json(item?.package || {});
    }),
  );
  app.post(
    "/api/local/universe/refresh-data",
    wrap(async (req, res) => {
      if (financialRequests)
        return res
          .status(409)
          .json({ error: "Attendi la conclusione delle operazioni in corso." });
      if (!secrets.status().eodhdConfigured)
        return res.status(400).json({ error: "Configura prima EODHD." });
      financialRequests++;
      try {
        const result =
          await require("../../packages/local/market-metadata.cjs").refreshFundMetrics(
            db,
          );
        app.locals.universeCache?.clear();
        res.json(result);
      } finally {
        financialRequests--;
      }
    }),
  );
  app.post(
    "/api/local/universe",
    wrap(async (req, res) => {
      if (financialRequests)
        return res.status(409).json({
          error: "Attendi la conclusione delle operazioni sul portafoglio.",
        });
      const result = installUniverse(db, req.body);
      app.locals.executableUniverseCache?.clear();
      app.locals.universeCache?.clear();
      res.json(result);
    }),
  );
  app.post(
    "/api/local/backup",
    wrap(async (req, res) => {
      res.json(encryptBackup(db.exportArchive(), req.body.password));
    }),
  );
  app.post(
    "/api/local/restore",
    wrap(async (req, res) => {
      if (financialRequests)
        return res
          .status(409)
          .json({ error: "Attendi la conclusione delle operazioni in corso." });
      const archive = decryptBackup(req.body.backup, req.body.password);
      atomicWrite(
        path.join(
          path.dirname(db.filename),
          "backups",
          `before-restore-${Date.now()}.json`,
        ),
        JSON.stringify(encryptBackup(db.exportArchive(), req.body.password)),
      );
      db.restoreArchive(archive);
      res.clearCookie("unmatt_project", { path: "/" });
      app.locals.executableUniverseCache?.clear();
      app.locals.universeCache?.clear();
      res.json({ ok: true });
    }),
  );
  app.get(
    "/api/local/revisions",
    wrap(async (req, res) => {
      const id = req.query.portfolioId;
      const portfolio = await db.collection("portfolios").findOne({
        _id: ObjectId.isValid(id) ? new ObjectId(id) : null,
        userEmail: emailFor(req.localProject),
      });
      if (!portfolio)
        return res.status(404).json({ error: "Portafoglio non trovato" });
      const revisions = await db
        .collection("portfolio_revisions")
        .find({
          portfolioId: String(id),
          userEmail: emailFor(req.localProject),
        })
        .sort({ createdAt: -1 })
        .limit(100)
        .toArray();
      res.json({ current: portfolio, revisions });
    }),
  );
  app.use("/api/local", (error, _req, res, _next) => {
    res.status(400).json({
      error:
        error?.name === "AbortError"
          ? "Il fornitore non ha risposto in tempo."
          : String(error.message || "Operazione non riuscita").slice(0, 250),
    });
  });
  return { app, launchToken };
}
module.exports = { createLocalApp, emailFor };
