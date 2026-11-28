/* eslint-disable no-await-in-loop, no-continue, no-nested-ternary, no-restricted-syntax, security/detect-non-literal-regexp, security/detect-unsafe-regex */
const pdfParse = require('pdf-parse');
const { getFxRate } = require('../utils/walletPerformance');
const {
  hasValidPortfolioIsinCheckDigit: hasValidIsinCheckDigit,
  hasValidPortfolioIsinShape: hasValidIsinShape,
  normalizePortfolioIsin: normalizeImportedIsin,
} = require('../utils/portfolioIsin');
const { INVESTMENT_FACTOR_META, MACRO_EXPOSURE_META, parseFiniteNumber } = require('./portfolioAnalytics.service');
const {
  detectImportCurrency,
  extractBestAmountFromText,
  extractCornerTraderTaxValue,
  extractImportedHoldingsFromDelimitedText,
  importedDocumentSectionClassification,
  importedDocumentSectionSignal,
  importedHoldingDocumentClassification,
  normalizeImportedCurrency,
  normalizeImportedName,
  parseImportedAmountToken,
  validImportedIsinsInText,
} = require('./portfolioImportTextParsing.service');

const DEFAULT_GENERIC_WEAKNESS =
  'La struttura attuale è abbastanza lineare, ma può essere resa più robusta e meglio bilanciata.';

/**
 * Estrae testo da file CSV/TXT/PDF ricevuto dall'endpoint import.
 */
async function extractTextFromImportFile(file, options = {}) {
  const fileName = typeof file?.originalname === 'string' ? file.originalname.toLowerCase() : '';
  const mimeType = typeof file?.mimetype === 'string' ? file.mimetype.toLowerCase() : '';

  if (mimeType.includes('pdf') || fileName.endsWith('.pdf')) {
    // pdf.js expects Uint8Array slice semantics; Node Buffer can cause invalid xref reads.
    const parsed = await pdfParse(new Uint8Array(file.buffer));
    const deterministicText = parsed?.text || '';
    const hasUsefulPortfolioText = validImportedIsinsInText(deterministicText).length > 0;

    if (!hasUsefulPortfolioText && typeof options.extractScannedPdfText === 'function') {
      const scannedText = await options.extractScannedPdfText(file);
      return {
        text: typeof scannedText === 'string' ? scannedText : '',
        format: 'pdf_vision',
      };
    }
    return {
      text: deterministicText,
      format: 'pdf',
    };
  }

  if (
    mimeType.startsWith('text/') ||
    mimeType.includes('csv') ||
    fileName.endsWith('.csv') ||
    fileName.endsWith('.tsv') ||
    fileName.endsWith('.txt')
  ) {
    return {
      text: file.buffer.toString('utf8'),
      format: mimeType.includes('csv') || fileName.endsWith('.csv') ? 'csv' : fileName.endsWith('.tsv') ? 'tsv' : 'text',
    };
  }

  const error = new Error('Unsupported file type without AI fallback. Upload CSV, TXT or a searchable PDF.');
  error.statusCode = 415;
  throw error;
}

/**
 * Estrae holdings importate da testo libero o delimitato senza provider esterni.
 */
function extractImportedHoldingsFromText(text, fallbackCurrency) {
  const structured = extractImportedHoldingsFromDelimitedText(text, fallbackCurrency);
  if (structured) return structured;

  const lines = String(text || '')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const holdings = [];
  const seenLineKeys = new Set();
  let skippedZeroTaxRows = 0;

  let activeDocumentClassification = null;
  lines.forEach((line, index) => {
    const isins = validImportedIsinsInText(line);
    const sectionSignal = importedDocumentSectionSignal(line);
    if (!isins.length) {
      if (sectionSignal.isSection) activeDocumentClassification = sectionSignal.classification;
      return;
    }
    if (sectionSignal.isSection) activeDocumentClassification = sectionSignal.classification;
    const rowDocumentClassification = sectionSignal.classification || activeDocumentClassification;

    const blockLines = [line];
    for (let offset = 1; offset <= 10; offset += 1) {
      const nextLine = lines[index + offset];
      if (!nextLine) break;
      if (validImportedIsinsInText(nextLine).length) break;
      blockLines.push(nextLine);
      if (/saldo\s*\/\s*valore fiscale\s*\/\s*reddito lordo/i.test(nextLine)) break;
    }

    const context = blockLines.join(' ');
    const hasTaxSummary = /saldo\s*\/\s*valore fiscale\s*\/\s*reddito lordo/i.test(context);
    const taxValue = extractCornerTraderTaxValue(context);
    const amount = taxValue !== null ? taxValue : hasTaxSummary ? null : extractBestAmountFromText(context);
    const currency = detectImportCurrency(context, fallbackCurrency);

    if (hasTaxSummary && amount === 0) {
      skippedZeroTaxRows += isins.length;
      return;
    }

    isins.forEach((isin) => {
      const key = `${isin}:${line}`;
      if (seenLineKeys.has(key)) return;
      seenLineKeys.add(key);

      const validCheckDigit = hasValidIsinCheckDigit(isin);
      holdings.push({
        isin,
        amount,
        currency,
        name: null,
        ...(rowDocumentClassification
          ? {
              sourceProductType: rowDocumentClassification.productType,
              documentSection: rowDocumentClassification.documentSection,
            }
          : {}),
        confidence: amount && validCheckDigit ? 0.78 : validCheckDigit ? 0.58 : 0.35,
        notes: [
          !validCheckDigit ? 'ISIN da verificare.' : null,
          !amount ? 'Importo non trovato: completa la riga manualmente.' : null,
        ]
          .filter(Boolean)
          .join(' '),
      });
    });
  });

  const countsByIsin = holdings.reduce((acc, holding) => {
    acc[holding.isin] = (acc[holding.isin] || 0) + 1;
    return acc;
  }, {});
  const duplicateIsins = Object.entries(countsByIsin)
    .filter(([, count]) => count > 1)
    .map(([isin]) => isin);
  const warnings = [];

  if (duplicateIsins.length) {
    warnings.push(`ISIN duplicati da controllare: ${duplicateIsins.slice(0, 6).join(', ')}.`);
  }
  if (holdings.some((holding) => !holding.amount)) {
    warnings.push('Alcuni importi non sono stati riconosciuti automaticamente.');
  }
  if (skippedZeroTaxRows) {
    warnings.push(`Ho ignorato ${skippedZeroTaxRows} posizioni con valore fiscale zero.`);
  }

  return { holdings, warnings };
}

