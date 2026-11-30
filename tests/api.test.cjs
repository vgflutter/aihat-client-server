const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  crypto = require("node:crypto");
const request = require("supertest"),
  jwt = require("jsonwebtoken");
const { LocalDatabase } = require("../packages/local/database.cjs");
const { SecretStore } = require("../packages/local/secrets.cjs");
process.env.INTERNAL_JWT_SECRET = "isolated-test-jwt-secret";
process.env.NODE_ENV = "test";
let db, dir, app, secrets;
const cookie = "unmatt_session=test-session";
const token = (id = "personal") =>
  jwt.sign(
    {
      sub: `${id}@local.unmatt.invalid`,
      email: `${id}@local.unmatt.invalid`,
      projectId: id,
    },
    process.env.INTERNAL_JWT_SECRET,
    {
      issuer: "lazylizard-next",
      audience: "lazylizard-express",
      expiresIn: "5m",
    },
  );
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "unmatt-api-"));
  db = await LocalDatabase.open(path.join(dir, "archive.sqlite"));
  secrets = new SecretStore(dir, crypto.randomBytes(32));
  ({ app } = await require("../apps/server/local-server.cjs").createLocalApp({
    db,
    secrets,
    sessionToken: "test-session",
    launchToken: "single-use-test-token",
  }));
});
after(() => {
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
test("local APIs require a session, reject foreign origins and DNS rebinding", async () => {
  assert.equal((await request(app).get("/api/local/state")).status, 401);
  assert.equal(
    (await request(app).get("/api/local/state").set("Cookie", cookie)).status,
    200,
  );
  assert.equal(
    (
      await request(app)
        .post("/api/local/settings")
        .set("Cookie", cookie)
        .set("Origin", "https://foreign.example")
        .send({ model: "gpt-5-mini" })
    ).status,
    403,
  );
  assert.equal(
    (
      await request(app)
        .get("/api/local/state")
        .set("Cookie", cookie)
        .set("Host", "attacker.example")
    ).status,
    403,
  );
  assert.equal((await request(app).get("/api/v1/portfolio")).status, 401);
});
test("launch capability is single use and produces a strict HTTP-only cookie", async () => {
  const r = await request(app).get("/launch?token=single-use-test-token");
  assert.equal(r.status, 302);
  assert.match(r.headers["set-cookie"][0], /HttpOnly/);
  assert.match(r.headers["set-cookie"][0], /SameSite=Strict/);
  assert.equal(
    (await request(app).get("/launch?token=single-use-test-token")).status,
    403,
  );
});
test("missing provider configuration fails before market or LLM work starts", async () => {
  const r = await request(app)
    .post("/api/v1/portfolio")
    .set("Authorization", `Bearer ${token()}`)
    .send({ portfolioInput: { amount: 10000, baseCurrency: "EUR" } });
  assert.equal(r.status, 503);
  assert.equal(r.body.error, "LLM_NOT_CONFIGURED");
  assert.match(r.body.message, /Importazioni e API/);
  assert.equal(await db.collection("portfolios").countDocuments(), 0);
});
test("settings are encrypted, can be removed, and never returned in state", async () => {
  const r = await request(app)
    .post("/api/local/settings")
    .set("Cookie", cookie)
    .send({
      openaiKey: "fake-local-test-key",
      eodhdKey: "fake-local-test-token",
      model: "obsolete-global-model",
    });
  assert.equal(r.status, 200);
  assert.equal(r.body.llmConfigured, true);
  assert.equal(Object.hasOwn(r.body, "model"), false);
  assert.equal(Object.hasOwn(secrets.get(), "model"), false);
  const ai = require("../apps/server/src/services/ai.service");
  assert.equal(
    ai.resolveModel({ purpose: "create_portfolio" }),
    "gpt-5.6-terra",
  );
  assert.equal(ai.resolveModel({ purpose: "risk_profile" }), "gpt-5-mini");
  assert(!JSON.stringify(r.body).includes("fake-local"));
  const state = await request(app)
    .get("/api/local/state")
    .set("Cookie", cookie);
  assert(!JSON.stringify(state.body).includes("fake-local"));
  assert(
    !fs
      .readFileSync(path.join(dir, "credentials.enc"), "utf8")
      .includes("fake-local"),
  );
  await request(app)
    .post("/api/local/settings")
    .set("Cookie", cookie)
    .send({ openaiKey: null, eodhdKey: null });
  assert.equal(secrets.status().llmConfigured, false);
});
test("OpenAI verification checks every engine model and reports missing access without disclosing keys", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  let rejectTerra = true;
  let rejectKey = false;
  secrets.save({ openaiKey: "fake-verification-key" });
  globalThis.fetch = async (input) => {
    const model = decodeURIComponent(new URL(input).pathname.split("/").pop());
    calls.push(model);
    return new Response("{}", {
      status: rejectKey
        ? 401
        : rejectTerra && model === "gpt-5.6-terra"
          ? 403
          : 200,
    });
  };
  try {
    const failure = await request(app)
      .post("/api/local/settings/verify")
      .set("Cookie", cookie)
      .send({ provider: "llm" });
    assert.equal(failure.status, 422);
    assert.equal(failure.body.ok, false);
    assert.match(failure.body.message, /gpt-5.6-terra.*403/);
    assert.deepEqual(calls.sort(), ["gpt-5-mini", "gpt-5.6-terra"].sort());
    assert(!JSON.stringify(failure.body).includes("fake-verification-key"));
    rejectTerra = false;
    const success = await request(app)
      .post("/api/local/settings/verify")
      .set("Cookie", cookie)
      .send({ provider: "llm" });
    assert.equal(success.status, 200);
    assert.equal(success.body.ok, true);
    assert.equal(success.body.models.length, 2);
    assert(!JSON.stringify(success.body).includes("fake-verification-key"));
    rejectKey = true;
    const authFailure = await request(app)
      .post("/api/local/settings/verify")
      .set("Cookie", cookie)
      .send({ provider: "llm" });
    assert.equal(authFailure.status, 422);
    assert.equal(authFailure.body.ok, false);
    assert.match(authFailure.body.message, /chiave API.*401/i);
    assert(!JSON.stringify(authFailure.body).includes("fake-verification-key"));
  } finally {
    globalThis.fetch = originalFetch;
    secrets.save({ openaiKey: "" });
  }
});
test("project contexts isolate investor profiles and universe imports", async () => {
  const created = await request(app)
    .post("/api/local/projects")
    .set("Cookie", cookie)
    .send({ name: "Secondo progetto" });
  assert.equal(created.status, 200);
  const id = created.body.id;
  await db.collection("risk_profiles").insertOne({
    email: "personal@local.unmatt.invalid",
    result: { profile: { code: "balanced" } },
  });
  const one = await request(app)
    .get("/api/v1/investor/risk-profile")
    .set("Authorization", `Bearer ${token()}`);
  const two = await request(app)
    .get("/api/v1/investor/risk-profile")
    .set("Authorization", `Bearer ${token(id)}`);
  assert.equal(one.body.result.profile.code, "balanced");
  assert(!two.body.result);
  const old = await request(app)
    .get("/api/local/universe")
    .set("Cookie", cookie);
  const modified = structuredClone(old.body);
  modified.version = "test-2";
  const imp = await request(app)
    .post("/api/local/universe")
    .set("Cookie", `${cookie}; unmatt_project=${id}`)
    .send(modified);
  assert.equal(imp.status, 200);
  assert.equal(
    (await request(app).get("/api/local/universe").set("Cookie", cookie)).body
      .version,
    old.body.version,
  );
  assert.equal(
    (
      await request(app)
        .get("/api/local/universe")
        .set("Cookie", `${cookie}; unmatt_project=${id}`)
    ).body.version,
    "test-2",
  );
});
test("the original catalog works against SQLite and preserves all memberships", async () => {
  const r = await request(app)
    .get("/api/v1/universe/catalog")
    .set("Authorization", `Bearer ${token()}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.assets.length, 168);
  assert(r.body.assets.every((a) => a.isin && a.memberships.length));
});
test("an existing tab keeps its project when another tab changes the shared cookie", async () => {
  const other = (await db.collection("local_projects").find({}).toArray()).find(
    (p) => p._id !== "personal",
  );
  const r = await request(app)
    .get("/api/local/state")
    .set("Cookie", `${cookie}; unmatt_project=${other._id}`)
    .set("X-Unmatt-Project", "personal");
  assert.equal(r.status, 200);
  assert.equal(r.body.projectId, "personal");
  const invalid = await request(app)
    .get("/api/local/state")
    .set("Cookie", cookie)
    .set("X-Unmatt-Project", "not-a-project");
  assert.equal(invalid.status, 404);
});
test("execution caches are project-specific even while requests overlap", async () => {
  db.runInProject("personal", () =>
    app.locals.executableUniverseCache.set("same-universe-key", {
      label: "personal",
    }),
  );
  await db.runInProject("other-project", async () => {
    await Promise.resolve();
    assert.equal(
      app.locals.executableUniverseCache.has("same-universe-key"),
      false,
    );
    app.locals.executableUniverseCache.set("same-universe-key", {
      label: "other",
    });
  });
  assert.equal(
    db.runInProject(
      "personal",
      () => app.locals.executableUniverseCache.get("same-universe-key").label,
    ),
    "personal",
  );
});
test("encrypted archive roundtrip and rejected imports preserve the active universe", async () => {
  const before = (
    await request(app).get("/api/local/state").set("Cookie", cookie)
  ).body.universe;
  assert.equal(
    (
      await request(app)
        .post("/api/local/universe")
        .set("Cookie", cookie)
        .send({ format: "wrong" })
    ).status,
    400,
  );
  const backup = await request(app)
    .post("/api/local/backup")
    .set("Cookie", cookie)
    .send({ password: "long-test-passphrase" });
  assert.equal(backup.status, 200);
  assert.equal(backup.body.format, "unmatt-encrypted-backup");
  const wrong = await request(app)
    .post("/api/local/restore")
    .set("Cookie", cookie)
    .send({ password: "wrong-passphrase", backup: backup.body });
  assert.equal(wrong.status, 400);
  const after = (
    await request(app).get("/api/local/state").set("Cookie", cookie)
  ).body.universe;
  assert.equal(after.hash, before.hash);
  const restore = await request(app)
    .post("/api/local/restore")
    .set("Cookie", cookie)
    .send({ password: "long-test-passphrase", backup: backup.body });
  assert.equal(restore.status, 200);
  assert.equal(fs.readdirSync(path.join(dir, "backups")).length, 1);
});
