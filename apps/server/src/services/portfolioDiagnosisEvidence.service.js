const DIAGNOSIS_EVIDENCE_VERSION = 'diagnosis_evidence_v3';

const STANDARD_ASSET_CLASSES = new Set(['equity', 'equities', 'bond', 'bonds', 'cash', 'commodity', 'commodities']);
const EXPLICIT_STRUCTURED_TYPES = new Set([
  'certificate',
  'certificates',
  'structured note',
  'structured product',
  'structured security',
]);

function normalizeText(value) {
  return typeof value === 'string' ? value.trim().toLowerCase().replace(/[_-]+/g, ' ') : '';
}

function pct(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Number((number * 100).toFixed(4)) : 0;
}

function holdingWeight(holding) {
  const number = Number(holding?.weight);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function hasExplicitDurationEvidence(holding) {
  if (typeof holding?.durationBucket === 'string' && holding.durationBucket.trim()) return true;
  return [holding?.durationYears, holding?.effectiveDuration, holding?.modifiedDuration].some(
    (value) => value != null && value !== '' && Number.isFinite(Number(value))
  );
}

function isExplicitStructuredInstrument(holding) {
  return [holding?.type, holding?.productType, holding?.securityType]
    .map(normalizeText)
    .some((value) => EXPLICIT_STRUCTURED_TYPES.has(value));
}

function isDirectCashHolding(holding) {
  const kind = normalizeText(holding?.k || holding?.kind).toUpperCase();
  const categoryId = String(holding?.categoryId || holding?.cat || '')
    .trim()
    .toUpperCase();
  return kind === 'CASH' || categoryId === 'CASH_DIRECT' || categoryId === 'CASH_DOCUMENT_BALANCE';
}

function buildPortfolioDiagnosisEvidence({
  holdings,
  volatilitySymbols = new Set(),
  sectorSymbols = new Set(),
  geographySymbols = new Set(),
  liquiditySymbols = new Set(),
} = {}) {
  const rows = Array.isArray(holdings) ? holdings : [];
  const totalWeight = rows.reduce((sum, holding) => sum + holdingWeight(holding), 0);
  const denominator = totalWeight > 0 ? totalWeight : 1;
  const sumWeight = (predicate) =>
    rows.reduce((sum, holding) => (predicate(holding) ? sum + holdingWeight(holding) : sum), 0) / denominator;
  const hasSymbol = (symbols, holding) =>
    typeof holding?.symbol === 'string' && holding.symbol.trim() && symbols.has(holding.symbol);

  const bondRows = rows.filter((holding) => ['bond', 'bonds'].includes(normalizeText(holding?.assetClass)));
  const bondWeight = bondRows.reduce((sum, holding) => sum + holdingWeight(holding), 0);
  const durationWeight = bondRows.reduce(
    (sum, holding) => (hasExplicitDurationEvidence(holding) ? sum + holdingWeight(holding) : sum),
    0
  );

  return {
    methodology: DIAGNOSIS_EVIDENCE_VERSION,
    total_holdings: rows.length,
    classified_standard_asset_classes_weight_pct: pct(
      sumWeight((holding) => STANDARD_ASSET_CLASSES.has(normalizeText(holding?.assetClass)))
    ),
    outside_standard_asset_classes_weight_pct: pct(
      sumWeight((holding) => !STANDARD_ASSET_CLASSES.has(normalizeText(holding?.assetClass)))
    ),
    explicitly_structured_weight_pct: pct(sumWeight(isExplicitStructuredInstrument)),
    explicitly_structured_holdings: rows.filter(isExplicitStructuredInstrument).length,
    direct_cash_weight_pct: pct(sumWeight(isDirectCashHolding)),
    volatility_coverage_weight_pct: pct(sumWeight((holding) => hasSymbol(volatilitySymbols, holding))),
    sector_lookthrough_coverage_weight_pct: pct(sumWeight((holding) => hasSymbol(sectorSymbols, holding))),
    geography_lookthrough_coverage_weight_pct: pct(sumWeight((holding) => hasSymbol(geographySymbols, holding))),
    liquidity_coverage_weight_pct: pct(sumWeight((holding) => hasSymbol(liquiditySymbols, holding))),
    duration: {
      evidence_source: 'explicit_fields_only',
      bond_weight_pct: pct(bondWeight / denominator),
      covered_bond_weight_pct: pct(durationWeight / denominator),
      coverage_pct_of_bond_weight: bondWeight > 0 ? pct(durationWeight / bondWeight) : 100,
      holdings_with_explicit_duration: bondRows.filter(hasExplicitDurationEvidence).length,
      total_bond_holdings: bondRows.length,
    },
  };
}

module.exports = {
  DIAGNOSIS_EVIDENCE_VERSION,
  buildPortfolioDiagnosisEvidence,
  hasExplicitDurationEvidence,
  isDirectCashHolding,
  isExplicitStructuredInstrument,
};
