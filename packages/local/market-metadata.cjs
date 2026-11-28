const { eodhdGet } = require("../../apps/server/src/utils/eodhdClient");
const {
  normalizeEodhdFundMetrics,
} = require("../../apps/server/src/utils/eodhdFundMetrics");
// Uses the existing percentage normalization, never ships provider metrics in a universe package.
async function refreshFundMetrics(db, { isins, force = false } = {}) {
  if (!process.env.EODHD_API_TOKEN)
    return { updated: 0, unavailable: 0, skipped: true };
  const filter = isins?.length ? { _id: { $in: isins } } : {};
  const assets = (
    await db.collection("universe_assets").find(filter).toArray()
  ).filter(
    (a) =>
      (String(a.k).startsWith("ETF_") || a.k === "ETC") &&
      a.symbol &&
      (force ||
        !a.fundMetricsCheckedAt ||
        Date.now() - new Date(a.fundMetricsCheckedAt).getTime() > 7 * 86400000),
  );
  let cursor = 0,
    updated = 0,
    unavailable = 0;
  async function worker() {
    while (cursor < assets.length) {
      const asset = assets[cursor++];
      try {
        const data = await eodhdGet(
          `/v1.1/fundamentals/${encodeURIComponent(asset.symbol)}`,
          { filter: "ETF_Data" },
        );
        const metrics = normalizeEodhdFundMetrics(data?.ETF_Data || data);
        await db.collection("universe_assets").updateOne(
          { _id: asset._id },
          {
            $set: {
              ...(metrics ? { fundMetrics: metrics } : {}),
              fundMetricsCheckedAt: new Date(),
            },
          },
        );
        if (metrics) updated++;
        else unavailable++;
      } catch {
        unavailable++;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, assets.length) }, worker));
  return { updated, unavailable, inspected: assets.length };
}
module.exports = { refreshFundMetrics };
