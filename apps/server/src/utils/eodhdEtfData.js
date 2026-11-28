const { eodhdGet } = require('./eodhdClient');

const COMPOSITION_SECTIONS = ['holdings', 'sectorWeightings', 'regionWeightings'];
const MAX_FALLBACK_CANDIDATES = 6;

function normalizeIsin(value) {
  const isin = String(value || '')
    .trim()
    .toUpperCase();
  return /^[A-Z0-9]{12}$/.test(isin) ? isin : null;
}

function recordDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? value : null;
}

function parsePercent(value) {
  const parsed = Number(typeof value === 'string' ? value.replace('%', '').trim() : value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function normalizeWeightMap(section, valueKey, labelKey) {
  if (!section || typeof section !== 'object' || Array.isArray(section)) return [];
  return Object.entries(section)
    .map(([label, value]) => {
      const weightPct = parsePercent(value?.[valueKey]);
      return weightPct == null ? null : { [labelKey]: label, weightPct };
    })
    .filter(Boolean);
}

function normalizeEtfHoldings(section) {
  if (!section || typeof section !== 'object' || Array.isArray(section)) return [];
  return Object.entries(section)
    .map(([symbol, holding]) => {
      if (!holding || typeof holding !== 'object') return null;
      return {
        symbol,
        name: holding.Name || null,
        assetClass: holding.Asset_Class || null,
        sector: holding.Sector || null,
        industry: holding.Industry || null,
        country: holding.Country || null,
        region: holding.Region || null,
        weightPct: parsePercent(holding['Assets_%']),
      };
    })
    .filter(Boolean);
}

function describeAssetAllocation(section) {
  if (!section || typeof section !== 'object' || Array.isArray(section)) return null;
  const labels = Object.entries(section)
    .map(([label, value]) => ({ label, weight: parsePercent(value?.['Net_Assets_%']) }))
    .filter((row) => row.weight != null)
    .sort((left, right) => right.weight - left.weight)
    .slice(0, 3)
    .map((row) => row.label);
  return labels.length ? labels.join(', ') : null;
}

function normalizeEtfData(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  return {
    info: {
      name: payload.Company_Name || null,
      assetClass: describeAssetAllocation(payload.Asset_Allocation),
      category: payload.Index_Name || null,
      family: null,
      description: null,
    },
    holdings: normalizeEtfHoldings(payload.Holdings),
    sectorWeightings: normalizeWeightMap(payload.Sector_Weights, 'Equity_%', 'sector'),
    regionWeightings: normalizeWeightMap(payload.World_Regions, 'Equity_%', 'region'),
  };
}

function sectionCoverage(rows) {
  return rows.reduce((sum, row) => sum + Number(row.weightPct || 0), 0);
}

function validFallbackSection(rows) {
  const coverage = sectionCoverage(rows);
  return rows.length > 0 && coverage > 0 && coverage <= 100.5;
}

/** Recover composition only. Never replace the trading symbol, prices or history. */
async function recoverComposition(primary, payload, requestedSymbol, options) {
  const isin = normalizeIsin(payload.ISIN);
  const expectedIsin = normalizeIsin(options.expectedIsin);
  if (!isin || (expectedIsin && expectedIsin !== isin)) return primary;
  const required = options.sections || COMPOSITION_SECTIONS;
  if (!required.some((section) => COMPOSITION_SECTIONS.includes(section) && !(sectionCoverage(primary[section]) > 0)))
    return primary;

  const mapping = await eodhdGet('/id-mapping', {
    'filter[isin]': isin,
    'page[limit]': 100,
    'page[offset]': 0,
  }).catch(() => null);
  let rows = [];
  if (Array.isArray(mapping)) rows = mapping;
  if (Array.isArray(mapping?.data)) rows = mapping.data;
  const symbols = [
    ...new Set(
      rows
        .filter((row) => normalizeIsin(row?.isin) === isin && typeof row?.symbol === 'string')
        .map((row) => row.symbol.trim())
        .filter((candidate) => candidate && candidate.toUpperCase() !== requestedSymbol)
    ),
  ]
    .sort((left, right) => Number(/_old\b/i.test(left)) - Number(/_old\b/i.test(right)) || left.localeCompare(right))
    .slice(0, MAX_FALLBACK_CANDIDATES);

  const candidates = [];
  await Promise.all(
    symbols.map(async (sourceSymbol) => {
      // Preserve the spelling supplied by ID Mapping (including the _old suffix).
      const record = await eodhdGet(`/v1.1/fundamentals/${encodeURIComponent(sourceSymbol)}`).catch(() => null);
      if (!record || !/ETF|FUND/i.test(String(record.General?.Type || ''))) return;
      const etf = record.ETF_Data;
      if (normalizeIsin(etf?.ISIN) !== isin) return;
      const generalIsin = normalizeIsin(record.General?.ISIN);
      if (generalIsin && generalIsin !== isin) return;
      const data = normalizeEtfData(etf);
      if (!data) return;
      candidates.push({
        data,
        sourceSymbol,
        isin,
        recordUpdatedAt: recordDate(record.General?.UpdatedAt),
        legacyRecord: /_old\b/i.test(sourceSymbol),
      });
    })
  );

  const recovered = { ...primary };
  const dataSources = [];
  COMPOSITION_SECTIONS.forEach((section) => {
    // A partial but available current section remains authoritative.
    if (sectionCoverage(primary[section]) > 0) return;
    const available = candidates.filter((candidate) => validFallbackSection(candidate.data[section]));
    available.sort(
      (left, right) =>
        String(right.recordUpdatedAt || '').localeCompare(left.recordUpdatedAt || '') ||
        Number(left.legacyRecord) - Number(right.legacyRecord) ||
        sectionCoverage(right.data[section]) - sectionCoverage(left.data[section]) ||
        left.sourceSymbol.localeCompare(right.sourceSymbol)
    );
    const source = available[0];
    if (!source) return;
    recovered[section] = source.data[section];
    dataSources.push({
      provider: 'eodhd',
      requestedSymbol,
      sourceSymbol: source.sourceSymbol,
      isin,
      section,
      recordUpdatedAt: source.recordUpdatedAt,
      compositionAsOf: null,
      legacyRecord: source.legacyRecord,
      fallback: true,
      coveragePct: Number(Math.min(100, sectionCoverage(source.data[section])).toFixed(4)),
    });
  });
  return dataSources.length ? { ...recovered, dataSources } : primary;
}

async function fetchEodhdEtfData(symbol, options = {}) {
  const normalized = typeof symbol === 'string' ? symbol.trim().toUpperCase() : '';
  if (!normalized) return null;
  const payload = await eodhdGet(`/v1.1/fundamentals/${encodeURIComponent(normalized)}`, { filter: 'ETF_Data' });
  const primary = normalizeEtfData(payload);
  if (!primary || options.fallback !== true) return primary;
  return recoverComposition(primary, payload, normalized, options);
}

module.exports = {
  describeAssetAllocation,
  fetchEodhdEtfData,
  normalizeEtfHoldings,
  normalizeWeightMap,
  parsePercent,
};
