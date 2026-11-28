jest.mock('pdf-parse', () => jest.fn());

const pdfParse = require('pdf-parse');
const portfolioImportService = require('./portfolioImport.service');
const portfolioImportTextParsing = require('./portfolioImportTextParsing.service');
const {
  hasValidPortfolioIsinCheckDigit,
  hasValidPortfolioIsinShape,
  normalizePortfolioIsin,
} = require('../utils/portfolioIsin');

const {
  buildImportedPortfolioDiagnostics,
  calculateImportedTotalAmountInBase,
  consolidateImportedHoldingsByIsin,
  extractImportedHoldingsFromText,
  extractTextFromImportFile,
  hasValidIsinCheckDigit,
  hasValidIsinShape,
  normalizeImportedAnalyzeRequest,
  normalizeImportedIsin,
  partitionImportableHoldings,
} = portfolioImportService;

describe('portfolio import extracted total', () => {
  test('returns one total converted into the selected base currency', async () => {
    const getFxRate = jest.fn(async (from, to) => ({ pair: `${from}_${to}`, rate: 0.9, asOf: '2026-08-30' }));

    const total = await calculateImportedTotalAmountInBase(
      [
        { amount: 1000, currency: 'EUR' },
        { amount: 500, currency: 'USD' },
      ],
      'EUR',
      { getFxRate }
    );

    expect(total).toBe(1450);
    expect(getFxRate).toHaveBeenCalledTimes(1);
    expect(getFxRate).toHaveBeenCalledWith('USD', 'EUR', expect.any(Object));
  });

  test('does not expose a partial total when an FX conversion is unavailable', async () => {
    await expect(
      calculateImportedTotalAmountInBase(
        [
          { amount: 1000, currency: 'EUR' },
          { amount: 500, currency: 'USD' },
        ],
        'EUR',
        { getFxRate: jest.fn(async () => null) }
      )
    ).rejects.toThrow('FX not available for USD_EUR');
  });
});

describe('portfolio import ISIN compatibility exports', () => {
  test('keeps the historical import-service API backed by the shared utility', () => {
    expect(normalizeImportedIsin).toBe(normalizePortfolioIsin);
    expect(hasValidIsinShape).toBe(hasValidPortfolioIsinShape);
    expect(hasValidIsinCheckDigit).toBe(hasValidPortfolioIsinCheckDigit);
  });
});

describe('import diagnostics reflect the actual asset classes', () => {
  test.each(['it', 'en'])('does not invent cash in a bond-only import (%s)', (contentLocale) => {
    const diagnostics = buildImportedPortfolioDiagnostics({
      baseCurrency: 'EUR',
      contentLocale,
      invalidRows: [],
      enrichedHoldings: [0.4, 0.3, 0.3].map((weight, index) => ({
        isin: `BOND_${index}`,
        weight,
        priceCcy: 'EUR',
        assetClass: 'bonds',
        categoryId: index === 0 ? 'CASH_ULTRASHORT_OPT' : 'BD_GLOBAL_AGG_CORE',
      })),
    });

    expect(diagnostics.metrics.assetAllocation).toMatchObject({ bonds: 100, equities: 0, cash: 0 });
    expect(diagnostics.headline).toMatch(/obbligazioni|bonds/i);
    expect([diagnostics.headline, ...diagnostics.strengths].join(' ')).not.toMatch(/liquidità|cash|\bazioni\b|equities/i);
  });

  test.each(['it', 'en'])('names equities and bonds without inventing a third asset class (%s)', (contentLocale) => {
    const diagnostics = buildImportedPortfolioDiagnostics({
      baseCurrency: 'EUR',
      contentLocale,
      invalidRows: [],
      enrichedHoldings: [
        { isin: 'WORLD', weight: 0.2, priceCcy: 'EUR', assetClass: 'equity', categoryId: 'EQ_ALL_WORLD_CORE' },
        { isin: 'GOVERNMENT', weight: 0.4, priceCcy: 'EUR', assetClass: 'bonds', categoryId: 'BD_GOV_SHORT_CORE' },
        { isin: 'AGGREGATE', weight: 0.4, priceCcy: 'EUR', assetClass: 'bonds', categoryId: 'BD_GLOBAL_AGG_CORE' },
      ],
    });

    expect(diagnostics.metrics.assetAllocation).toMatchObject({ bonds: 80, equities: 20, cash: 0 });
    expect(diagnostics.headline).toMatch(/\bazioni\b|equities/i);
    expect(diagnostics.headline).toMatch(/obbligazioni|bonds/i);
    expect([diagnostics.headline, ...diagnostics.strengths].join(' ')).not.toMatch(/liquidità|cash/i);
  });
});

