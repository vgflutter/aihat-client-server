// walletPerformance.js

const { eodhdGet } = require('./eodhdClient');

const FX_FETCH_ATTEMPTS = 3;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createWalletDataMethod({ base, coverageWeight, warnings }) {
  return {
    mode: 'real',
    source: 'provider_quotes',
    fxIncluded: true,
    baseCurrency: base || null,
    coverage: typeof coverageWeight === 'number' && Number.isFinite(coverageWeight) ? coverageWeight : null,
    limitations: Array.isArray(warnings) ? warnings : [],
  };
}

function normalizeWeight(w) {
  const n = Number(w);
  if (!Number.isFinite(n)) return null;
  // accetta 0.2 o 20
  return n > 1 ? n / 100 : n;
}

function normalizeWeightVector(values) {
  const parsed = values.map((value) => Number(value));
  if (parsed.some((value) => !Number.isFinite(value) || value < 0)) return null;
  const total = parsed.reduce((sum, value) => sum + value, 0);
  if (!(total > 0)) return null;
  return parsed.map((value) => value / total);
}

function hasReliablePerformanceBaseline(holding) {
  const exchange = String(holding?.m?.ex || '')
    .trim()
    .toUpperCase();
  const asOf = typeof holding?.m?.asOf === 'string' ? new Date(holding.m.asOf) : null;
  return exchange !== 'BANK_DOCUMENT' && asOf instanceof Date && !Number.isNaN(asOf.getTime());
}

function resolveCreationThenBase({ targetBase, fxRate, thenInstrValue, fxThen }) {
  if (typeof targetBase === 'number' && Number.isFinite(targetBase)) {
    return targetBase;
  }
  if (typeof fxRate === 'number' && Number.isFinite(fxRate) && fxRate > 0) {
    return thenInstrValue / fxRate;
  }
  return thenInstrValue * fxThen;
}

/**
 * Ritorna snapshot wallet in baseCurrency:
 * - walletThenBase (≈ amount investito, ma ricalcolato da snapshot)
 * - walletNowBase
 * - retPctBase
 *
 * Assunzione semplice: amount e weights definiscono le quantità iniziali.
 */
/* async function computeWalletSnapshot({ doc, investorDefaults, now, symbolToSnapshot, fxRateToBase }) {
  const base = doc?.portfolioInput?.baseCurrency;

  const amount = typeof doc?.portfolioInput?.amount === 'number' ? doc.portfolioInput.amount : null;
  const holdings = doc?.result?.holdings ?? [];

  if (!amount || holdings.length === 0) {
    return {
      asOf: now.toISOString(),
      base,
      wallet: null,
      warnings: ['Missing amount or holdings.'],
    };
  }

  // 1) recupera snapshot NOW per ogni holding
  const nowSnaps = await Promise.all(
    holdings.map(async (h) => {
      const symbol = h?.symbol ?? null;
      const snapNow = symbol ? await symbolToSnapshot(symbol) : null; // { px, ccy, ex }
      return { isin: h?.isin ?? null, symbol, snapNow };
    })
  );

  // 2) carica FX rate per tutte le currency coinvolte
  const ccySet = new Set();
  for (const h of holdings) {
    if (h?.m?.ccy) ccySet.add(String(h.m.ccy).toUpperCase());
  }
  for (const x of nowSnaps) {
    if (x?.snapNow?.ccy) ccySet.add(String(x.snapNow.ccy).toUpperCase());
  }

  const fxMap = {}; // { [ccy]: rateToBase }
  await Promise.all(
    [...ccySet].map(async (ccy) => {
      fxMap[ccy] = await fxRateToBase(ccy, base); // number | null
    })
  );

  // 3) calcolo wallet (units derivati da amount+weights)
  let walletThenBase = 0;
  let walletNowBase = 0;
  let coverageWeight = 0;

  for (let i = 0; i < holdings.length; i++) {
    const h = holdings[i];
    const w = normalizeWeight(h?.weight);

    const pxThen = typeof h?.m?.px === 'number' ? h.m.px : null;
    const ccyThen = h?.m?.ccy ? String(h.m.ccy).toUpperCase() : null;

    const snapNow = nowSnaps[i]?.snapNow ?? null;
    const pxNow = typeof snapNow?.px === 'number' ? snapNow.px : null;
    const ccyNow = snapNow?.ccy ? String(snapNow.ccy).toUpperCase() : null;

    if (w == null || pxThen == null || pxNow == null || !ccyThen || !ccyNow) continue;

    const fxThen = ccyThen === base ? 1 : fxMap[ccyThen];
    const fxNow = ccyNow === base ? 1 : fxMap[ccyNow];
    if (typeof fxThen !== 'number' || typeof fxNow !== 'number') continue;

    const allocBase = amount * w;

    // prezzi in base currency
    const pxThenBase = pxThen * fxThen;
    const pxNowBase = pxNow * fxNow;

    if (pxThenBase <= 0) continue;

    const units = allocBase / pxThenBase;

    walletThenBase += allocBase; // per costruzione
    walletNowBase += units * pxNowBase; // valore attuale
    coverageWeight += w * 100;
  }

  const retPctBase = walletThenBase > 0 ? (walletNowBase / walletThenBase - 1) * 100 : null;

  const warnings = [];
  if (coverageWeight < 100) {
    warnings.push(`Computed on ${coverageWeight}% weight coverage (missing snapshots/FX for the rest).`);
  }

  return {
    asOf: now.toISOString(),
    base,
    wallet: {
      thenBase: walletThenBase,
      nowBase: walletNowBase,
      retPctBase,
      coverageWeight,
    },
    warnings,
  };
}
*/

