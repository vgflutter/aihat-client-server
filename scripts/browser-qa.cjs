const { chromium } = require("@playwright/test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { startRuntime } = require("./runtime.cjs");
async function main() {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = typeof input === "string" ? input : input.url || String(input);
    if (/^https:\/\/(?:api\.openai\.com|(?:[a-z]+\.)?eodhd\.com)\//.test(url))
      return Promise.resolve(
        new Response(JSON.stringify({ error: "Offline browser test" }), {
          status: 503,
          headers: { "Content-Type": "application/json" },
        }),
      );
    return originalFetch(input, init);
  };
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "unmatt-browser-"));
  const runtime = await startRuntime({ directory });
  const browser = await chromium.launch({ headless: true });
  const output = path.join(__dirname, "../artifacts/browser");
  fs.mkdirSync(output, { recursive: true });
  let checks = 0;
  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
    });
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
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(runtime.origin);
    await page
      .getByRole("heading", { name: "Le tue scelte. Una visione più chiara." })
      .waitFor();
    checks++;
    assert.equal(await page.locator('nav a[href="/academy"]').count(), 0);
    assert.equal(await page.locator('nav a[href="/expert"]').count(), 0);
    checks += 2;
    await page.screenshot({
      path: path.join(output, "dashboard-desktop.png"),
      fullPage: true,
    });
    await page
      .getByRole("link", { name: "Importazioni e API", exact: true })
      .click();
    await page.getByLabel("Chiave API OpenAI").waitFor();
    assert.equal(await page.getByLabel("Modello", { exact: true }).count(), 0);
    await page
      .getByText(/Unmatt seleziona automaticamente il modello/)
      .waitFor();
    checks++;
    await page.getByLabel("Chiave API OpenAI").fill("qa-placeholder-not-real");
    await page.getByLabel("Token API EODHD").fill("qa-placeholder-not-real");
    const settingsRequest = page.waitForRequest(
      (request) =>
        request.url().endsWith("/api/local/settings") &&
        request.method() === "POST",
    );
    await page.getByRole("button", { name: "Salva configurazione" }).click();
    assert.equal(
      Object.hasOwn((await settingsRequest).postDataJSON(), "model"),
      false,
    );
    checks++;
    await page
      .getByRole("status")
      .filter({ hasText: "Configurazione salvata" })
      .waitFor();
    checks++;
    await page.reload();
    await page.getByLabel("Chiave API OpenAI").waitFor();
    assert.equal(await page.getByLabel("Chiave API OpenAI").inputValue(), "");
    assert.equal(await page.getByLabel("Token API EODHD").inputValue(), "");
    checks += 2;
    await page.screenshot({
      path: path.join(output, "connections-desktop.png"),
      fullPage: true,
    });
    await page
      .getByRole("link", { name: "Universo investibile", exact: true })
      .click();
    await page
      .getByRole("heading", { name: "Universo globale Unmatt", exact: true })
      .waitFor();
    await page.locator("tbody tr").first().waitFor();
    assert.equal(await page.locator("tbody tr").count(), 168);
    checks++;
    await page.getByLabel("Cerca uno strumento").fill("IE00BK5BQT80");
    assert.equal(await page.locator("tbody tr").count(), 1);
    checks++;
    const bad = Buffer.from(
      JSON.stringify({ format: "wrong", name: "Non valido", assets: [] }),
    );
    await page.locator("input[type=file]").setInputFiles({
      name: "bad.json",
      mimeType: "application/json",
      buffer: bad,
    });
    await page.getByRole("button", { name: "Conferma importazione" }).click();
    await page
      .getByRole("alert")
      .filter({ hasText: "Formato universo non supportato" })
      .waitFor();
    checks++;
    await page.getByRole("button", { name: "Annulla", exact: true }).click();
    await page.getByLabel("Cerca uno strumento").fill("");
    await page.screenshot({
      path: path.join(output, "universe-desktop.png"),
      fullPage: true,
    });
    const existingTab = await context.newPage();
    await existingTab.goto(`${runtime.origin}/dashboard`);
    await existingTab.locator(".local-hero").waitFor();
    await page.getByRole("link", { name: "Progetti", exact: true }).click();
    await page.getByLabel("Nome del progetto").fill("Progetto di prova");
    await page
      .getByRole("button", { name: "Crea progetto", exact: true })
      .click();
    await page.waitForURL("**/dashboard");
    await page
      .getByText("PROGETTO · Progetto di prova", { exact: false })
      .waitFor();
    checks++;
    const state = await (
      await context.request.get(`${runtime.origin}/api/local/state`)
    ).json();
    assert.notEqual(state.projectId, "personal");
    assert.equal(state.universe.count, 168);
    checks += 2;
    const previous = await existingTab.evaluate(
      async () => await (await fetch("/api/local/state")).json(),
    );
    assert.equal(previous.projectId, "personal");
    await existingTab.close();
    checks++;
    const {
      getRiskProfileQuestionnaire,
      scoreRiskProfileAnswers,
    } = require("../apps/server/src/services/investorRiskProfile.service");
    const answers = {};
    for (const section of getRiskProfileQuestionnaire().sections)
      for (const q of section.questions)
        answers[q.id] =
          q.type === "multi_select" ? [q.answers[1].id] : q.answers[0].id;
    const risk = scoreRiskProfileAnswers(answers);
    await runtime.db.collection("risk_profiles").insertOne({
      email: `${state.projectId}@local.unmatt.invalid`,
      answers: risk.answers,
      scores: risk.scores,
      result: risk.deterministicResult,
    });
    await page.goto(`${runtime.origin}/investor`);
    await page.locator("main").waitFor();
    assert(
      !(await page.locator("body").innerText()).includes("Application error"),
    );
    checks++;
    await page.goto(`${runtime.origin}/portfolio/create?mode=new`);
    await page.locator("section").first().waitFor();
    await page.waitForTimeout(600);
    assert(
      !(await page.locator("body").innerText()).includes("Application error"),
    );
    checks++;
    await page.screenshot({
      path: path.join(output, "wizard-desktop.png"),
      fullPage: true,
    });
    const fixture = path.join(
      __dirname,
      "../artifacts/live-portfolio-fixture.json",
    );
    if (fs.existsSync(fixture)) {
      const document = JSON.parse(fs.readFileSync(fixture, "utf8"));
      document._id = new (require("mongodb").ObjectId)();
      document.userEmail = `${state.projectId}@local.unmatt.invalid`;
      await runtime.db.collection("portfolios").insertOne(document);
      await runtime.db
        .collection("users")
        .updateOne(
          { email: document.userEmail },
          { $set: { "preferences.defaultPortfolioId": String(document._id) } },
        );
      await page.goto(
        `${runtime.origin}/portfolio/proposal?portfolioId=${document._id}`,
      );
      await page
        .getByText(document.result.holdings[0].isin, { exact: false })
        .first()
        .waitFor({ state: "attached", timeout: 20000 });
      assert(
        !(await page.locator("body").innerText()).includes("Application error"),
      );
      checks++;
      await page.screenshot({
        path: path.join(output, "generated-portfolio-desktop.png"),
        fullPage: true,
      });
    }
    await page.goto(`${runtime.origin}/archivio`);
    await page
      .getByLabel("Passphrase del backup")
      .fill("qa-long-backup-passphrase");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Esporta backup cifrato" }).click();
    const downloaded = await download;
    assert(downloaded.suggestedFilename().startsWith("unmatt-backup-"));
    checks++;
    const mobile = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      deviceScaleFactor: 1,
    });
    await mobile.addCookies([
      {
        name: "unmatt_session",
        value: runtime.sessionToken,
        url: runtime.origin,
        httpOnly: true,
        sameSite: "Strict",
      },
    ]);
    const phone = await mobile.newPage();
    for (const route of [
      "/dashboard",
      "/importazioni",
      "/universo",
      "/progetti",
      "/confronto",
      "/archivio",
    ]) {
      await phone.goto(`${runtime.origin}${route}`);
      await phone.locator(".local-intro,.local-hero").waitFor();
      const overflow = await phone.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      assert.equal(overflow, false, `Overflow at ${route}`);
      checks++;
    }
    await phone.goto(`${runtime.origin}/dashboard`);
    await phone.locator(".local-hero").waitFor();
    await phone.screenshot({
      path: path.join(output, "dashboard-mobile.png"),
      fullPage: true,
    });
    assert.deepEqual(errors, []);
    checks++;
    fs.writeFileSync(
      path.join(output, "result.json"),
      JSON.stringify({ checks, errors }, null, 2),
    );
    console.log(
      JSON.stringify({ ok: true, checks, screenshots: "artifacts/browser" }),
    );
  } finally {
    await browser.close();
    await runtime.close();
    fs.rmSync(directory, { recursive: true, force: true });
    globalThis.fetch = originalFetch;
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
