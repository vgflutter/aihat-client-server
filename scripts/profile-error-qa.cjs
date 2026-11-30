const { chromium } = require("@playwright/test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const axios = require("axios");
const { startRuntime } = require("./runtime.cjs");
const {
  getRiskProfileQuestionnaire,
  scoreRiskProfileAnswers,
} = require("../apps/server/src/services/investorRiskProfile.service");
async function main() {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "unmatt-profile-ui-"),
  );
  const originalPost = axios.post;
  let mode = "auth",
    providerCalls = 0,
    runtime,
    browser;
  axios.post = async (url) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    providerCalls++;
    if (mode === "auth")
      throw Object.assign(new Error("synthetic authentication failure"), {
        response: {
          status: 401,
          data: {
            error: {
              code: "invalid_api_key",
              type: "invalid_request_error",
              message: "private upstream details must not reach the UI",
            },
          },
        },
      });
    if (mode === "quota")
      throw Object.assign(new Error("synthetic quota failure"), {
        response: {
          status: 429,
          data: {
            error: {
              code: "insufficient_quota",
              type: "insufficient_quota",
              message: "private upstream details must not reach the UI",
            },
          },
        },
      });
    return {
      data: {
        output_text: JSON.stringify({
          profileSummary: "Profilo sintetico generato per il test.",
          portfolioPromptText:
            "Selezionare in seguito strumenti diversificati coerenti con il profilo calcolato e con i vincoli del motore.",
          error: null,
        }),
      },
    };
  };
  try {
    runtime = await startRuntime({ directory });
    const answers = {};
    for (const section of getRiskProfileQuestionnaire().sections)
      for (const question of section.questions)
        answers[question.id] =
          question.type === "multi_select"
            ? [question.answers[1].id]
            : question.answers[0].id;
    const risk = scoreRiskProfileAnswers(answers);
    await runtime.db.collection("risk_profiles").insertOne({
      email: "personal@local.unmatt.invalid",
      answers: risk.answers,
      scores: risk.scores,
      result: {
        ...risk.deterministicResult,
        profile: { ...risk.deterministicResult.profile, scoringVersion: 1 },
      },
    });
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();
    await context.addCookies([
      {
        name: "unmatt_session",
        value: runtime.sessionToken,
        url: runtime.origin,
        httpOnly: true,
        sameSite: "Strict",
      },
    ]);
    const page = await context.newPage();
    await page.goto(`${runtime.origin}/investor`);
    await page
      .getByRole("button", { name: "Ricalcola profilo", exact: true })
      .click();
    await page
      .getByRole("alert")
      .filter({ hasText: "Configura la chiave LLM" })
      .waitFor();
    assert.equal(providerCalls, 0);
    await context.request.post(`${runtime.origin}/api/local/settings`, {
      data: { openaiKey: "fake-profile-ui-key" },
    });
    await page.getByRole("button", { name: "Riprova", exact: true }).click();
    await page
      .getByRole("alert")
      .filter({ hasText: "chiave OpenAI manca o non è valida" })
      .waitFor();
    assert.equal(providerCalls, 1);
    mode = "quota";
    const failure = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/bff/investor/risk-profile") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Riprova", exact: true }).click();
    const response = await failure;
    assert.equal(response.status(), 503);
    assert.equal((await response.json()).providerCode, "insufficient_quota");
    await page
      .getByRole("alert")
      .filter({ hasText: "credito o limiti di spesa API" })
      .waitFor();
    assert(
      !(await page.locator("body").innerText()).includes(
        "private upstream details",
      ),
    );
    assert.equal(providerCalls, 2);
    assert.deepEqual(response.request().postDataJSON().answers, answers);
    const output = path.join(__dirname, "../artifacts/profile-errors");
    fs.mkdirSync(output, { recursive: true });
    await page.screenshot({
      path: path.join(output, "quota-message.png"),
      fullPage: true,
    });
    mode = "success";
    await page.getByRole("button", { name: "Riprova", exact: true }).click();
    await page.waitForURL("**/dashboard");
    const saved = await runtime.db
      .collection("risk_profiles")
      .findOne({ email: "personal@local.unmatt.invalid" });
    assert.equal(saved.result.profile.scoringVersion, 2);
    assert.deepEqual(saved.answers, risk.answers);
    assert.equal(providerCalls, 3);
    console.log(
      JSON.stringify({
        ok: true,
        missingConfigurationShown: true,
        invalidCredentialCauseShown: true,
        quotaCauseShown: true,
        answersPreservedOnRetry: true,
        profileSavedOnRecovery: true,
        paidProviderCalls: 0,
      }),
    );
  } finally {
    axios.post = originalPost;
    await browser?.close();
    await runtime?.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