async function computeWalletSnapshot({ doc, now, symbolToSnapshot, fxRateToBase: fxRateToBaseFn }) {
  const rawBase = typeof doc?.portfolioInput?.baseCurrency === 'string' ? doc.portfolioInput.baseCurrency.trim() : '';
  if (!rawBase) {
    const error = new Error('A valid portfolioInput.baseCurrency is required to compute wallet performance.');
    error.code = 'PORTFOLIO_BASE_CURRENCY_REQUIRED';
    throw error;
  }

  const base = String(rawBase).trim().toUpperCase();

  const budgetBase = typeof doc?.portfolioInput?.amount === 'number' ? doc.portfolioInput.amount : null;

  const holdings = doc?.result?.holdings ?? [];
  if (holdings.length === 0) {
    const warnings = ['Missing holdings.'];
    return {
      asOf: now.toISOString(),
      base,
      wallet: null,
      warnings,
      dataMethod: createWalletDataMethod({ base, coverageWeight: 0, warnings }),
    };
  }

  if (typeof budgetBase !== 'number') {
    const warnings = ['Missing portfolioInput.amount.'];
    return {
      asOf: now.toISOString(),
      base,
      wallet: null,
      warnings,
      dataMethod: createWalletDataMethod({ base, coverageWeight: 0, warnings }),
    };
  }

  // 1) snapshot NOW per ogni holding
  const nowSnaps = await Promise.all(
    holdings.map(async (h) => {
      const symbol = h?.symbol ?? null;
      const snapNow = symbol ? await symbolToSnapshot(symbol) : null; // { px, ccy, ex } già normalizzati
      return { symbol, snapNow };
    })
  );

  // 2) FX rate per tutte le currency coinvolte (then + now)
  const ccySet = new Set();
  for (const h of holdings) {
    if (h?.m?.ccy) ccySet.add(String(h.m.ccy).trim().toUpperCase());
  }
  for (const x of nowSnaps) {
    if (x?.snapNow?.ccy) ccySet.add(String(x.snapNow.ccy).trim().toUpperCase());
  }

  const fxMap = {}; // { [ccy]: rateToBase }
  await Promise.all(
    [...ccySet].map(async (ccy) => {
      fxMap[ccy] = await fxRateToBaseFn(ccy, base); // number | null
    })
  );

  // 3) wallet using qty (+ cashLeftInstr)
  const items = [];
  let walletThenBase = 0;
  let walletNowBase = 0;
  let coverageWeight = 0;
  const normalizedWeights = normalizeWeightVector(
    holdings.map((holding) => holding?.weight ?? holding?.allocation ?? holding?.weightPct)
  );

  for (let i = 0; i < holdings.length; i++) {
    const h = holdings[i];
    const w = normalizedWeights?.[i] ?? null;

    const qty = typeof h?.qty === 'number' ? h.qty : null;
    const cashLeftInstr = typeof h?.calc?.cashLeftInstr === 'number' ? h.calc.cashLeftInstr : 0;

    const pxThen = typeof h?.m?.px === 'number' ? h.m.px : null;
    const ccyThen = h?.m?.ccy ? String(h.m.ccy).trim().toUpperCase() : null;

    const snapNow = nowSnaps[i]?.snapNow ?? null;
    const pxNow = typeof snapNow?.px === 'number' ? snapNow.px : null;
    const ccyNow = snapNow?.ccy ? String(snapNow.ccy).trim().toUpperCase() : null;

    if (
      w == null ||
      qty == null ||
      pxThen == null ||
      pxNow == null ||
      !ccyThen ||
      !ccyNow ||
      !hasReliablePerformanceBaseline(h)
    )
      continue;

    const fxThen = ccyThen === base ? 1 : fxMap[ccyThen];
    const fxNow = ccyNow === base ? 1 : fxMap[ccyNow];
    if (typeof fxThen !== 'number' || typeof fxNow !== 'number') continue;

    // valore in currency strumento
    const thenInstrValue = qty * pxThen + cashLeftInstr;
    const nowInstrValue = qty * pxNow + cashLeftInstr;

    const creationThenBase = resolveCreationThenBase({
      targetBase: h?.calc?.targetBase,
      fxRate: h?.calc?.fxRate,
      thenInstrValue,
      fxThen,
    });

    const currentBase = nowInstrValue * fxNow;
    items.push({
      isin: h?.isin ?? null,
      symbol: h?.symbol ?? null,
      thenBase: creationThenBase,
      nowBase: currentBase,
      retPctBase: creationThenBase > 0 ? (currentBase / creationThenBase - 1) * 100 : null,
    });
    walletThenBase += creationThenBase;
    walletNowBase += currentBase;
    coverageWeight += w * 100;
  }

  const retPctBase = walletThenBase > 0 ? (walletNowBase / walletThenBase - 1) * 100 : null;

  // cash “residuo arrotondamenti” = budget - then
  // (può essere leggermente negativo per rounding/FX, quindi lo lasciamo così e lo segnaliamo via warning se serve)
  const cashRoundingBase =
    typeof budgetBase === 'number' && Number.isFinite(walletThenBase) ? budgetBase - walletThenBase : null;

  const cashRoundingPct =
    typeof cashRoundingBase === 'number' && typeof budgetBase === 'number' && budgetBase !== 0
      ? (cashRoundingBase / budgetBase) * 100
      : null;

  const warnings = [];
  if (coverageWeight < 100) {
    warnings.push(`Computed on ${coverageWeight}% weight coverage (missing qty/snapshots/FX for the rest).`);
  }

  // opzionale: se il residuo è negativo “strano”, segnalo (senza bloccare)
  if (typeof cashRoundingBase === 'number' && cashRoundingBase < -0.01) {
    warnings.push(`Budget drift: thenBase exceeds budget by ${Math.abs(cashRoundingBase).toFixed(2)} ${base}.`);
  }

  return {
    asOf: now.toISOString(),
    base,
    items,
    wallet: {
      budgetBase, // input amount
      thenBase: walletThenBase,
      nowBase: walletNowBase,
      retPctBase,
      coverageWeight,
      createdAt: doc?.createdAt ?? null,
      // NEW: “cash” residuo dovuto ad arrotondamenti qty
      cashRoundingBase, // budgetBase - thenBase
      cashRoundingPct,
    },
    warnings,
    dataMethod: createWalletDataMethod({ base, coverageWeight, warnings }),
  };
}