describe('portfolio import text parsing compatibility exports', () => {
  test.each([
    'extractImportedHoldingsFromDelimitedText',
    'importedDocumentSectionClassification',
    'importedHoldingDocumentClassification',
    'normalizeImportedCurrency',
    'normalizeImportedName',
    'parseImportedAmountToken',
  ])('keeps %s on the historical portfolio import facade', (exportName) => {
    expect(portfolioImportService[exportName]).toBe(portfolioImportTextParsing[exportName]);
  });

  test.each([
    ['1.234,56 EUR', 1234.56],
    ['CHF 1’234.50', 1234.5],
    ['1,234.56', 1234.56],
    ['0', null],
  ])('preserves locale-aware amount parsing for %s', (raw, expected) => {
    expect(portfolioImportTextParsing.parseImportedAmountToken(raw)).toBe(expected);
  });

  test('preserves CSV column priority, quoted names and document classification', () => {
    const parsed = portfolioImportTextParsing.extractImportedHoldingsFromDelimitedText(
      [
        'Strumento;ISIN;Divisa;Prezzo;Valore attuale;Tipo prodotto',
        '"LQEXP ""Amazon""";IE00B5ZW6Z28;EUR;101,25;13.800,00;Certificati',
      ].join('\n'),
      'CHF'
    );

    expect(parsed).toEqual({
      holdings: [
        expect.objectContaining({
          isin: 'IE00B5ZW6Z28',
          name: 'LQEXP "Amazon"',
          amount: 13800,
          currency: 'EUR',
          sourceProductType: 'certificate',
          documentSection: 'Certificati',
          confidence: 0.95,
        }),
      ],
      warnings: [],
    });
  });
});

describe('portfolio import duplicate consolidation', () => {
  test('consolidates exact ISIN duplicates and recalculates economic weights', () => {
    const result = consolidateImportedHoldingsByIsin(
      [
        {
          isin: 'IE00B3WJKG14',
          amount: 22632.5,
          amountOriginal: 22632.5,
          currency: 'EUR',
          weight: 0.1594,
        },
        {
          isin: 'US67066G1040',
          amount: 3904,
          amountOriginal: 3904,
          currency: 'EUR',
          weight: 0.0275,
        },
        {
          isin: 'IE00B3WJKG14',
          amount: 15842.75,
          amountOriginal: 15842.75,
          currency: 'EUR',
          weight: 0.1116,
        },
        {
          isin: 'US67066G1040',
          amount: 11319.17,
          amountOriginal: 13110,
          currency: 'USD',
          weight: 0.0797,
        },
      ],
      { baseCurrency: 'EUR' }
    );

    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      isin: 'IE00B3WJKG14',
      amount: 38475.25,
      amountOriginal: 38475.25,
      currency: 'EUR',
    });
    expect(result[1]).toMatchObject({
      isin: 'US67066G1040',
      amount: 15223.17,
      amountOriginal: null,
      currency: 'EUR',
      fx: null,
    });
    expect(result.reduce((sum, holding) => sum + holding.weight, 0)).toBeCloseTo(1, 12);
  });

  test('normalizes duplicate rows before returning the analyze result', async () => {
    const result = await normalizeImportedAnalyzeRequest({
      baseCurrency: 'EUR',
      holdings: [
        { isin: 'IE00B3WJKG14', amount: 22632.5, currency: 'EUR' },
        { isin: 'IE00B3WJKG14', amount: 15842.75, currency: 'EUR' },
        { isin: 'US67066G1040', amount: 15223.17, currency: 'EUR' },
      ],
    });

    expect(result.holdings).toHaveLength(2);
    expect(result.holdings[0]).toMatchObject({ isin: 'IE00B3WJKG14', amount: 38475.25 });
    expect(result.holdings.reduce((sum, holding) => sum + holding.weight, 0)).toBeCloseTo(1, 12);
  });
});

