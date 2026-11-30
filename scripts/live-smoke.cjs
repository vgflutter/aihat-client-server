// Explicitly opt-in. Reads existing credentials into memory, never into the app archive.
// Usage: UNMATT_LIVE_ENV=/absolute/path/to/ignored.env npm run test:live
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const dotenv = require("dotenv"),
  request = require("supertest"),
  jwt = require("jsonwebtoken");
const { LocalDatabase } = require("../packages/local/database.cjs");
async function main() {
  if (!process.env.UNMATT_LIVE_ENV)
    throw Error("UNMATT_LIVE_ENV is required; this test calls paid providers.");
  const credentials = dotenv.parse(
    fs.readFileSync(process.env.UNMATT_LIVE_ENV),
  );
  if (!credentials.OPENAI_API_KEY || !credentials.EODHD_API_TOKEN)
    throw Error("Both provider credentials are required.");
  process.env.INTERNAL_JWT_SECRET = require("node:crypto")
    .randomBytes(32)
    .toString("hex");
  process.env.NODE_ENV = "production";
  process.env.PORTFOLIO_AUDIT_EXPORTS = "false";
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "unmatt-live-"));
  const db = await LocalDatabase.open(path.join(dir, "archive.sqlite"));
  const secrets = {
    get: () => ({
      openaiKey: credentials.OPENAI_API_KEY,
      eodhdKey: credentials.EODHD_API_TOKEN,
    }),
    status: () => ({
      llmConfigured: true,
      eodhdConfigured: true,
    }),
  };
  const { app } =
    await require("../apps/server/local-server.cjs").createLocalApp({
      db,
      secrets,
      sessionToken: "private-test-session",
    });
  const token = jwt.sign(
    {
      sub: "personal@local.unmatt.invalid",
      email: "personal@local.unmatt.invalid",
      projectId: "personal",
    },
    process.env.INTERNAL_JWT_SECRET,
    {
      issuer: "lazylizard-next",
      audience: "lazylizard-express",
      expiresIn: "30m",
    },
  );
  const answers = {
    incomeStability: "stable",
    emergencyReserve: "over_12_months",
    financialCommitments: "low",
    lossImpact: "limited",
    forcedSaleRisk: "unlikely",
    investmentExperience: "over_ten_years",
    instrumentExperience: ["broad_etfs", "bond_etfs"],
    marketRiskUnderstanding: "long_term_positive_no_guarantee",
    maxTemporaryLoss: "loss_20",
    reactionToLoss: "hold",
    volatilityComfort: "medium",
    downturnPatience: "three_to_five_years",
    financialBaseCurrency: "EUR",
  };
  // Use the questionnaire's actual answer IDs when upstream labels evolve.
  const {
    getRiskProfileQuestionnaire,
    scoreRiskProfileAnswers,
  } = require("../apps/server/src/services/investorRiskProfile.service");
  const questionnaire = getRiskProfileQuestionnaire();
  for (const section of questionnaire.sections)
    for (const q of section.questions) {
      const ids = q.answers.map((a) => a.id);
      if (q.type === "multi_select") {
        answers[q.id] = (answers[q.id] || []).filter((id) => ids.includes(id));
        if (!answers[q.id].length) answers[q.id] = [ids[1] || ids[0]];
      } else if (!ids.includes(answers[q.id]))
        answers[q.id] = ids[Math.min(1, ids.length - 1)];
    }
  let profileResult, created;
  try {
    console.log("Live check: investor profile");
    const profile = await request(app)
      .post("/api/v1/investor/risk-profile")
      .set("Authorization", `Bearer ${token}`)
      .send({ answers });
    profileResult = {
      status: profile.status,
      profile: profile.body.result?.profile?.code || null,
    };
    if (profile.status !== 200)
      throw Object.assign(Error("Risk profile provider check failed"), {
        safe: {
          status: profile.status,
          error: profile.body.error,
          providerCode: profile.body.providerCode,
        },
      });
    console.log(
      "Live check: portfolio generation with the bundled global universe",
    );
    const generation = await request(app)
      .post("/api/v1/portfolio")
      .set("Authorization", `Bearer ${token}`)
      .send({
        portfolioInput: {
          objective: "growth",
          horizonBucket: "gt_7y",
          riskUsage: "auto",
          incomeNeed: "none",
          yieldPreference: "dont_know",
          risk: "balanced",
          amount: 50000,
          baseCurrency: "EUR",
          currencyHedge: "bonds_only",
          geos: ["global"],
          instruments: "etf_only",
        },
      })
      .timeout({ response: 600000, deadline: 650000 });
    if (generation.status !== 200)
      throw Object.assign(Error("Portfolio generation failed"), {
        safe: {
          status: generation.status,
          error: generation.body.error,
          code: generation.body.resultCode || generation.body.code,
          providerCode: generation.body.providerCode,
        },
      });
    const saved = await db
      .collection("portfolios")
      .findOne({ userEmail: "personal@local.unmatt.invalid" });
    if (!saved?.result?.holdings?.length) throw Error("No portfolio persisted");
    created = {
      status: generation.status,
      holdings: saved.result.holdings.length,
      weightSum: saved.result.holdings.reduce((n, h) => n + h.weight, 0),
      universePinned: !!saved.portfolioMeta?.universeSnapshot,
    };
    const retrieved = await request(app)
      .get("/api/v1/portfolio")
      .set("Authorization", `Bearer ${token}`);
    if (retrieved.status !== 200)
      throw Error("Saved portfolio cannot be reopened");
    const report = {
      ok: true,
      models: {
        profile: require("../apps/server/src/services/ai.service").resolveModel(
          { purpose: "risk_profile" },
        ),
        generation:
          require("../apps/server/src/services/ai.service").resolveModel({
            purpose: "create_portfolio",
          }),
      },
      profile: profileResult,
      generation: created,
      archive: "temporary synthetic archive removed",
      credentialsPersisted: false,
    };
    fs.mkdirSync(path.join(__dirname, "../artifacts"), { recursive: true });
    fs.writeFileSync(
      path.join(__dirname, "../artifacts/live-smoke.json"),
      JSON.stringify(report, null, 2),
    );
    fs.writeFileSync(
      path.join(__dirname, "../artifacts/live-portfolio-fixture.json"),
      JSON.stringify(saved),
    );
    console.log(JSON.stringify(report));
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
main().catch((error) => {
  console.error(
    JSON.stringify({
      ok: false,
      message: error.message,
      safe: error.safe || null,
    }),
  );
  process.exitCode = 1;
});