/**
 * Valida la valuta base richiesta dall'import senza costruire response HTTP.
 */
function getRequiredImportedBaseCurrency(payload) {
  const baseCurrency = typeof payload?.baseCurrency === 'string' ? payload.baseCurrency.trim().toUpperCase() : '';

  if (!/^[A-Z]{3}$/.test(baseCurrency)) {
    const error = new Error('A valid baseCurrency is required for imported portfolios.');
    error.code = 'IMPORT_BASE_CURRENCY_REQUIRED';
    throw error;
  }

  return baseCurrency;
}

/**
 * Somma gli importi estratti convertendoli nella valuta base scelta.
 * Le righe restano espresse nella valuta originale per la review manuale.
 */
async function calculateImportedTotalAmountInBase(holdings, baseCurrency, options = {}) {
  const normalizedBaseCurrency = getRequiredImportedBaseCurrency({ baseCurrency });
  const resolveFxRate = typeof options.getFxRate === 'function' ? options.getFxRate : getFxRate;
  const rows = Array.isArray(holdings) ? holdings : [];
  const fxCache = {};
  let totalAmountBase = 0;

  for (const row of rows) {
    const amount = parseFiniteNumber(row?.amount);
    if (!(typeof amount === 'number' && Number.isFinite(amount) && amount > 0)) continue;

    const currency = normalizeImportedCurrency(row?.currency) || normalizedBaseCurrency;
    let convertedAmount = amount;

    if (currency !== normalizedBaseCurrency) {
      const fx = await resolveFxRate(currency, normalizedBaseCurrency, fxCache);
      const rate = Number(fx?.rate);
      if (!(Number.isFinite(rate) && rate > 0)) {
        throw new Error(`FX not available for ${currency}_${normalizedBaseCurrency}`);
      }
      convertedAmount *= rate;
    }

    totalAmountBase += convertedAmount;
  }

  return Number(totalAmountBase.toFixed(2));
}

/**
 * Consolida esposizioni ripetute sullo stesso ISIN dopo la conversione in
 * valuta base. Il modello portfolio salva esposizioni, non singoli lotti.
 */
function consolidateImportedHoldingsByIsin(holdings, { baseCurrency = null } = {}) {
  const rows = Array.isArray(holdings) ? holdings : [];
  const groups = [];
  const groupByIsin = new Map();

  rows.forEach((holding) => {
    const isin = normalizeImportedIsin(holding?.isin);
    if (!isin) {
      groups.push([holding]);
      return;
    }

    const existing = groupByIsin.get(isin);
    if (existing) {
      existing.push(holding);
      return;
    }

    const group = [holding];
    groupByIsin.set(isin, group);
    groups.push(group);
  });

  if (!groups.some((group) => group.length > 1)) return rows;
  if (
    groups.some((group) =>
      group.some((holding) => typeof holding?.amount !== 'number' || !Number.isFinite(holding.amount) || holding.amount <= 0)
    )
  ) {
    return rows;
  }

  const normalizedBaseCurrency = normalizeImportedCurrency(baseCurrency);
  const consolidated = groups.map((group) => {
    const first = group[0];
    const isin = normalizeImportedIsin(first?.isin);
    if (group.length === 1) return { ...first, isin };

    const amount = Number(group.reduce((sum, holding) => sum + holding.amount, 0).toFixed(2));
    const currencies = [...new Set(group.map((holding) => normalizeImportedCurrency(holding?.currency)).filter(Boolean))];
    const sameSourceCurrency = currencies.length === 1;
    const originalAmounts = group.map((holding) => holding?.amountOriginal);
    const canSumOriginalAmounts =
      sameSourceCurrency &&
      originalAmounts.every((value) => typeof value === 'number' && Number.isFinite(value) && value >= 0);

    return {
      ...first,
      isin,
      amount,
      amountBase: amount,
      amountOriginal: canSumOriginalAmounts
        ? Number(originalAmounts.reduce((sum, value) => sum + value, 0).toFixed(2))
        : null,
      currency: sameSourceCurrency ? currencies[0] : normalizedBaseCurrency || currencies[0] || null,
      fx: sameSourceCurrency ? first?.fx || null : null,
    };
  });
  const totalAmount = consolidated.reduce((sum, holding) => sum + holding.amount, 0);

  return consolidated.map((holding) => ({
    ...holding,
    weight: holding.amount / totalAmount,
  }));
}

/**
 * Normalizza e valida le holdings importate da input manuale o file.
 * Usato da POST /api/v1/portfolio/import/analyze.
 * Non salva portfolio e non chiama AI.
 */