describe('portfolio import market-data exclusions', () => {
  test('ignores unpriceable holdings and recalculates total and weights', () => {
    const result = partitionImportableHoldings([
      {
        isin: 'IE00B5BMR087',
        name: 'Importable ETF',
        amount: 3000,
        currency: 'EUR',
        weight: 0.75,
        symbol: 'SXR8.XETRA',
        price: 600,
        priceCcy: 'EUR',
        assetClass: 'equity',
        marketData: { historicalAvailable: true },
        verification: { fxResolved: true, historicalAvailable: true },
      },
      {
        isin: 'IE00BFWVDX39',
        name: 'Unresolved ETF',
        amount: 1000,
        currency: 'EUR',
        weight: 0.25,
        symbol: null,
        price: null,
        priceCcy: 'EUR',
        assetClass: 'equity',
        marketData: { historicalAvailable: false },
        verification: { fxResolved: true, historicalAvailable: false },
      },
    ]);

    expect(result.totalAmount).toBe(3000);
    expect(result.holdings).toEqual([expect.objectContaining({ isin: 'IE00B5BMR087', amount: 3000, weight: 1 })]);
    expect(result.excludedHoldings).toEqual([
      expect.objectContaining({
        isin: 'IE00BFWVDX39',
        amount: 1000,
        reason: 'MARKET_DATA_UNAVAILABLE',
        missing: expect.arrayContaining(['symbol', 'price', 'history']),
      }),
    ]);
  });
});

