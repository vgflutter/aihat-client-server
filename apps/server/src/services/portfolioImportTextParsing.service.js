/* eslint-disable no-continue, no-nested-ternary, no-restricted-syntax, security/detect-non-literal-regexp, security/detect-unsafe-regex */
const {
  hasValidPortfolioIsinCheckDigit: hasValidIsinCheckDigit,
  normalizePortfolioIsin: normalizeImportedIsin,
} = require('../utils/portfolioIsin');

/**
 * Normalizza valuta importata in formato ISO-like a 3 lettere.
 */
function normalizeImportedCurrency(raw) {
  const currency = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  return /^[A-Z]{3}$/.test(currency) ? currency : null;
}

/**
 * Normalizza nome strumento importato preservando la shape usata dalla route.
 */
function normalizeImportedName(raw) {
  if (typeof raw !== 'string') return null;
  const name = raw.trim().replace(/\s+/g, ' ');
  return name ? name.slice(0, 160) : null;
}

const IMPORTED_DOCUMENT_PRODUCT_TYPES = {
  certificate: {
    productType: 'certificate',
    securityType: 'certificate',
    assetClass: 'structured_products',
    categoryId: 'DOCUMENT_STRUCTURED_CERTIFICATE',
  },
};

function normalizeImportedSourceProductType(raw) {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase().replace(/[_-]+/g, ' ') : '';
  if (/\bcertificat(?:e|es|i|o)?\b|\bstructured (?:note|product|security)\b/.test(value)) return 'certificate';
  return null;
}

function importedDocumentSectionClassification(raw) {
  const section = normalizeImportedName(raw);
  const productType = normalizeImportedSourceProductType(section);
  if (!productType) return null;
  return {
    ...IMPORTED_DOCUMENT_PRODUCT_TYPES[productType],
    documentSection: section,
    classificationSource: 'document_section',
    classificationConfidence: 'high',
  };
}

function importedHoldingDocumentClassification(holding) {
  const productType = normalizeImportedSourceProductType(
    holding?.sourceProductType || holding?.productType || holding?.securityType || holding?.documentSection
  );
  if (!productType) return null;
  return {
    ...IMPORTED_DOCUMENT_PRODUCT_TYPES[productType],
    documentSection: normalizeImportedName(holding?.documentSection) || null,
    classificationSource: 'document_section',
    classificationConfidence: 'high',
  };
}

function importedDocumentSectionSignal(line) {
  const value = normalizeImportedName(line);
  if (!value) return { isSection: false, classification: null };
  const normalized = value.toLowerCase();
  if (/\bcertificat(?:e|es|i|o)?\b|\bstructured (?:notes?|products?|securities)\b/.test(normalized)) {
    return { isSection: true, classification: importedDocumentSectionClassification(value) };
  }
  if (
    /^[#*>\s-]*(?:azioni|equities|stocks?|obbligazioni|bonds?|fondi|funds?|etf|liquidit[aà]|cash|polizze|insurance|altro|other)(?:\b|\s*[:-])/i.test(
      value
    )
  ) {
    return { isSection: true, classification: null };
  }
  return { isSection: false, classification: null };
}

function detectImportCurrency(text, fallbackCurrency) {
  const source = String(text || '').toUpperCase();
  const explicit = source.match(/\b(EUR|USD|CHF|GBP)\b/);
  if (explicit) return explicit[1];
  if (source.includes('€')) return 'EUR';
  if (source.includes('$')) return 'USD';
  if (source.includes('£')) return 'GBP';
  return fallbackCurrency;
}

function validImportedIsinsInText(text) {
  const matches = String(text || '').match(/[A-Z]{2}[A-Z0-9]{9}\d/g) || [];
  return [...new Set(matches.map(normalizeImportedIsin).filter(hasValidIsinCheckDigit))];
}