async function normalizeImportedAnalyzeRequest(body) {
  const rawBaseCurrency = typeof body?.baseCurrency === 'string' ? body.baseCurrency.trim().toUpperCase() : '';
  const baseCurrency = getRequiredImportedBaseCurrency({ baseCurrency: rawBaseCurrency });
  const rows = Array.isArray(body?.holdings) ? body.holdings : [];
  const valid = [];
  const invalid = [];
  const fxCache = {};

  rows.forEach((row, index) => {
    const isin = normalizeImportedIsin(row?.isin);
    const amount = parseFiniteNumber(row?.amount);
    const currency = normalizeImportedCurrency(row?.currency) || baseCurrency;
    const sourceName = normalizeImportedName(row?.name);
    const documentClassification = importedHoldingDocumentClassification(row);

    if (!isin) {
      invalid.push({ index, error: 'Missing ISIN.' });
      return;
    }

    if (!hasValidIsinShape(isin)) {
      invalid.push({ index, isin, error: 'Invalid ISIN format.' });
      return;
    }

    if (!hasValidIsinCheckDigit(isin)) {
      invalid.push({ index, isin, error: 'Invalid ISIN check digit.' });
      return;
    }

    if (!(typeof amount === 'number' && Number.isFinite(amount) && amount > 0)) {
      invalid.push({ index, isin, error: 'Missing or invalid amount.' });
      return;
    }

    valid.push({
      isin,
      amountOriginal: Number(amount.toFixed(2)),
      currency,
      sourceName,
      ...(documentClassification
        ? {
            sourceProductType: documentClassification.productType,
            productType: documentClassification.productType,
            securityType: documentClassification.securityType,
            documentSection: documentClassification.documentSection,
          }
        : {}),
    });
  });

  const converted = [];
  for (const row of valid) {
    let amountBase = row.amountOriginal;
    let fx = null;

    if (row.currency !== baseCurrency) {
      fx = await getFxRate(row.currency, baseCurrency, fxCache);
      amountBase = row.amountOriginal * fx.rate;
    }

    converted.push({
      ...row,
      amount: Number(amountBase.toFixed(2)),
      amountBase: Number(amountBase.toFixed(2)),
      fx: fx
        ? {
            from: row.currency,
            to: baseCurrency,
            pair: fx.pair,
            rate: fx.rate,
            asOf: fx.asOf,
          }
        : null,
    });
  }

  const totalAmount = converted.reduce((acc, row) => acc + row.amount, 0);

  const normalizedHoldings =
    totalAmount > 0
      ? converted.map((row) => ({
          ...row,
          weight: row.amount / totalAmount,
        }))
      : [];

  return {
    baseCurrency,
    totalAmount: Number(totalAmount.toFixed(2)),
    holdings: consolidateImportedHoldingsByIsin(normalizedHoldings, { baseCurrency }),
    invalid,
  };
}

function importedHoldingLabel(holding) {
  return (
    normalizeImportedName(holding?.name) ||
    normalizeImportedName(holding?.sourceName) ||
    normalizeImportedName(holding?.symbol) ||
    normalizeImportedIsin(holding?.isin) ||
    null
  );
}

/**
 * Esclude dall'import le posizioni che non possono essere salvate con dati di
 * mercato completi e ricalcola totale e pesi sulle sole posizioni utilizzabili.
 */
function partitionImportableHoldings(enrichedHoldings) {
  const importable = [];
  const excludedHoldings = [];

  (Array.isArray(enrichedHoldings) ? enrichedHoldings : []).forEach((holding) => {
    const symbol = typeof holding?.symbol === 'string' ? holding.symbol.trim() : '';
    const price = Number(holding?.price);
    const priceCcy = typeof holding?.priceCcy === 'string' ? holding.priceCcy.trim().toUpperCase() : '';
    const assetClass = typeof holding?.assetClass === 'string' ? holding.assetClass.trim() : '';
    const missing = [];

    if (!symbol) missing.push('symbol');
    if (!Number.isFinite(price) || price <= 0) missing.push('price');
    if (!priceCcy) missing.push('currency');
    if (!assetClass) missing.push('assetClass');
    if (holding?.verification?.fxResolved === false) missing.push('fx');
    if (holding?.marketData?.historicalAvailable === false || holding?.verification?.historicalAvailable === false) {
      missing.push('history');
    }

    if (!missing.length) {
      importable.push(holding);
      return;
    }

    excludedHoldings.push({
      isin: normalizeImportedIsin(holding?.isin) || null,
      name: importedHoldingLabel(holding),
      amount:
        typeof holding?.amount === 'number' && Number.isFinite(holding.amount) ? Number(holding.amount.toFixed(2)) : null,
      currency: normalizeImportedCurrency(holding?.currency),
      reason: 'MARKET_DATA_UNAVAILABLE',
      missing,
    });
  });

  const totalAmount = importable.reduce((sum, holding) => {
    const amount = Number(holding?.amount);
    return Number.isFinite(amount) && amount > 0 ? sum + amount : sum;
  }, 0);

  return {
    holdings:
      totalAmount > 0
        ? importable.map((holding) => ({
            ...holding,
            weight: Number(holding.amount) / totalAmount,
          }))
        : [],
    totalAmount: Number(totalAmount.toFixed(2)),
    excludedHoldings,
  };
}

/**
 * Classifica in fallback holdings importate quando manca la tassonomia.
 */