describe('portfolio import document classifications', () => {
  beforeEach(() => {
    pdfParse.mockReset();
  });

  test('uses vision fallback when a scanned PDF contains no extractable ISIN', async () => {
    pdfParse.mockResolvedValue({ text: '\n\f', numpages: 10 });
    const extractScannedPdfText = jest.fn().mockResolvedValue('Certificati\nLQEXP AMAZON IE00B5ZW6Z28 EUR 13.800,00');

    const extracted = await extractTextFromImportFile(
      {
        originalname: 'bank-report.pdf',
        mimetype: 'application/pdf',
        buffer: Buffer.from('scanned-pdf'),
      },
      { extractScannedPdfText }
    );

    expect(extractScannedPdfText).toHaveBeenCalledTimes(1);
    expect(extracted).toEqual({
      text: 'Certificati\nLQEXP AMAZON IE00B5ZW6Z28 EUR 13.800,00',
      format: 'pdf_vision',
    });
  });

  test('keeps searchable PDFs on the deterministic parser without an AI call', async () => {
    pdfParse.mockResolvedValue({ text: 'Obbligazioni\nBond IE00BCRY6557 EUR 10.000,00' });
    const extractScannedPdfText = jest.fn();
    const originalBuffer = Buffer.from('searchable-pdf');

    const extracted = await extractTextFromImportFile(
      {
        originalname: 'searchable.pdf',
        mimetype: 'application/pdf',
        buffer: originalBuffer,
      },
      { extractScannedPdfText }
    );

    const parserBytes = pdfParse.mock.calls[pdfParse.mock.calls.length - 1][0];
    expect(parserBytes).toBeInstanceOf(Uint8Array);
    expect(Buffer.isBuffer(parserBytes)).toBe(false);
    expect(Buffer.from(parserBytes)).toEqual(originalBuffer);
    expect(originalBuffer.toString()).toBe('searchable-pdf');
    expect(extractScannedPdfText).not.toHaveBeenCalled();
    expect(extracted.format).toBe('pdf');
  });

  test('preserves PDF parser failures without invoking OCR or changing uploaded bytes', async () => {
    const parserError = new Error('Invalid PDF structure');
    pdfParse.mockRejectedValueOnce(parserError);
    const originalBuffer = Buffer.from('invalid-pdf');
    const extractScannedPdfText = jest.fn();

    await expect(
      extractTextFromImportFile(
        { originalname: 'broken.pdf', mimetype: 'application/pdf', buffer: originalBuffer },
        { extractScannedPdfText }
      )
    ).rejects.toBe(parserError);

    expect(originalBuffer.toString()).toBe('invalid-pdf');
    expect(extractScannedPdfText).not.toHaveBeenCalled();
  });

  test('uses the bank document section to classify certificate rows', () => {
    const extracted = extractImportedHoldingsFromText(
      [
        'Certificati',
        'LQEXP AMAZON IE00B5ZW6Z28 EUR 6.900,00',
        'LQEXP NVIDIA IE00BFRSV973 EUR 6.900,00',
        'Obbligazioni',
        'iShares Bond IE00BCRY6557 EUR 86.200,00',
      ].join('\n'),
      'EUR'
    );

    expect(extracted.holdings).toHaveLength(3);
    expect(extracted.holdings.slice(0, 2)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sourceProductType: 'certificate', documentSection: 'Certificati' }),
        expect.objectContaining({ sourceProductType: 'certificate', documentSection: 'Certificati' }),
      ])
    );
    expect(extracted.holdings[2].sourceProductType).toBeUndefined();
  });

  test('recognizes markdown section headings produced by PDF vision extraction', () => {
    const extracted = extractImportedHoldingsFromText(
      [
        '## Certificati',
        '- LQEXP AMAZON IE00B5ZW6Z28 EUR 13.800,00',
        '## Obbligazioni',
        '- iShares Bond IE00BCRY6557 EUR 86.200,00',
      ].join('\n'),
      'EUR'
    );

    expect(extracted.holdings[0]).toMatchObject({ sourceProductType: 'certificate' });
    expect(extracted.holdings[1].sourceProductType).toBeUndefined();
  });

  test('preserves document evidence in the normalized analyze request', async () => {
    const normalized = await normalizeImportedAnalyzeRequest({
      baseCurrency: 'EUR',
      holdings: [
        {
          isin: 'IE00B5ZW6Z28',
          amount: 13800,
          currency: 'EUR',
          sourceProductType: 'certificate',
          documentSection: 'Certificati',
        },
      ],
    });

    expect(normalized.holdings[0]).toMatchObject({
      productType: 'certificate',
      securityType: 'certificate',
      sourceProductType: 'certificate',
      documentSection: 'Certificati',
    });
  });

  test('keeps structured products separate from standard allocation buckets', () => {
    const diagnostics = buildImportedPortfolioDiagnostics({
      baseCurrency: 'EUR',
      invalidRows: [],
      macro: null,
      enrichedHoldings: [
        {
          isin: 'CERTIFICATE',
          weight: 0.138,
          priceCcy: 'EUR',
          assetClass: 'structured_products',
          categoryId: 'DOCUMENT_STRUCTURED_CERTIFICATE',
          productType: 'certificate',
        },
        {
          isin: 'BOND',
          weight: 0.862,
          priceCcy: 'EUR',
          assetClass: 'bonds',
          categoryId: 'BD_GLOBAL_AGG_CORE',
        },
      ],
    });

    expect(diagnostics.metrics.assetAllocation).toMatchObject({
      structured_products: 13.8,
      bonds: 86.2,
      equities: 0,
    });
  });
});