async function getFxRate(fromCcy, toCcy, cache) {
  if (!fromCcy || !toCcy || fromCcy === toCcy) {
    return { pair: `${fromCcy}_${toCcy}`, rate: 1, asOf: null };
  }

  const key = `${fromCcy}_${toCcy}`;
  if (cache[key]) return cache[key];

  async function fetchPair(pair) {
    const eodhdPair = String(pair).replace('_', '');
    for (let attempt = 1; attempt <= FX_FETCH_ATTEMPTS; attempt += 1) {
      try {
        const quote = await eodhdGet(`/real-time/${encodeURIComponent(`${eodhdPair}.FOREX`)}`);
        const rate = Number(quote?.close);
        const timestamp = Number(quote?.timestamp);
        if (!Number.isFinite(rate) || rate <= 0) return null;
        return {
          rate,
          asOf:
            Number.isFinite(timestamp) && timestamp > 0
              ? new Date(timestamp * 1000).toISOString()
              : new Date().toISOString(),
        };
      } catch {
        if (attempt < FX_FETCH_ATTEMPTS) {
          await sleep(250 * attempt);
        }
      }
    }
    return null;
  }

  // prefer: from_to
  let out = await fetchPair(key);

  // fallback: invert if only reverse works
  if (!out) {
    const rev = `${toCcy}_${fromCcy}`;
    const revOut = await fetchPair(rev);
    if (!revOut) throw new Error(`FX not available for ${key} (nor ${rev})`);
    out = { rate: 1 / revOut.rate, asOf: revOut.asOf };
  }

  const cachedRate = { pair: key, rate: out.rate, asOf: out.asOf };
  Object.assign(cache, { [key]: cachedRate });
  return cachedRate;
}

async function quoteFx(pair) {
  try {
    const quote = await eodhdGet(`/real-time/${encodeURIComponent(`${pair}.FOREX`)}`);
    const close = Number(quote?.close);
    return Number.isFinite(close) && close > 0 ? close : null;
  } catch {
    return null;
  }
}

async function fxRateToBase(fromCcy, baseCcy) {
  const from = String(fromCcy).toUpperCase();
  const base = String(baseCcy).toUpperCase();
  if (from === base) return 1;

  // prova diretto: FROMBASE (es. USDCHF)
  let r = await quoteFx(`${from}${base}`);
  if (typeof r === 'number') return r;

  // prova inverso: BASEFROM (es. CHFUSD) e inverti
  r = await quoteFx(`${base}${from}`);
  if (typeof r === 'number' && r !== 0) return 1 / r;

  return null;
}

module.exports = {
  computeWalletSnapshot,
  fxRateToBase,
  getFxRate,
  hasReliablePerformanceBaseline,
  normalizeWeight,
  normalizeWeightVector,
};