function inferImportedFallbackClassification({ symbol, profile, holdingName }) {
  const parts = [
    typeof holdingName === 'string' ? holdingName : '',
    typeof profile?.name === 'string' ? profile.name : '',
    typeof symbol === 'string' ? symbol : '',
    typeof profile?.sector === 'string' ? profile.sector : '',
  ];
  const text = parts.join(' ').trim().toLowerCase();

  if (!text) return null;

  if (/\bgold\b|\bsilver\b|\bplatinum\b|\bpalladium\b|\bcommodity\b|\bcommodities\b|\betc\b/.test(text)) {
    return {
      assetClass: 'commodities',
      categoryId: text.includes('gold') ? 'PROVIDER_FALLBACK_GOLD' : 'PROVIDER_FALLBACK_COMMODITIES',
      confidence: text.includes('gold') ? 'high' : 'medium',
    };
  }

  if (/\bovernight\b|\bmoney market\b|\bmonetary\b|\bcash\b|\bultra ?short\b/.test(text)) {
    return {
      assetClass: 'cash',
      categoryId: 'PROVIDER_FALLBACK_CASH',
      confidence: 'medium',
    };
  }

  if (
    /\bbond\b|\baggregate\b|\btreasury\b|\bgovernment\b|\bgov\b|\bcorporate\b|\bcredit\b|\bfixed income\b|\binflation-linked\b|\binflation linked\b/.test(
      text
    )
  ) {
    return {
      assetClass: 'bonds',
      categoryId: 'PROVIDER_FALLBACK_BONDS',
      confidence: 'medium',
    };
  }

  if (
    /\betf\b|\bucits\b|\bmsci\b|\bftse\b|\ball-world\b|\ball world\b|\bacwi\b|\bworld\b|\bemerging\b|\beurope\b|\bquality\b|\bminvol\b|\bprivate equity\b|\bluxury\b|\bequity\b|\bstock\b|\bdividend\b|\breit\b/.test(
      text
    )
  ) {
    return {
      assetClass: 'equity',
      categoryId: 'PROVIDER_FALLBACK_EQUITY',
      confidence: 'medium',
    };
  }

  return null;
}

function mapCategoryAssetClassToAllocationKey(assetClass, categoryId) {
  const category = typeof categoryId === 'string' ? categoryId.trim().toUpperCase() : '';
  if (category === 'DOCUMENT_STRUCTURED_CERTIFICATE') return 'structured_products';
  if (category === 'ALT_CRYPTO_ETP_SAT') return 'commodities';
  const x = typeof assetClass === 'string' ? assetClass.trim().toLowerCase() : '';
  if (x === 'structured_products' || x === 'structured products') return 'structured_products';
  if (x === 'equity') return 'equities';
  if (x === 'bonds' || x === 'bond') return 'bonds';
  if (x === 'commodities' || x === 'commodity') return 'commodities';
  if (x === 'cash') return 'cash';
  return null;
}

function roundWeightMapToPct(input) {
  return Object.entries(input)
    .map(([key, value]) => ({
      key,
      weight: Number(((Number(value) || 0) * 100).toFixed(2)),
    }))
    .filter((x) => x.weight > 0);
}

function importedDiagnosticText(contentLocale, messages) {
  const locale = contentLocale === 'en' ? 'en' : 'it';
  return messages[locale];
}

/**
 * Costruisce la diagnostica import usando holdings gia' arricchite.
 * Non salva portfolio, non chiama AI e non accede a Mongo.
 */