function parseImportedAmountToken(raw, options = {}) {
  if (typeof raw !== 'string') return null;
  const allowZero = options?.allowZero === true;
  let normalized = raw
    .replace(/\b(EUR|USD|CHF|GBP)\b/gi, '')
    .replace(/[€$£]/g, '')
    .replace(/[^\d.,'’\s-]/g, '')
    .replace(/['’\s]/g, '')
    .trim();

  if (!normalized || normalized === '-' || normalized === ',') return null;

  const lastComma = normalized.lastIndexOf(',');
  const lastDot = normalized.lastIndexOf('.');
  const decimalSeparator =
    lastComma >= 0 && lastDot >= 0 ? (lastComma > lastDot ? ',' : '.') : lastComma >= 0 ? ',' : lastDot >= 0 ? '.' : null;

  if (decimalSeparator) {
    const separatorCount = (normalized.match(new RegExp(`\\${decimalSeparator}`, 'g')) || []).length;
    const decimals = normalized.length - normalized.lastIndexOf(decimalSeparator) - 1;
    const useAsDecimal = separatorCount === 1 && decimals > 0 && decimals <= 2;

    normalized = normalized
      .split('')
      .filter((ch, index) => {
        if (ch !== ',' && ch !== '.') return true;
        return useAsDecimal && ch === decimalSeparator && index === normalized.lastIndexOf(decimalSeparator);
      })
      .join('');

    if (useAsDecimal) {
      normalized = normalized.replace(decimalSeparator, '.');
    }
  }

  const amount = Number(normalized);
  if (!Number.isFinite(amount) || amount < 0 || (!allowZero && amount <= 0) || amount > 1_000_000_000) return null;
  return Number(amount.toFixed(2));
}

function normalizeDelimitedHeader(raw) {
  return String(raw || '')
    .replace(/^\uFEFF/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function detectDelimitedSeparator(line) {
  const source = String(line || '');
  const candidates = [';', '\t', ','];
  const counts = candidates.map((separator) => ({
    separator,
    count: (source.match(new RegExp(separator === '\t' ? '\\t' : `\\${separator}`, 'g')) || []).length,
  }));
  counts.sort((a, b) => b.count - a.count);
  return counts[0]?.count > 0 ? counts[0].separator : null;
}

function splitDelimitedLine(line, separator) {
  const cells = [];
  let current = '';
  let inQuotes = false;
  const source = String(line || '').replace(/^\uFEFF/, '');

  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];

    if (ch === '"') {
      if (inQuotes && next === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (ch === separator && !inQuotes) {
      cells.push(current.trim());
      current = '';
      continue;
    }

    current += ch;
  }

  cells.push(current.trim());
  return cells;
}

function scoreImportedAmountHeader(header) {
  const h = normalizeDelimitedHeader(header);
  if (!h) return -1;
  if (
    /gain|loss|trend|intraday|prezzo|price|quantita|quantity|qty|bid|ask|ticker|isin|strumento|divisa|valuta|currency/.test(
      h
    )
  ) {
    return -1;
  }
  if (/valore attuale|valore corrente|valore di mercato|market value|current value|controvalore|saldo/.test(h)) {
    return 100;
  }
  if (/valore fiscale|fiscal value/.test(h)) return 90;
  if (/importo|amount/.test(h)) return 80;
  if (/^valore$|\bvalue\b/.test(h)) return 70;
  if (/valore di carico|book value|cost value/.test(h)) return 30;
  return -1;
}

function findBestImportedAmountColumn(headers) {
  return headers.reduce(
    (best, header, index) => {
      const score = scoreImportedAmountHeader(header);
      return score > best.score ? { index, score } : best;
    },
    { index: -1, score: -1 }
  ).index;
}

function findImportedCurrencyColumn(headers) {
  return headers.findIndex((header) => {
    const h = normalizeDelimitedHeader(header);
    return /^(divisa|valuta|currency|ccy|div)$/.test(h);
  });
}

function findImportedNameColumn(headers) {
  return headers.findIndex((header) => {
    const h = normalizeDelimitedHeader(header);
    return /^(strumento|nome|name|description|instrument)$/.test(h);
  });
}

function findImportedProductTypeColumn(headers) {
  return headers.findIndex((header) => {
    const h = normalizeDelimitedHeader(header);
    return /^(tipo prodotto|tipologia|categoria|product type|security type)$/.test(h);
  });
}

/**
 * Estrae holdings importate da testo delimitato CSV/TSV senza chiamate esterne.
 */
function extractImportedHoldingsFromDelimitedText(text, fallbackCurrency) {
  const rawLines = String(text || '')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  for (let headerIndex = 0; headerIndex < Math.min(rawLines.length, 20); headerIndex += 1) {
    const separator = detectDelimitedSeparator(rawLines[headerIndex]);
    if (!separator) continue;

    const headers = splitDelimitedLine(rawLines[headerIndex], separator);
    const normalizedHeaders = headers.map(normalizeDelimitedHeader);
    const isinIndex = normalizedHeaders.findIndex((header) => /\bisin\b/.test(header));
    const amountIndex = findBestImportedAmountColumn(headers);
    if (isinIndex < 0 || amountIndex < 0) continue;

    const currencyIndex = findImportedCurrencyColumn(headers);
    const nameIndex = findImportedNameColumn(headers);
    const productTypeIndex = findImportedProductTypeColumn(headers);
    const holdings = [];
    let invalidIsins = 0;

    for (let rowIndex = headerIndex + 1; rowIndex < rawLines.length; rowIndex += 1) {
      const row = splitDelimitedLine(rawLines[rowIndex], separator);
      const isin = normalizeImportedIsin(row[isinIndex]);
      if (!isin) continue;

      const amount = parseImportedAmountToken(row[amountIndex]);
      const currency = normalizeImportedCurrency(row[currencyIndex]) || fallbackCurrency;
      const validCheckDigit = hasValidIsinCheckDigit(isin);
      const documentClassification = importedDocumentSectionClassification(row[productTypeIndex]);
      if (!validCheckDigit) invalidIsins += 1;

      holdings.push({
        isin,
        amount,
        currency,
        name: nameIndex >= 0 && row[nameIndex] ? row[nameIndex].trim() : null,
        ...(documentClassification
          ? {
              sourceProductType: documentClassification.productType,
              documentSection: documentClassification.documentSection,
            }
          : {}),
        confidence: amount && validCheckDigit ? 0.95 : validCheckDigit ? 0.7 : 0.35,
        notes: [
          !validCheckDigit ? 'ISIN da verificare.' : null,
          !amount ? 'Importo non trovato: completa la riga manualmente.' : null,
        ]
          .filter(Boolean)
          .join(' '),
      });
    }

    if (!holdings.length) continue;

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
    if (invalidIsins) {
      warnings.push(`Ho trovato ${invalidIsins} ISIN da verificare.`);
    }

    return { holdings, warnings };
  }

  return null;
}

function extractCornerTraderTaxValue(text) {
  const compact = String(text || '').replace(/\s+/g, '');
  const summaryIndex = compact.toLowerCase().indexOf('saldo/valorefiscale/redditolordo');
  if (summaryIndex < 0) return null;

  const summary = compact.slice(summaryIndex);
  if (/^Saldo\/valorefiscale\/Redditolordo0[.,]000[.,]00/i.test(summary)) return 0;

  const match = summary.match(
    /Saldo\/valorefiscale\/Redditolordo-?\d+(?:[.,]\d+)?([A-Z]{3})(\d+[.,]\d{6})(\d[\d'’]*[.,]\d{2})(\d[\d'’]*[.,]\d{2})/i
  );
  if (!match) return null;

  return parseImportedAmountToken(match[3], { allowZero: true });
}

function extractBestAmountFromText(text) {
  const source = String(text || '').replace(/[A-Z]{2}[A-Z0-9]{9}\d/gi, ' ');
  const numberMatches = [...source.matchAll(/(?:[€$£]\s*)?-?\d[\d\s.,'’]*(?:\d)?(?:\s*(?:EUR|USD|CHF|GBP))?/gi)];
  const candidates = numberMatches
    .map((match) => {
      const amount = parseImportedAmountToken(match[0]);
      if (!amount) return null;

      const before = source.slice(Math.max(0, match.index - 32), match.index).toLowerCase();
      const after = source.slice(match.index, match.index + 32).toLowerCase();
      const labeled = /importo|controvalore|valore|market value|amount|value|saldo/.test(`${before} ${after}`);
      const hasCurrency = /[€$£]|\b(EUR|USD|CHF|GBP)\b/i.test(match[0]);
      const score = (labeled ? 40 : 0) + (hasCurrency ? 30 : 0) + (amount >= 100 ? 10 : 0);

      return { amount, score };
    })
    .filter(Boolean);

  if (!candidates.length) return null;

  candidates.sort((a, b) => b.score - a.score || b.amount - a.amount);
  return candidates[0].amount;
}

module.exports = {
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
};
