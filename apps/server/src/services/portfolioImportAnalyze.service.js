/* eslint-disable no-nested-ternary */
const { findUniverseTaxonomy: defaultFindUniverseTaxonomy } = require('./universeTaxonomy.service');

async function analyzeImportedPortfolio({
  db,
  emailNorm,
  requestBody,
  traceId,
  logger,
  normalizeImportedAnalyzeRequest,
  getPortfolioInputQualityIssue,
  universeSetId,
  universeTaxonomyId,
  resolveClassicUniverseMembershipFilter,
  resolvePortfolioAssetMap,
  getFxRate,
  inferImportedFallbackClassification,
  partitionImportableHoldings,
  fallbackInvestmentFactorsForCategory,
  fallbackMacroExposureForCategory,
  buildImportedPortfolioDiagnostics,
  loadUserContentLocale,
  findUniverseTaxonomy = defaultFindUniverseTaxonomy,
  nowFactory = () => new Date(),
}) {
  const normalized = await normalizeImportedAnalyzeRequest(requestBody || {});

  logger.info(
    '[%s] import/analyze request=%s',
    traceId,
    JSON.stringify({
      flow: 'portfolio_import_analyze',
      status: 'normalized',
      holdingsCount: normalized.holdings.length,
      invalidCount: normalized.invalid.length,
    })
  );

  if (!normalized.holdings.length) {
    return {
      status: 400,
      body: {
        error: 'No valid imported holdings.',
        invalid: normalized.invalid,
      },
    };
  }

  const inputQualityIssue = getPortfolioInputQualityIssue({
    baseCurrency: normalized.baseCurrency,
    amount: normalized.totalAmount,
  });
  if (inputQualityIssue) {
    return {
      status: 400,
      body: {
        error: inputQualityIssue.code,
        message: inputQualityIssue.message,
      },
    };
  }

  const contentLocale = await loadUserContentLocale(db, emailNorm);

  const membershipRows = await db
    .collection('universe_memberships')
    .find(
      {
        isin: { $in: normalized.holdings.map((row) => row.isin) },
        setId: universeSetId,
        taxonomyId: universeTaxonomyId,
        ...(await resolveClassicUniverseMembershipFilter(db)),
      },
      { projection: { isin: 1, categoryId: 1 } }
    )
    .toArray();

  const taxonomyDoc =
    (await findUniverseTaxonomy(db, universeTaxonomyId, {
      projection: { categories: 1, investmentFactorsModel: 1, macroeconomicExposureModel: 1 },
    })) || {};

  const categoryRows = Array.isArray(taxonomyDoc?.categories) ? taxonomyDoc.categories : [];
  const membershipByIsin = new Map(
    membershipRows.map((row) => [typeof row?.isin === 'string' ? row.isin.trim().toUpperCase() : '', row])
  );
  const categoryById = new Map(categoryRows.map((row) => [typeof row?.id === 'string' ? row.id.trim() : '', row]));

  const marketDataByIsin = await resolvePortfolioAssetMap(
    normalized.holdings.map((row) => row.isin),
    {
      db,
      holdings: normalized.holdings,
      validateHistory: true,
      includeFundDetails: true,
      traceId,
    }
  );
  const priceFxCache = {};

  const enrichedHoldings = await Promise.all(
    normalized.holdings.map(async (holding) => {
      const membership = membershipByIsin.get(holding.isin) || null;
      const categoryId = typeof membership?.categoryId === 'string' ? membership.categoryId.trim() : null;
      const category = categoryId ? categoryById.get(categoryId) || null : null;
      const marketData = marketDataByIsin.get(holding.isin) || null;
      const symbol = marketData?.symbol || null;
      const providerProfileFound = Boolean(marketData && !marketData.missing?.includes('profile'));
      const fallbackClassification = !category
        ? inferImportedFallbackClassification({
            symbol,
            profile: marketData,
            holdingName: holding.sourceName || holding.isin,
          })
        : null;
      const hasDocumentStructuredClassification =
        holding.sourceProductType === 'certificate' ||
        holding.productType === 'certificate' ||
        holding.securityType === 'certificate';
      const quoteCurrency = typeof category?.quoteCurrency === 'string' ? category.quoteCurrency.trim().toUpperCase() : null;
      const priceCcy = marketData?.currency || quoteCurrency || normalized.baseCurrency;
      let minimumWholeShareAmount = null;
      let wholeShareEligible = null;
      if (typeof marketData?.price === 'number' && marketData.price > 0 && priceCcy) {
        try {
          const priceToBaseFx = await getFxRate(priceCcy, normalized.baseCurrency, priceFxCache);
          minimumWholeShareAmount = Number((marketData.price * priceToBaseFx.rate).toFixed(2));
          wholeShareEligible = holding.amount >= minimumWholeShareAmount;
        } catch {
          minimumWholeShareAmount = null;
          wholeShareEligible = null;
        }
      }
      const resolvedAssetClass = hasDocumentStructuredClassification
        ? 'structured_products'
        : typeof category?.assetClass === 'string' && category.assetClass.trim()
        ? category.assetClass.trim()
        : marketData?.assetClass || fallbackClassification?.assetClass || null;
      const resolvedCategoryId = hasDocumentStructuredClassification
        ? 'DOCUMENT_STRUCTURED_CERTIFICATE'
        : categoryId || marketData?.categoryId || fallbackClassification?.categoryId || null;
      const classificationSource = hasDocumentStructuredClassification
        ? 'document_section'
        : category
        ? 'taxonomy'
        : marketData?.classificationSource === 'eodhd'
        ? 'provider_fallback'
        : marketData?.classificationSource === 'provider_inferred'
        ? 'inferred_fallback'
        : fallbackClassification
        ? symbol || marketData
          ? 'provider_fallback'
          : holding.sourceName
          ? 'file_fallback'
          : 'inferred_fallback'
        : 'unmapped';
      const classificationConfidence = hasDocumentStructuredClassification
        ? 'high'
        : category
        ? 'high'
        : marketData?.classificationConfidence || fallbackClassification?.confidence || 'low';
      const providerSymbolResolved = Boolean(symbol);
      const sourceNameFound = Boolean(holding.sourceName);
      const providerStatus =
        marketData?.providerStatus === 'verified'
          ? 'verified'
          : marketData?.providerStatus === 'partial' || category || providerSymbolResolved
          ? 'partial'
          : sourceNameFound
          ? 'file_only'
          : fallbackClassification
          ? 'inferred'
          : 'unresolved';

      return {
        isin: holding.isin,
        amount: holding.amount,
        amountOriginal: holding.amountOriginal,
        currency: holding.currency,
        sourceName: holding.sourceName,
        productType: hasDocumentStructuredClassification ? 'certificate' : null,
        securityType: hasDocumentStructuredClassification ? 'certificate' : null,
        documentSection: hasDocumentStructuredClassification ? holding.documentSection || 'Certificati' : null,
        fx: holding.fx || null,
        weight: holding.weight,
        symbol,
        name:
          marketData?.name ||
          (typeof category?.name === 'string' ? category.name.trim() : null) ||
          holding.sourceName ||
          holding.isin,
        price: marketData?.price || null,
        priceCcy,
        minimumWholeShareAmount,
        wholeShareEligible,
        exchange: marketData?.exchange || null,
        categoryId: resolvedCategoryId,
        assetClass: resolvedAssetClass,
        investmentFactors: hasDocumentStructuredClassification
          ? null
          : (category?.investmentFactors && typeof category.investmentFactors === 'object'
              ? category.investmentFactors
              : null) ||
            (marketData?.investmentFactors && typeof marketData.investmentFactors === 'object'
              ? marketData.investmentFactors
              : null) ||
            fallbackInvestmentFactorsForCategory(category || { assetClass: resolvedAssetClass }),
        macroExposure: hasDocumentStructuredClassification
          ? null
          : category?.macroExposure && typeof category.macroExposure === 'object'
          ? category.macroExposure
          : fallbackMacroExposureForCategory({ assetClass: resolvedAssetClass }),
        classificationSource,
        classificationConfidence,
        source: hasDocumentStructuredClassification
          ? 'bank_document'
          : marketData?.source || (category ? 'mongo_taxonomy' : marketData?.classificationSource || null),
        marketData: marketData
          ? {
              provider: marketData.provider || null,
              providerStatus: marketData.providerStatus || null,
              priceSource: marketData.priceSource || null,
              priceAsOf: marketData.priceAsOf || null,
              priceFallbackUsed: marketData.priceFallbackUsed === true,
              inUniverse: marketData.inUniverse === true,
              historicalAvailable:
                typeof marketData.historicalAvailable === 'boolean' ? marketData.historicalAvailable : null,
              historyPoints: typeof marketData.historyPoints === 'number' ? marketData.historyPoints : null,
              historySource: marketData.historySource || null,
              historyLatestDate: marketData.historyLatestDate || null,
              missing: Array.isArray(marketData.missing) ? marketData.missing : [],
            }
          : null,
        verification: {
          providerStatus,
          inUniverse: Boolean(membership),
          providerSymbolResolved,
          providerProfileFound,
          sourceNameFound,
          historicalAvailable: typeof marketData?.historicalAvailable === 'boolean' ? marketData.historicalAvailable : null,
          historyPoints: typeof marketData?.historyPoints === 'number' ? marketData.historyPoints : null,
          fxResolved: !holding.fx || Number.isFinite(Number(holding.fx.rate)),
        },
      };
    })
  );

  const importablePortfolio = partitionImportableHoldings(enrichedHoldings);

  if (!importablePortfolio.holdings.length) {
    return {
      status: 422,
      body: {
        error: 'NO_IMPORTABLE_HOLDINGS',
        message: 'No imported positions could be recognized and priced.',
        excludedHoldings: importablePortfolio.excludedHoldings,
      },
    };
  }

  const importableInputQualityIssue = getPortfolioInputQualityIssue({
    baseCurrency: normalized.baseCurrency,
    amount: importablePortfolio.totalAmount,
  });
  if (importableInputQualityIssue) {
    return {
      status: 400,
      body: {
        error: importableInputQualityIssue.code,
        message: importableInputQualityIssue.message,
        excludedHoldings: importablePortfolio.excludedHoldings,
      },
    };
  }

  const diagnostics = buildImportedPortfolioDiagnostics({
    baseCurrency: normalized.baseCurrency,
    enrichedHoldings: importablePortfolio.holdings,
    invalidRows: normalized.invalid,
    contentLocale,
  });

  logger.info(
    '[%s] import/analyze enriched=%s',
    traceId,
    JSON.stringify({
      flow: 'portfolio_import_analyze',
      status: 'enriched',
      holdingsCount: importablePortfolio.holdings.length,
      excludedCount: importablePortfolio.excludedHoldings.length + normalized.invalid.length,
    })
  );

  return {
    status: 200,
    body: {
      asOf: nowFactory().toISOString(),
      importedPortfolio: {
        baseCurrency: normalized.baseCurrency,
        totalAmount: importablePortfolio.totalAmount,
        holdings: importablePortfolio.holdings.map((holding) => ({
          isin: holding.isin,
          symbol: holding.symbol,
          name: holding.name,
          amount: holding.amount,
          amountOriginal: holding.amountOriginal,
          currency: holding.currency,
          sourceName: holding.sourceName,
          productType: holding.productType,
          securityType: holding.securityType,
          documentSection: holding.documentSection,
          weight: Number((holding.weight * 100).toFixed(2)),
          price: holding.price,
          providerPrice: holding.price,
          priceCcy: holding.priceCcy,
          minimumWholeShareAmount: holding.minimumWholeShareAmount,
          wholeShareEligible: holding.wholeShareEligible,
          exchange: holding.exchange,
          assetClass: holding.assetClass,
          categoryId: holding.categoryId,
          classificationSource: holding.classificationSource,
          classificationConfidence: holding.classificationConfidence,
          source: holding.source,
          marketData: holding.marketData,
          verification: holding.verification,
        })),
      },
      excludedHoldings: [
        ...normalized.invalid.map((row) => ({
          isin: row.isin || null,
          name: row.isin || null,
          amount: null,
          currency: null,
          reason: 'INVALID_INPUT',
          missing: [row.error || 'invalid'],
        })),
        ...importablePortfolio.excludedHoldings,
      ],
      diagnostics,
    },
  };
}

module.exports = {
  analyzeImportedPortfolio,
};