function buildImportedPortfolioDiagnostics({ baseCurrency, enrichedHoldings, invalidRows, contentLocale = 'it' }) {
  const text = (messages) => importedDiagnosticText(contentLocale, messages);
  const assetAllocation01 = { equities: 0, bonds: 0, commodities: 0, cash: 0, structured_products: 0, unknown: 0 };
  const currencyTotals = {};
  const factorTotals = {};
  const macroTotals = {};
  const weaknesses = [];
  const strengths = [];

  INVESTMENT_FACTOR_META.forEach((meta) => {
    factorTotals[meta.key] = 0;
  });
  MACRO_EXPOSURE_META.forEach((meta) => {
    macroTotals[meta.key] = 0;
  });

  enrichedHoldings.forEach((holding) => {
    const allocKey = mapCategoryAssetClassToAllocationKey(holding.assetClass, holding.categoryId);
    if (allocKey) assetAllocation01[allocKey] += holding.weight;
    else assetAllocation01.unknown += holding.weight;

    const ccy = holding.priceCcy || 'UNKNOWN';
    currencyTotals[ccy] = (currencyTotals[ccy] || 0) + holding.weight;

    const factors =
      holding.investmentFactors && typeof holding.investmentFactors === 'object' ? holding.investmentFactors : null;
    if (factors) {
      INVESTMENT_FACTOR_META.forEach((meta) => {
        const raw = Number(factors[meta.key]);
        if (Number.isFinite(raw) && raw > 0) factorTotals[meta.key] += holding.weight * raw;
      });
    }

    const exposures = holding.macroExposure && typeof holding.macroExposure === 'object' ? holding.macroExposure : null;
    if (exposures) {
      MACRO_EXPOSURE_META.forEach((meta) => {
        const raw = Number(exposures[meta.key]);
        if (Number.isFinite(raw) && raw > 0) macroTotals[meta.key] += holding.weight * raw;
      });
    }
  });

  const sortedHoldings = [...enrichedHoldings].sort((a, b) => b.weight - a.weight);
  const holdingsCount = sortedHoldings.length;
  const top1 = sortedHoldings[0]?.weight || 0;
  const top3 = sortedHoldings.slice(0, 3).reduce((acc, row) => acc + row.weight, 0);
  const topHoldingName = importedHoldingLabel(sortedHoldings[0]);
  const top1PctRounded = Math.round(top1 * 100);
  const top3PctRounded = Math.round(top3 * 100);
  const defensiveShare = assetAllocation01.bonds + assetAllocation01.cash;
  const baseShare = currencyTotals[baseCurrency] || 0;
  const dominantForeign = Object.entries(currencyTotals)
    .filter(([ccy]) => ccy !== baseCurrency && ccy !== 'UNKNOWN')
    .sort((a, b) => b[1] - a[1])[0];
  const missingCategoryCount = enrichedHoldings.filter((h) => !h.categoryId).length;
  const fallbackClassificationCount = enrichedHoldings.filter(
    (h) => h.classificationSource === 'provider_fallback' || h.classificationSource === 'file_fallback'
  ).length;
  const taxonomyMappedCount = enrichedHoldings.filter((h) => h.classificationSource === 'taxonomy').length;
  const bondsShare = assetAllocation01.bonds;
  const commoditiesShare = assetAllocation01.commodities;
  const cryptoShare = enrichedHoldings.reduce((acc, holding) => {
    const categoryId = typeof holding.categoryId === 'string' ? holding.categoryId.trim().toUpperCase() : '';
    return categoryId === 'ALT_CRYPTO_ETP_SAT' ? acc + holding.weight : acc;
  }, 0);
  const nonCryptoCommoditiesShare = Math.max(0, commoditiesShare - cryptoShare);
  const thematicShare = enrichedHoldings.reduce((acc, holding) => {
    const categoryId = typeof holding.categoryId === 'string' ? holding.categoryId.toUpperCase() : '';
    return categoryId.includes('THEME') ? acc + holding.weight : acc;
  }, 0);
  const allWorldCoreShare = enrichedHoldings.reduce((acc, holding) => {
    const categoryId = typeof holding.categoryId === 'string' ? holding.categoryId.toUpperCase() : '';
    return categoryId.includes('ALL_WORLD_CORE') || categoryId.includes('WORLD_CORE') ? acc + holding.weight : acc;
  }, 0);
  const privateMarketsShare = enrichedHoldings.reduce((acc, holding) => {
    const categoryId = typeof holding.categoryId === 'string' ? holding.categoryId.toUpperCase() : '';
    return categoryId.includes('PRIVATE') ? acc + holding.weight : acc;
  }, 0);

  if (holdingsCount === 1) {
    weaknesses.push(
      text({
        it: topHoldingName
          ? `Il portafoglio dipende quasi interamente da ${topHoldingName}.`
          : 'Il portafoglio dipende quasi interamente da una sola posizione.',
        en: topHoldingName
          ? `The portfolio depends almost entirely on ${topHoldingName}.`
          : 'The portfolio depends almost entirely on a single position.',
      })
    );
  } else if (top1 >= 0.35) {
    weaknesses.push(
      text({
        it: topHoldingName
          ? `${topHoldingName} pesa circa il ${top1PctRounded}% del portafoglio: una parte rilevante del risultato dipende da questa posizione.`
          : `La posizione principale pesa circa il ${top1PctRounded}% del portafoglio.`,
        en: topHoldingName
          ? `${topHoldingName} represents about ${top1PctRounded}% of the portfolio, so a meaningful part of the outcome depends on this position.`
          : `The largest position represents about ${top1PctRounded}% of the portfolio.`,
      })
    );
  }

  if (holdingsCount >= 4) {
    if (top3 >= 0.8) {
      weaknesses.push(
        text({
          it: `Le prime tre posizioni rappresentano circa il ${top3PctRounded}% del portafoglio.`,
          en: `The three largest positions represent about ${top3PctRounded}% of the portfolio.`,
        })
      );
    }
  } else if (holdingsCount >= 2 && top3 >= 0.8) {
    weaknesses.push(
      text({
        it: 'Il portafoglio contiene poche posizioni, quindi la diversificazione per numero di strumenti è limitata.',
        en: 'The portfolio contains only a few positions, so diversification by number of instruments is limited.',
      })
    );
  }

  if (assetAllocation01.equities >= 0.8 && defensiveShare <= 0.15) {
    weaknesses.push(
      text({
        it:
          holdingsCount === 1
            ? 'Non sono presenti obbligazioni o liquidità con una funzione diversa dalla posizione azionaria.'
            : 'Obbligazioni e liquidità hanno un peso ridotto rispetto alla componente azionaria.',
        en:
          holdingsCount === 1
            ? 'There are no bonds or cash with a role separate from the equity position.'
            : 'Bonds and cash have a limited weight compared with equities.',
      })
    );
  }

  if (thematicShare >= 0.05) {
    weaknesses.push(
      text({
        it: 'È presente una componente tematica, che può oscillare più di un investimento azionario globale ampio.',
        en: 'The portfolio includes a thematic allocation, which may fluctuate more than a broad global equity investment.',
      })
    );
  }

  if (privateMarketsShare >= 0.15) {
    weaknesses.push(
      text({
        it: 'La quota in private markets o private equity può essere più difficile da valutare e gestire durante le fasi di mercato negative.',
        en: 'The private-markets or private-equity allocation may be harder to value and manage during negative market periods.',
      })
    );
  }

  if (dominantForeign && dominantForeign[1] >= 0.4) {
    weaknesses.push(
      text({
        it: `Una parte rilevante degli strumenti è quotata in ${dominantForeign[0]}. La valuta di quotazione, da sola, non misura il rischio cambio effettivo.`,
        en: `A meaningful share of the instruments is quoted in ${dominantForeign[0]}. Quote currency alone does not measure actual currency risk.`,
      })
    );
  }

  if (invalidRows.length > 0) {
    weaknesses.push(
      text({
        it: 'Alcuni ISIN inviati non erano validi e non sono stati inclusi nella lettura.',
        en: 'Some submitted ISINs were invalid and were not included in the review.',
      })
    );
  }

  const usedAssetClasses = ['equities', 'bonds', 'commodities', 'cash'].filter((key) => assetAllocation01[key] > 0);
  if (usedAssetClasses.length >= 3) {
    strengths.push(
      text({
        it: 'Il portafoglio include già almeno tre categorie di investimento diverse.',
        en: 'The portfolio already includes at least three different investment categories.',
      })
    );
  }
  if (usedAssetClasses.length >= 2) {
    strengths.push(
      text({
        it: 'Il portafoglio non dipende da una sola categoria di investimento.',
        en: 'The portfolio does not depend on a single investment category.',
      })
    );
  }

  if (allWorldCoreShare >= 0.6) {
    strengths.push(
      text({
        it:
          holdingsCount === 1
            ? 'La posizione presente offre già un’esposizione azionaria globale ampia.'
            : 'Una parte importante del portafoglio è già investita in azioni globali ampiamente diversificate.',
        en:
          holdingsCount === 1
            ? 'The current position already provides broad global equity exposure.'
            : 'A meaningful part of the portfolio is already invested in broadly diversified global equities.',
      })
    );
  }

  if (bondsShare >= 0.2 && baseShare >= 0.25) {
    strengths.push(
      text({
        it: `Le obbligazioni sono già presenti e una parte degli strumenti è quotata nella valuta base ${baseCurrency}.`,
        en: `Bonds are already present, and some instruments are quoted in the ${baseCurrency} base currency.`,
      })
    );
  } else if (baseShare >= 0.25) {
    strengths.push(
      text({
        it: `Una parte rilevante degli strumenti è quotata nella valuta base ${baseCurrency}.`,
        en: `A meaningful share of the instruments is quoted in the ${baseCurrency} base currency.`,
      })
    );
  }

  if (nonCryptoCommoditiesShare > 0 && nonCryptoCommoditiesShare <= 0.15) {
    strengths.push(
      text({
        it: 'La quota in materie prime è contenuta e non domina il portafoglio.',
        en: 'The commodities allocation is limited and does not dominate the portfolio.',
      })
    );
  }

  if (cryptoShare > 0) {
    weaknesses.push(
      text({
        it: `La componente crypto pesa ${Math.round(
          cryptoShare * 100
        )}% e può avere oscillazioni elevate; non equivale a oro o protezione del capitale.`,
        en: `The crypto allocation represents ${Math.round(
          cryptoShare * 100
        )}% and may fluctuate significantly; it is not equivalent to gold or capital protection.`,
      })
    );
  }

  if (!strengths.length) {
    strengths.push(
      text({
        it: 'La struttura è semplice e permette di vedere con chiarezza come sono distribuiti i pesi.',
        en: 'The structure is simple, making it easy to see how the weights are distributed.',
      })
    );
  }

  if (!weaknesses.length) {
    weaknesses.push(
      text({
        it: DEFAULT_GENERIC_WEAKNESS,
        en: 'The current structure is straightforward, but its balance can still be reviewed.',
      })
    );
  }

  const factorSum = Object.values(factorTotals).reduce((acc, value) => acc + value, 0);
  const macroSum = Object.values(macroTotals).reduce((acc, value) => acc + value, 0);
  const equitiesPctRounded = Math.round(assetAllocation01.equities * 100);
  const bondsAndCashPctRounded = Math.round(defensiveShare * 100);

  const summary = [
    holdingsCount === 1
      ? text({
          it: 'Il portafoglio contiene una sola posizione.',
          en: 'The portfolio contains a single position.',
        })
      : top1 >= 0.35
      ? text({
          it: `La posizione maggiore pesa circa il ${top1PctRounded}% e le prime tre circa il ${top3PctRounded}%.`,
          en: `The largest position represents about ${top1PctRounded}%, and the three largest about ${top3PctRounded}%.`,
        })
      : text({
          it: 'I pesi delle posizioni sono distribuiti senza una singola posizione dominante.',
          en: 'Position weights are distributed without a single dominant holding.',
        }),
    assetAllocation01.equities >= 0.7
      ? text({
          it: `Le azioni rappresentano circa il ${equitiesPctRounded}%; obbligazioni e liquidità circa il ${bondsAndCashPctRounded}%.`,
          en: `Equities represent about ${equitiesPctRounded}%; bonds and cash about ${bondsAndCashPctRounded}%.`,
        })
      : text({
          it: `Obbligazioni e liquidità rappresentano circa il ${bondsAndCashPctRounded}% del portafoglio.`,
          en: `Bonds and cash represent about ${bondsAndCashPctRounded}% of the portfolio.`,
        }),
    dominantForeign && dominantForeign[1] >= 0.35
      ? text({
          it: `La principale valuta di quotazione diversa da ${baseCurrency} è ${dominantForeign[0]}; questo dato non coincide necessariamente con il rischio cambio effettivo.`,
          en: `The main quote currency other than ${baseCurrency} is ${dominantForeign[0]}; this does not necessarily equal the portfolio's actual currency risk.`,
        })
      : text({
          it: `La valuta base di riferimento è ${baseCurrency}.`,
          en: `The reference base currency is ${baseCurrency}.`,
        }),
  ]
    .filter(Boolean)
    .join(' ');

  const allocationLabels = {
    equities: { it: 'azioni', en: 'equities' },
    bonds: { it: 'obbligazioni', en: 'bonds' },
    commodities: { it: 'materie prime', en: 'commodities' },
    cash: { it: 'liquidità', en: 'cash' },
    structured_products: { it: 'prodotti strutturati', en: 'structured products' },
    unknown: { it: 'strumenti non classificati', en: 'unclassified instruments' },
  };
  const presentAllocationLabels = Object.keys(assetAllocation01)
    .filter((key) => assetAllocation01[key] > 0)
    .map((key) => text(allocationLabels[key]));
  const allocationList = new Intl.ListFormat(contentLocale === 'en' ? 'en' : 'it').format(presentAllocationLabels);

  const headline =
    holdingsCount === 1
      ? text({
          it: 'Portafoglio semplice: il risultato dipende da una sola posizione.',
          en: 'Simple portfolio: the outcome depends on a single position.',
        })
      : top1 >= 0.45
      ? defensiveShare >= 0.25
        ? text({
            it: 'Poche posizioni hanno un peso elevato nel portafoglio.',
            en: 'A few positions carry a high weight in the portfolio.',
          })
        : text({
            it: 'Poche posizioni determinano gran parte dell’andamento del portafoglio.',
            en: 'A small number of positions drive most of the portfolio outcome.',
          })
      : dominantForeign && dominantForeign[1] >= 0.4
      ? text({
          it: `Struttura leggibile, con una quota rilevante di strumenti quotati in ${dominantForeign[0]}.`,
          en: `The structure is clear, with a meaningful share of instruments quoted in ${dominantForeign[0]}.`,
        })
      : defensiveShare >= 0.3
      ? text({
          it: `Il capitale è investito in ${allocationList}.`,
          en: `The capital is invested in ${allocationList}.`,
        })
      : text({
          it: 'Struttura leggibile, con una prevalenza della componente azionaria.',
          en: 'The structure is clear, with equities carrying most of the weight.',
        });

  const whatToPreserve =
    allWorldCoreShare >= 0.6
      ? holdingsCount === 1
        ? text({
            it: topHoldingName
              ? `${topHoldingName} offre già un’esposizione azionaria globale ampia.`
              : 'La posizione presente offre già un’esposizione azionaria globale ampia.',
            en: topHoldingName
              ? `${topHoldingName} already provides broad global equity exposure.`
              : 'The current position already provides broad global equity exposure.',
          })
        : text({
            it: 'La componente azionaria globale è già ampia e può essere mantenuta come base del portafoglio.',
            en: 'The global equity allocation is already broad and can remain the portfolio base.',
          })
      : usedAssetClasses.length >= 2
      ? text({
          it: 'Sono già presenti più categorie di investimento: non è necessario ripartire da zero.',
          en: 'Several investment categories are already present, so there is no need to start again from zero.',
        })
      : baseShare >= 0.5
      ? text({
          it: `Una parte rilevante degli strumenti è già quotata nella valuta base ${baseCurrency}.`,
          en: `A meaningful share of the instruments is already quoted in the ${baseCurrency} base currency.`,
        })
      : text({
          it: 'La struttura semplice rende chiaro il peso di ogni posizione.',
          en: 'The simple structure makes the weight of each position clear.',
        });

  const whatIsMissing =
    holdingsCount === 1 && defensiveShare < 0.15
      ? text({
          it: 'Va verificato se la dipendenza da una sola posizione e l’assenza di obbligazioni e liquidità sono intenzionali.',
          en: 'Check whether relying on one position and holding no bonds or cash is intentional.',
        })
      : holdingsCount > 1 && top1 >= 0.35
      ? text({
          it: 'Va verificato se il peso elevato delle posizioni principali è intenzionale.',
          en: 'Check whether the high weight of the largest positions is intentional.',
        })
      : dominantForeign && dominantForeign[1] >= 0.4 && defensiveShare < 0.2
      ? text({
          it: `Va verificato se la bassa quota di obbligazioni e liquidità e la presenza di strumenti quotati fuori da ${baseCurrency} sono coerenti con le tue esigenze.`,
          en: `Check whether the low bond-and-cash allocation and instruments quoted outside ${baseCurrency} fit your needs.`,
        })
      : defensiveShare < 0.2
      ? text({
          it: 'Va verificato se la quota ridotta di obbligazioni e liquidità è una scelta intenzionale.',
          en: 'Check whether the limited bond-and-cash allocation is intentional.',
        })
      : dominantForeign && dominantForeign[1] >= 0.4
      ? text({
          it: `Va verificato il ruolo degli strumenti quotati fuori da ${baseCurrency}, senza confondere la valuta di quotazione con il rischio cambio effettivo.`,
          en: `Review the role of instruments quoted outside ${baseCurrency}, without treating quote currency as actual currency risk.`,
        })
      : text({
          it: 'Va verificato se la distribuzione tra le diverse categorie rispecchia il risultato desiderato.',
          en: 'Check whether the distribution across investment categories matches the intended outcome.',
        });

  const firstSuggestedMove =
    holdingsCount === 1 && allWorldCoreShare >= 0.6
      ? text({
          it: 'Valuta se mantenere la posizione globale e se affiancarle obbligazioni o liquidità in base alle tue esigenze.',
          en: 'Consider keeping the global position and whether to add bonds or cash based on your needs.',
        })
      : holdingsCount === 1
      ? text({
          it: 'Valuta se aggiungere una seconda posizione con una funzione diversa, invece di dipendere da un solo strumento.',
          en: 'Consider adding a second position with a different role instead of relying on one instrument.',
        })
      : top1 >= 0.35
      ? text({
          it: 'Controlla prima il peso delle posizioni principali e valuta se ridurlo.',
          en: 'Review the weight of the largest positions first and consider whether to reduce it.',
        })
      : dominantForeign && dominantForeign[1] >= 0.4
      ? text({
          it: `Verifica quali strumenti sono quotati in ${dominantForeign[0]} e se dispongono di una copertura valutaria esplicita.`,
          en: `Check which instruments are quoted in ${dominantForeign[0]} and whether they have explicit currency hedging.`,
        })
      : defensiveShare < 0.2
      ? text({
          it: 'Decidi se la quota attuale di obbligazioni e liquidità è adatta alle tue esigenze.',
          en: 'Decide whether the current bond-and-cash allocation suits your needs.',
        })
      : text({
          it: 'Rivedi i pesi delle categorie presenti e verifica che ciascuna abbia una funzione chiara.',
          en: 'Review the weights of the current categories and check that each has a clear role.',
        });

  const nextStepReason = [
    holdingsCount === 1 || top1 >= 0.35 || top3 >= 0.8
      ? text({
          it: 'distribuire meglio il peso delle posizioni principali',
          en: 'spread the weight of the largest positions more evenly',
        })
      : null,
    defensiveShare < 0.25
      ? holdingsCount === 1
        ? text({
            it: 'valutare il ruolo di obbligazioni e liquidità',
            en: 'assess the role of bonds and cash',
          })
        : text({
            it: 'verificare la quota di obbligazioni e liquidità',
            en: 'review the bond-and-cash allocation',
          })
      : bondsShare >= 0.25
      ? text({
          it: 'verificare la distribuzione della componente obbligazionaria',
          en: 'review the distribution of the bond allocation',
        })
      : null,
    dominantForeign && dominantForeign[1] >= 0.35
      ? text({
          it: `chiarire il ruolo degli strumenti quotati fuori da ${baseCurrency}`,
          en: `clarify the role of instruments quoted outside ${baseCurrency}`,
        })
      : null,
  ]
    .filter(Boolean)
    .slice(0, 2);

  return {
    headline,
    summary,
    strengths: strengths.slice(0, 4),
    weaknesses,
    whatToPreserve,
    whatIsMissing,
    firstSuggestedMove,
    nextStepReason: nextStepReason.length
      ? text({
          it: `Se prosegui, la nuova proposta cercherà soprattutto di ${nextStepReason.join(' e ')}.`,
          en: `If you continue, the new proposal will mainly aim to ${nextStepReason.join(' and ')}.`,
        })
      : text({
          it: 'Se prosegui, la nuova proposta rivedrà i pesi mantenendo una struttura semplice.',
          en: 'If you continue, the new proposal will review the weights while keeping the structure simple.',
        }),
    metrics: {
      concentration: {
        top1Pct: Number((top1 * 100).toFixed(2)),
        top3Pct: Number((top3 * 100).toFixed(2)),
      },
      assetAllocation: {
        equities: Number((assetAllocation01.equities * 100).toFixed(2)),
        bonds: Number((assetAllocation01.bonds * 100).toFixed(2)),
        commodities: Number((assetAllocation01.commodities * 100).toFixed(2)),
        cash: Number((assetAllocation01.cash * 100).toFixed(2)),
        structured_products: Number((assetAllocation01.structured_products * 100).toFixed(2)),
        unknown: Number((assetAllocation01.unknown * 100).toFixed(2)),
      },
      currencyExposure: roundWeightMapToPct(currencyTotals),
      investmentFactors:
        factorSum > 0
          ? INVESTMENT_FACTOR_META.map((meta) => ({
              key: meta.key,
              label: meta.label,
              weight: Number(((factorTotals[meta.key] / factorSum) * 100).toFixed(2)),
            }))
          : [],
      macroExposure:
        macroSum > 0
          ? MACRO_EXPOSURE_META.map((meta) => ({
              key: meta.key,
              label: meta.label,
              weight: Number(((macroTotals[meta.key] / macroSum) * 100).toFixed(2)),
            }))
          : [],
      invalidRows,
      mappedHoldings: enrichedHoldings.length - missingCategoryCount,
      unmappedHoldings: missingCategoryCount,
      taxonomyMappedHoldings: taxonomyMappedCount,
      fallbackClassifiedHoldings: fallbackClassificationCount,
    },
  };
}

module.exports = {
  DEFAULT_GENERIC_WEAKNESS,
  buildImportedPortfolioDiagnostics,
  calculateImportedTotalAmountInBase,
  consolidateImportedHoldingsByIsin,
  extractImportedHoldingsFromDelimitedText,
  extractImportedHoldingsFromText,
  extractTextFromImportFile,
  getRequiredImportedBaseCurrency,
  hasValidIsinCheckDigit,
  hasValidIsinShape,
  inferImportedFallbackClassification,
  importedDocumentSectionClassification,
  importedHoldingDocumentClassification,
  mapCategoryAssetClassToAllocationKey,
  normalizeImportedAnalyzeRequest,
  normalizeImportedCurrency,
  normalizeImportedIsin,
  normalizeImportedName,
  partitionImportableHoldings,
  parseImportedAmountToken,
};
