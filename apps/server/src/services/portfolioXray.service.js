const { eodhdGet } = require('../utils/eodhdClient');
const { fetchEodhdEtfData } = require('../utils/eodhdEtfData');

const COMPANY_SUFFIXES = /\b(incorporated|inc|corporation|corp|company|co|limited|ltd|plc|sa|se|ag|nv|spa|holdings?)\b/g;

function normalizeText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeSymbol(value) {
  return normalizeText(value).toUpperCase();
}

function normalizeWeight01(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed > 1 ? parsed / 100 : parsed;
}

function normalizePortfolioHoldings(holdingsRaw) {
  const rows = (Array.isArray(holdingsRaw) ? holdingsRaw : [])
    .map((holding) => ({
      symbol: normalizeSymbol(holding?.symbol || holding?.ticker),
      name: normalizeText(holding?.name) || null,
      isin: normalizeSymbol(holding?.isin) || null,
      weight: normalizeWeight01(holding?.weight ?? holding?.allocation ?? holding?.weightPct),
      kind: normalizeSymbol(holding?.k || holding?.kind),
      assetClass: normalizeText(holding?.assetClass),
      categoryId: normalizeSymbol(holding?.categoryId),
    }))
    .filter((holding) => holding.symbol && holding.weight);
  const total = rows.reduce((sum, holding) => sum + holding.weight, 0);
  if (!(total > 0)) return [];
  return rows.map((holding) => ({ ...holding, weight: holding.weight / total }));
}

