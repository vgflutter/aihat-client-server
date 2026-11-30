const { _electron } = require("@playwright/test");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  assert = require("node:assert/strict");
async function main() {
  const executable =
    process.env.UNMATT_DESKTOP_EXECUTABLE ||
    path.join(
      __dirname,
      `../release/${process.arch === "arm64" ? "mac-arm64" : "mac"}/Unmatt.app/Contents/MacOS/Unmatt`,
    );
  if (process.platform === "darwin") {
    require("./verify-macos.cjs").verifyBundle(
      path.resolve(path.dirname(executable), "../.."),
    );
  }
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "unmatt-desktop-"));
  let application;
  try {
    const environment = { ...process.env, UNMATT_DATA_DIR: directory };
    delete environment.ELECTRON_RUN_AS_NODE;
    application = await _electron.launch({
      executablePath: executable,
      args: [`--user-data-dir=${directory}`],
      env: environment,
      timeout: 60000,
    });
    const page = await application.firstWindow({ timeout: 60000 });
    await page
      .getByRole("heading", { name: "Le tue scelte. Una visione più chiara." })
      .waitFor({ timeout: 60000 });
    const info = await application.evaluate(({ app }) => ({
      packaged: app.isPackaged,
      electron: process.versions.electron,
      node: process.versions.node,
    }));
    assert.equal(info.packaged, true);
    await page
      .getByRole("link", { name: "Importazioni e API", exact: true })
      .click();
    await page.getByLabel("Chiave API OpenAI").waitFor();
    assert.equal(await page.getByLabel("Modello", { exact: true }).count(), 0);
    await page
      .getByText(/Unmatt seleziona automaticamente il modello/)
      .waitFor();
    await page
      .getByRole("link", { name: "Universo investibile", exact: true })
      .click();
    await page.locator("tbody tr").first().waitFor();
    assert.equal(await page.locator("tbody tr").count(), 168);
    const security = await page.evaluate(() => ({
      node: typeof window.require,
      process: typeof window.process,
    }));
    assert.equal(security.node, "undefined");
    assert.equal(security.process, "undefined");
    fs.mkdirSync(path.join(__dirname, "../artifacts/desktop"), {
      recursive: true,
    });
    await page.screenshot({
      path: path.join(__dirname, "../artifacts/desktop/packaged-macos.png"),
    });
    fs.writeFileSync(
      path.join(__dirname, "../artifacts/desktop/result.json"),
      JSON.stringify(
        { ok: true, ...info, rendererNodeDisabled: true, universeAssets: 168 },
        null,
        2,
      ),
    );
    console.log(
      JSON.stringify({
        ok: true,
        ...info,
        rendererNodeDisabled: true,
        universeAssets: 168,
      }),
    );
  } finally {
    if (application) {
      const child = application.process();
      const timer = setTimeout(() => child.kill("SIGTERM"), 7000);
      try {
        await application.close();
      } finally {
        clearTimeout(timer);
      }
    }
    fs.rmSync(directory, { recursive: true, force: true });
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
