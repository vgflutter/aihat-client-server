function normalizeIsin(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, '').trim().toUpperCase() : '';
}

function round(value, digits = 4) {
  const number = Number(value);
  return Number.isFinite(number) ? Number(number.toFixed(digits)) : null;
}

function normalizeHoldingWeights(holdings) {
  const raw = holdings.map((holding) => Number(holding?.weight ?? holding?.allocation ?? holding?.weightPct));
  const finite = raw.map((value) => (Number.isFinite(value) && value >= 0 ? value : 0));
  const sum = finite.reduce((total, value) => total + value, 0);
  const multiplier = sum > 0 && sum <= 1.01 ? 100 : 1;
  return finite.map((value) => value * multiplier);
}

function isDirectInstrumentWithoutFundCharge(asset) {
  const kind = typeof asset?.k === 'string' ? asset.k.trim().toUpperCase() : '';
  return kind === 'STOCK' || kind === 'BOND';
}

function calculatePortfolioProductCost({ holdings, assetsByIsin, amount, baseCurrency } = {}) {
  const rows = Array.isArray(holdings) ? holdings : [];
  const weightsPct = normalizeHoldingWeights(rows);
  let coveredWeightPct = 0;
  let weightedAnnualCostPct = 0;
  let coveredHoldingsCount = 0;

  rows.forEach((holding, index) => {
    const isin = normalizeIsin(holding?.isin);
    const asset = isin ? assetsByIsin?.get(isin) || null : null;
    const weightPct = weightsPct[index];
    const storedCost = asset?.fundMetrics?.annualCostPct;
    let annualCostPct = null;
    if (storedCost != null && Number.isFinite(Number(storedCost)) && Number(storedCost) >= 0) {
      annualCostPct = Number(storedCost);
    } else if (isDirectInstrumentWithoutFundCharge(asset)) {
      annualCostPct = 0;
    }
    if (annualCostPct == null) return;

    coveredWeightPct += weightPct;
    weightedAnnualCostPct += (weightPct * annualCostPct) / 100;
    coveredHoldingsCount += 1;
  });

  const capital = Number(amount);
  const hasCost = coveredHoldingsCount > 0;
  return {
    annualRatePct: hasCost ? round(weightedAnnualCostPct, 4) : null,
    annualAmount:
      hasCost && Number.isFinite(capital) && capital >= 0 ? round((capital * weightedAnnualCostPct) / 100, 2) : null,
    currency: typeof baseCurrency === 'string' && baseCurrency.trim() ? baseCurrency.trim().toUpperCase() : null,
    coveragePct: round(Math.min(100, coveredWeightPct), 2),
    coveredHoldingsCount,
    totalHoldingsCount: rows.length,
  };
}

async function withPortfolioProductCost(db, doc) {
  const holdings = Array.isArray(doc?.result?.holdings) ? doc.result.holdings : [];
  if (!db || !doc || !holdings.length) return doc;

  const isins = [...new Set(holdings.map((holding) => normalizeIsin(holding?.isin)).filter(Boolean))];
  if(typeof db.projectId==='function') {
    await require('../../../../packages/local/market-metadata.cjs').refreshFundMetrics(db,{isins});
  }
  const assets = isins.length
    ? await db
        .collection('universe_assets')
        .find(
          { $or: [{ _id: { $in: isins } }, { isin: { $in: isins } }] },
          { projection: { _id: 1, isin: 1, k: 1, fundMetrics: 1 } }
        )
        .toArray()
    : [];
  const assetsByIsin = new Map(
    assets.map((asset) => [normalizeIsin(asset?.isin || asset?._id), asset]).filter(([isin]) => Boolean(isin))
  );
  const productCost = calculatePortfolioProductCost({
    holdings,
    assetsByIsin,
    amount: doc?.portfolioInput?.amount,
    baseCurrency: doc?.portfolioInput?.baseCurrency,
  });

  return {
    ...doc,
    result: {
      ...doc.result,
      productCost,
    },
  };
}

module.exports = {
  calculatePortfolioProductCost,
  withPortfolioProductCost,
};