function normalizeCompanyName(value) {
  return normalizeText(value)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(COMPANY_SUFFIXES, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeListingSymbol(value) {
  const symbol = normalizeSymbol(value);
  if (!symbol) return '';
  const parts = symbol.split('.');
  return parts.length > 1 ? parts.slice(0, -1).join('.') : symbol;
}

function companyKey({ name, symbol }) {
  const normalizedName = normalizeCompanyName(name);
  if (normalizedName) return `name:${normalizedName}`;
  const normalizedSymbol = normalizeListingSymbol(symbol);
  return normalizedSymbol ? `symbol:${normalizedSymbol}` : null;
}

function roundPct(value, decimals = 2) {
  return Number(Number(value || 0).toFixed(decimals));
}

function isEquityConstituent(holding) {
  const assetClass = normalizeText(holding?.assetClass).toLowerCase();
  if (/(stock|equity|share)/.test(assetClass)) return true;
  return Boolean(normalizeText(holding?.sector) || normalizeText(holding?.industry));
}

function isEquityFund(metadata) {
  const text = [metadata?.info?.assetClass, metadata?.info?.category]
    .map((value) => normalizeText(value).toLowerCase())
    .join(' ');
  return /(stock|equity|shares?)/.test(text);
}

function isDirectEquity(general) {
  const type = normalizeText(general?.Type).toLowerCase();
  return /(common stock|preferred stock|equity|stock)/.test(type) && !/(etf|fund|etc|etn)/.test(type);
}

function classifySavedHolding(holding) {
  const kind = normalizeSymbol(holding?.kind);
  const assetClass = normalizeText(holding?.assetClass).toLowerCase();
  const categoryId = normalizeSymbol(holding?.categoryId);

  if (kind === 'STOCK') return 'direct_equity';
  if (kind.startsWith('ETF_EQ') || categoryId.startsWith('EQ_')) return 'equity_fund';
  if (
    kind.startsWith('ETF_BD') ||
    kind.startsWith('ETF_MM') ||
    kind.startsWith('ETF_CM') ||
    kind === 'ETC' ||
    categoryId.startsWith('BD_') ||
    categoryId.startsWith('CASH_') ||
    categoryId.startsWith('CM_') ||
    categoryId.startsWith('ALT_') ||
    /(bond|fixed income|cash|money market|commodity|commodities|crypto)/.test(assetClass)
  ) {
    return 'non_equity';
  }
  return 'unknown';
}

function upsertCompany(companies, identity, contribution) {
  const key = companyKey(identity);
  if (!key) return null;
  const current = companies.get(key) || {
    key,
    name: normalizeText(identity.name) || normalizeListingSymbol(identity.symbol) || '—',
    symbol: normalizeSymbol(identity.symbol) || null,
    directPct: 0,
    viaEtfPct: 0,
    sources: new Map(),
  };
  if (!current.symbol && identity.symbol) current.symbol = normalizeSymbol(identity.symbol);
  if (contribution.kind === 'direct') {
    current.directPct += contribution.weightPct;
  } else {
    current.viaEtfPct += contribution.weightPct;
    current.sources.set(contribution.etfSymbol, (current.sources.get(contribution.etfSymbol) || 0) + contribution.weightPct);
  }
  companies.set(key, current);
  return key;
}

function buildPairwiseOverlaps(etfs) {
  const overlaps = [];
  for (let leftIndex = 0; leftIndex < etfs.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < etfs.length; rightIndex += 1) {
      const left = etfs[leftIndex];
      const right = etfs[rightIndex];
      let overlapPct = 0;
      let sharedCompanies = 0;
      left.companyWeights.forEach((leftWeight, key) => {
        const rightWeight = right.companyWeights.get(key);
        if (!(rightWeight > 0)) return;
        overlapPct += Math.min(leftWeight, rightWeight);
        sharedCompanies += 1;
      });
      if (!(overlapPct > 0)) continue;
      overlaps.push({
        leftSymbol: left.symbol,
        leftName: left.name,
        rightSymbol: right.symbol,
        rightName: right.name,
        overlapPct: roundPct(overlapPct),
        sharedCompanies,
        leftHoldingsCoveragePct: roundPct(left.holdingsCoveragePct),
        rightHoldingsCoveragePct: roundPct(right.holdingsCoveragePct),
      });
    }
  }
  return overlaps.sort((left, right) => right.overlapPct - left.overlapPct).slice(0, 8);
}

async function buildPortfolioXrayAnalysis({
  holdingsRaw,
  fetchEtfData = fetchEodhdEtfData,
  fetchGeneral = (symbol) => eodhdGet(`/v1.1/fundamentals/${encodeURIComponent(symbol)}`, { filter: 'General' }),
} = {}) {
  const holdings = normalizePortfolioHoldings(holdingsRaw);
  const companies = new Map();
  const equityEtfs = [];
  const skipped = [];
  let equityPortfolioWeightPct = 0;
  let coveredPortfolioWeightPct = 0;
  const dataSources = [];

  await Promise.all(
    holdings.map(async (holding) => {
      try {
        const savedClassification = classifySavedHolding(holding);
        if (savedClassification === 'direct_equity') {
          const portfolioWeightPct = holding.weight * 100;
          equityPortfolioWeightPct += portfolioWeightPct;
          coveredPortfolioWeightPct += portfolioWeightPct;
          upsertCompany(
            companies,
            { name: holding.name, symbol: holding.symbol },
            { kind: 'direct', weightPct: portfolioWeightPct }
          );
          return;
        }
        if (savedClassification === 'non_equity') {
          skipped.push({ symbol: holding.symbol, reason: 'not_equity' });
          return;
        }

        const metadata = await fetchEtfData(holding.symbol, {
          fallback: true,
          sections: ['holdings'],
          expectedIsin: holding.isin,
        }).catch(() => null);
        const rawEtfHoldings = Array.isArray(metadata?.holdings) ? metadata.holdings : [];
        const equityRows = rawEtfHoldings.filter(
          (row) => isEquityConstituent(row) && Number(row?.weightPct) > 0 && companyKey(row)
        );

        if (equityRows.length) {
          dataSources.push(...(metadata?.dataSources || []).filter((source) => source.section === 'holdings'));
          const portfolioWeightPct = holding.weight * 100;
          const companyWeights = new Map();
          const holdingsCoveragePct = Math.min(
            100,
            equityRows.reduce((sum, row) => sum + Number(row.weightPct || 0), 0)
          );
          equityPortfolioWeightPct += portfolioWeightPct;
          coveredPortfolioWeightPct += portfolioWeightPct * (holdingsCoveragePct / 100);

          equityRows.forEach((row) => {
            const key = upsertCompany(
              companies,
              { name: row.name, symbol: row.symbol },
              {
                kind: 'etf',
                etfSymbol: holding.symbol,
                weightPct: portfolioWeightPct * (Number(row.weightPct) / 100),
              }
            );
            if (key) companyWeights.set(key, (companyWeights.get(key) || 0) + Number(row.weightPct));
          });

          equityEtfs.push({
            symbol: holding.symbol,
            name: holding.name || metadata?.info?.name || holding.symbol,
            portfolioWeightPct,
            holdingsCoveragePct,
            companyWeights,
          });
          return;
        }

        if (savedClassification === 'equity_fund' || isEquityFund(metadata)) {
          equityPortfolioWeightPct += holding.weight * 100;
          skipped.push({ symbol: holding.symbol, reason: 'equity_holdings_unavailable' });
          return;
        }

        const general = await fetchGeneral(holding.symbol).catch(() => null);
        if (isDirectEquity(general)) {
          const portfolioWeightPct = holding.weight * 100;
          equityPortfolioWeightPct += portfolioWeightPct;
          coveredPortfolioWeightPct += portfolioWeightPct;
          upsertCompany(
            companies,
            {
              name: normalizeText(general?.Name) || holding.name,
              symbol: holding.symbol,
            },
            { kind: 'direct', weightPct: portfolioWeightPct }
          );
          return;
        }

        skipped.push({ symbol: holding.symbol, reason: 'not_equity' });
      } catch {
        skipped.push({ symbol: holding.symbol, reason: 'data_unavailable' });
      }
    })
  );

  const companyExposures = Array.from(companies.values())
    .map((company) => ({
      name: company.name,
      symbol: company.symbol,
      directPct: roundPct(company.directPct),
      viaEtfPct: roundPct(company.viaEtfPct),
      totalPct: roundPct(company.directPct + company.viaEtfPct),
      sourceEtfs: Array.from(company.sources.entries())
        .map(([symbol, weightPct]) => ({ symbol, weightPct: roundPct(weightPct) }))
        .sort((left, right) => right.weightPct - left.weightPct),
    }))
    .sort((left, right) => right.totalPct - left.totalPct);

  const sumTop = (count) => roundPct(companyExposures.slice(0, count).reduce((sum, row) => sum + row.totalPct, 0));
  const coveragePct =
    equityPortfolioWeightPct > 0 ? Math.min(100, (coveredPortfolioWeightPct / equityPortfolioWeightPct) * 100) : 0;

  return {
    payload: {
      computedAt: new Date().toISOString(),
      ...(dataSources.length ? { dataSources } : {}),
      method: 'equity_lookthrough_weighted_overlap_v1',
      matchingMethod: 'normalized_company_name_then_listing_symbol_v1',
      equityPortfolioWeightPct: roundPct(equityPortfolioWeightPct),
      coveredPortfolioWeightPct: roundPct(coveredPortfolioWeightPct),
      coveragePct: roundPct(coveragePct),
      analyzedEtfs: equityEtfs.map((etf) => ({
        symbol: etf.symbol,
        name: etf.name,
        portfolioWeightPct: roundPct(etf.portfolioWeightPct),
        holdingsCoveragePct: roundPct(etf.holdingsCoveragePct),
      })),
      directEquitiesCount: companyExposures.filter((row) => row.directPct > 0).length,
      companyExposures: companyExposures.slice(0, 25),
      concentration: {
        top5Pct: sumTop(5),
        top10Pct: sumTop(10),
      },
      overlaps: buildPairwiseOverlaps(equityEtfs),
      skipped,
    },
  };
}

module.exports = {
  buildPairwiseOverlaps,
  buildPortfolioXrayAnalysis,
  companyKey,
  classifySavedHolding,
  isDirectEquity,
  isEquityConstituent,
  normalizeCompanyName,
  normalizePortfolioHoldings,
};
