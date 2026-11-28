const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { LocalDatabase } = require("../packages/local/database.cjs");
const {
  bundledUniverse,
  installUniverse,
  currentUniverse,
} = require("../packages/local/universe.cjs");
const { refreshFundMetrics } = require("../packages/local/market-metadata.cjs");
test("runtime fund costs use the original normalization and remain outside exported packages", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "unmatt-metadata-"));
  const db = await LocalDatabase.open(path.join(directory, "archive.sqlite"));
  const originalFetch = global.fetch;
  const oldKey = process.env.EODHD_API_TOKEN;
  process.env.EODHD_API_TOKEN = "isolated-test-token";
  let requests = 0;
  try {
    db.runInProject("personal", () => installUniverse(db, bundledUniverse()));
    const asset = (
      await db.collection("universe_assets").find({}).toArray()
    ).find((a) => a.k.startsWith("ETF_") && a.symbol);
    global.fetch = async () => {
      requests++;
      return new Response(JSON.stringify({ Ongoing_Charge: "0.2000" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };
    const result = await refreshFundMetrics(db, { isins: [asset.isin] });
    assert.equal(result.updated, 1);
    assert.equal(
      (await db.collection("universe_assets").findOne({ _id: asset._id }))
        .fundMetrics.annualCostPct,
      0.2,
    );
    await refreshFundMetrics(db, { isins: [asset.isin] });
    assert.equal(requests, 1);
    assert(
      (await currentUniverse(db)).package.assets.every((a) => !a.fundMetrics),
    );
  } finally {
    global.fetch = originalFetch;
    if (oldKey) process.env.EODHD_API_TOKEN = oldKey;
    else delete process.env.EODHD_API_TOKEN;
    db.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
