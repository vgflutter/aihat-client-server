const express = require('express');
const multer = require('multer');

const AIService = require('../../../services/ai.service');
const FinancialDataService = require('../../../services/financial.service');
const logger = require('../../../config/logger');
const { logRequest } = require('../../../utils/loggerHelper');
const { safeJsonParse, removeEmptyArrays, filterAssetClassImpact } = require('../../../utils/helpers');
const { getMinExecutableRowsForInput } = require('../../../utils/portfolioHoldingRange');
const requireInternalJwt = require('../../../middlewares/requireInternalJwt');
const { mergeE2ERequestContext } = require('../../../utils/e2eRequestContext');
const { symbolToSnapshot, normalizeQuoteUnit } = require('../../../utils/marketSnapshot');
const { resolvePortfolioAssetMap } = require('../../../utils/marketDataResolver');
const { decisionUsefulInsightsPrompt, interestRatesPrompt } = require('../../../prompts/portfolioRuntimePrompts');
const { getFxRate } = require('../../../utils/walletPerformance');
const {
  getEodFxRate,
  resolvePortfolioHoldingEodPriceMap,
  resolveImportedPortfolioOperationalAssetMap,
} = require('../../../utils/portfolioOperationalPricing');
const { getUniverseForLLM } = require('../../../services/univers.service');
const { getExecutableUniverseForPrompt } = require('../../../services/portfolioUniverse.service');
const {
  buildGeographicAllocationAnalysis,
  buildInvestmentFactorsAnalysis,
  buildLiquidityAnalysis,
  buildMacroeconomicExposureAnalysis,
  buildSectorAllocationAnalysis,
  fallbackInvestmentFactorsForCategory,
  fallbackMacroExposureForCategory,
} = require('../../../services/portfolioAnalytics.service');
const { buildPortfolioXrayAnalysis } = require('../../../services/portfolioXray.service');
const {
  buildCurrentPortfolioPerformance,
  buildPortfolioAssetsPerformance,
  buildPortfolioPerformanceSeries,
  buildPortfolioPerformanceSnapshot,
  convertCurrentPortfolioPerformanceBase,
} = require('../../../services/portfolioPerformance.service');
const { buildPortfolioContributionPlan } = require('../../../services/portfolioContribution.service');
const {
  buildInterestRatesCheckResult,
  buildPortfolioInsightsResult,
} = require('../../../services/portfolioRuntimeAnalysis.service');
const {
  buildPortfolioChatResult,
  normalizePortfolioChatHistory,
  sanitizeChatText,
} = require('../../../services/portfolioChat.service');
const {
  buildWholeShareAmountIssuePayload,
  enrichProposalHoldings,
  generatePortfolioProposalWithWholeShareRetry,
  getIncompleteEnrichedHoldings,
  getPortfolioInputQualityIssue,
  getRequiredHoldingPriceCurrency,
  getRequiredPortfolioBaseCurrencyFromDoc,
  getWholeShareAmountIssueHoldings,
  resolveHoldingsSymbolsForAnalysis,
  sanitizePortfolioInput,
  withResolvedHoldingSymbols,
} = require('../../../services/portfolioProposalExecution.service');
const {
  findCurrentPortfolio,
  findDefaultPortfolio,
  findRequestedPortfolio,
  getPortfolioLimitStatus,
  getUserDefaultPortfolioId,
  insertPortfolio,
  listUserPortfolios,
  normalizePortfolioObjectId,
  portfolioLimitPayload,
} = require('../../../services/portfolioStore.service');
const {
  ADAPTATION_AI_GENERATION_LIMIT,
  buildPortfolioAiFingerprint,
  createRebalanceApplyTokenPayload,
  daysRemainingUntil,
  deletePortfolioAiSnapshots,
  deleteStalePortfolioAiSnapshots,
  findFreshAiSnapshot,
  findLatestFreshAiSnapshotForPortfolioState,
  getAdaptationAiUsageStatus,
  getRebalanceAvailability,
  hashRebalanceApplyToken,
  saveAiSnapshot,
  serializeAiSnapshotMeta,
  serializeFreshAiSnapshotStatus,
  withAiSnapshotMeta,
} = require('../../../services/portfolioAiSnapshot.service');
const { createPortfolioFromWizard } = require('../../../services/portfolioCreate.service');
const { withPortfolioProductCost } = require('../../../services/portfolioProductCost.service');
const {
  buildImportedPortfolioDiagnostics,
  calculateImportedTotalAmountInBase,
  extractImportedHoldingsFromText,
  extractTextFromImportFile,
  inferImportedFallbackClassification,
  normalizeImportedAnalyzeRequest,
  normalizeImportedCurrency,
  partitionImportableHoldings,
} = require('../../../services/portfolioImport.service');
const { acceptImportedPortfolio } = require('../../../services/portfolioImportAccept.service');
const { analyzeImportedPortfolio } = require('../../../services/portfolioImportAnalyze.service');
const {
  MAX_PORTFOLIO_IMPORT_BYTES,
  MAX_PORTFOLIO_IMPORT_FILES,
  extractTextFromPortfolioImportFiles,
  portfolioImportSource,
} = require('../../../services/portfolioImportUpload.service');
const {
  applyRebalanceDraft,
  buildDirectRebalanceSuggestion,
  buildGuidedRebalanceSuggestion,
  normalizeAdjustmentRequest,
} = require('../../../services/portfolioRebalance.service');
const { buildConstrainedAlternativeSuggestion } = require('../../../services/portfolioConstrainedRebalance.service');
const { getPortfolioHealthCheck } = require('../../../services/portfolioHealth.service');
const { computePortfolioVolatility } = require('../../../utils/portfolioVolatility');
const {
  buildPortfolioChatPrompt,
  buildWholeShareRetryPrompt,
  portfolioGeneratePrompt,
  portfolioConstrainedRebalancePrompt,
  portfolioRebalancePrompt,
} = require('../../../prompts/portfolio');
const {
  DEFAULT_UNIVERSE_SET_ID,
  DEFAULT_UNIVERSE_TAXONOMY_ID,
  CREATE_PORTFOLIO_AI_TIMEOUT_MS,
  GUIDED_ADAPT_AI_TIMEOUT_MS,
  REBALANCE_AI_TIMEOUT_MS,
  buildSavedPortfolioAnalysisContext,
  daysSinceDate,
  handleApiError,
  hoursSinceDate,
  inferImportedRiskFromAllocation,
  isAiProviderError,
  isAiProviderTimeoutError,
  isFxRelatedWeakness,
  loadInvestorDefaults,
  loadUserContentLocale,
  normalizeEmail,
  normalizeRiskProfileValue,
  getPortfolioSelectionFromRequest,
  resolveClassicUniverseMembershipFilter,
  toInvestorDefaultsForLLM,
} = require('./portfolioRoute.helpers');
const { createPortfolioAnalyticsRouter } = require('./analytics.route');
const { createPortfolioChatRouter } = require('./chat.route');
const { createPortfolioCreateRouter } = require('./create.route');
const { createPortfolioContextRouter } = require('./context.route');
const { createPortfolioImportRouter } = require('./import.route');
const { createPortfolioPerformanceRouter } = require('./performance.route');
const { createPortfolioRebalanceRouter } = require('./rebalance.route');
const { createPortfolioRuntimeRouter } = require('./runtime.route');
const { createPortfolioDeleteRouter, createPortfolioStoreRouter } = require('./store.route');

function createAiProviderUnavailableError(error) {
  const unavailable = new Error('AI provider is not configured.');
  unavailable.provider = 'openai';
  unavailable.status = 503;
  unavailable.providerCode = 'OPENAI_API_KEY_MISSING';
  unavailable.providerType = 'configuration';
  unavailable.providerMessage = unavailable.message;
  unavailable.cause = error;
  return unavailable;
}

function getAiService() {
  try {
    return AIService.getInstance();
  } catch (error) {
    logger.error('AI provider unavailable: %s', error?.message || String(error));
    throw createAiProviderUnavailableError(error);
  }
}

const aiService = {
  invokeAI(...args) {
    return getAiService().invokeAI(...args);
  },
  extractTextFromScannedPdf(...args) {
    return getAiService().extractTextFromScannedPdf(...args);
  },
  extractTextFromVisualPortfolio(...args) {
    return getAiService().extractTextFromVisualPortfolio(...args);
  },
};

const generatePortfolioProposalWithWholeShareRetryBound = (options) =>
  generatePortfolioProposalWithWholeShareRetry({
    ...options,
    aiService,
    safeJsonParse,
    buildWholeShareRetryPrompt,
  });

const analyzeImportedPortfolioBound = (options) =>
  analyzeImportedPortfolio({
    ...options,
    logger,
    normalizeImportedAnalyzeRequest,
    getPortfolioInputQualityIssue,
    universeSetId: DEFAULT_UNIVERSE_SET_ID,
    universeTaxonomyId: DEFAULT_UNIVERSE_TAXONOMY_ID,
    resolveClassicUniverseMembershipFilter,
    resolvePortfolioAssetMap,
    getFxRate,
    inferImportedFallbackClassification,
    partitionImportableHoldings,
    fallbackInvestmentFactorsForCategory,
    fallbackMacroExposureForCategory,
    buildImportedPortfolioDiagnostics,
    loadUserContentLocale,
  });

const importUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PORTFOLIO_IMPORT_BYTES },
});

function createPortfolioRouter() {
  const router = express.Router();

  router.use(
    createPortfolioContextRouter({
      requireInternalJwt,
      normalizeEmail,
      normalizePortfolioObjectId,
      loadInvestorDefaults,
      handleApiError,
    })
  );

  router.use(
    createPortfolioPerformanceRouter({
      requireInternalJwt,
      normalizeEmail,
      getPortfolioSelectionFromRequest,
      handleApiError,
      findRequestedPortfolio,
      withResolvedHoldingSymbols,
      resolvePortfolioAssetMap,
      symbolToSnapshot,
      normalizeQuoteUnit,
      buildCurrentPortfolioPerformance,
      convertCurrentPortfolioPerformanceBase,
      getFxRate,
      buildPortfolioPerformanceSnapshot,
      buildPortfolioPerformanceSeries,
      buildPortfolioAssetsPerformance,
      buildPortfolioContributionPlan,
      getEodFxRate,
      resolvePortfolioHoldingEodPriceMap,
    })
  );

  router.use(
    createPortfolioStoreRouter({
      requireInternalJwt,
      normalizeEmail,
      handleApiError,
      loadInvestorDefaults,
      getPortfolioLimitStatus,
      getUserDefaultPortfolioId,
      normalizePortfolioObjectId,
      findDefaultPortfolio,
      findCurrentPortfolio,
      withResolvedHoldingSymbols,
      withPortfolioProductCost,
      resolvePortfolioAssetMap,
      listUserPortfolios,
    })
  );

  router.use(
    createPortfolioAnalyticsRouter({
      requireInternalJwt,
      normalizeEmail,
      getPortfolioSelectionFromRequest,
      handleApiError,
      findRequestedPortfolio,
      withResolvedHoldingSymbols,
      resolvePortfolioAssetMap,
      resolveHoldingsSymbolsForAnalysis,
      getRequiredPortfolioBaseCurrencyFromDoc,
      computePortfolioVolatility,
      buildGeographicAllocationAnalysis,
      buildSectorAllocationAnalysis,
      buildLiquidityAnalysis,
      buildInvestmentFactorsAnalysis,
      buildMacroeconomicExposureAnalysis,
      buildPortfolioXrayAnalysis,
      DEFAULT_UNIVERSE_SET_ID,
      DEFAULT_UNIVERSE_TAXONOMY_ID,
      resolveClassicUniverseMembershipFilter,
      logger,
    })
  );

  router.use(
    createPortfolioRuntimeRouter({
      requireInternalJwt,
      normalizeEmail,
      getPortfolioSelectionFromRequest,
      handleApiError,
      findRequestedPortfolio,
      loadInvestorDefaults,
      loadUserContentLocale,
      buildSavedPortfolioAnalysisContext,
      aiService,
      FinancialDataService,
      logger,
      logRequest,
      safeJsonParse,
      removeEmptyArrays,
      filterAssetClassImpact,
      mergeE2ERequestContext,
      decisionUsefulInsightsPrompt,
      interestRatesPrompt,
      buildPortfolioAiFingerprint,
      findFreshAiSnapshot,
      findLatestFreshAiSnapshotForPortfolioState,
      getAdaptationAiUsageStatus,
      adaptationAiGenerationLimit: ADAPTATION_AI_GENERATION_LIMIT,
      saveAiSnapshot,
      serializeAiSnapshotMeta,
      withAiSnapshotMeta,
      serializeFreshAiSnapshotStatus,
      daysRemainingUntil,
      getRebalanceAvailability,
      getPortfolioHealthCheck,
      buildPortfolioInsightsResult,
      buildInterestRatesCheckResult,
    })
  );

  router.use(
    createPortfolioCreateRouter({
      requireInternalJwt,
      normalizeEmail,
      handleApiError,
      createPortfolioFromWizard,
      logger,
      loadInvestorDefaults,
      loadUserContentLocale,
      sanitizePortfolioInput,
      getPortfolioInputQualityIssue,
      getPortfolioLimitStatus,
      portfolioLimitPayload,
      getUniverseForLLM,
      getExecutableUniverseForPrompt,
      toInvestorDefaultsForLLM,
      portfolioGeneratePrompt,
      mergeE2ERequestContext,
      generatePortfolioProposalWithWholeShareRetry: generatePortfolioProposalWithWholeShareRetryBound,
      buildWholeShareAmountIssuePayload,
      getIncompleteEnrichedHoldings,
      insertPortfolio,
      deleteStalePortfolioAiSnapshots,
      isAiProviderError,
      isAiProviderTimeoutError,
      CREATE_PORTFOLIO_AI_TIMEOUT_MS,
      DEFAULT_UNIVERSE_SET_ID,
      DEFAULT_UNIVERSE_TAXONOMY_ID,
    })
  );

  router.use(
    createPortfolioImportRouter({
      requireInternalJwt,
      normalizeEmail,
      handleApiError,
      importUpload,
      maxPortfolioImportFiles: MAX_PORTFOLIO_IMPORT_FILES,
      normalizeImportedCurrency,
      extractTextFromImportFile,
      extractTextFromPortfolioImportFiles,
      extractScannedPdfText: (file) => aiService.extractTextFromScannedPdf(file),
      extractVisualFilesText: (files) => aiService.extractTextFromVisualPortfolio(files),
      portfolioImportSource,
      extractImportedHoldingsFromText,
      calculateImportedTotalAmountInBase,
      logger,
      analyzeImportedPortfolio: analyzeImportedPortfolioBound,
      getPortfolioInputQualityIssue,
      DEFAULT_UNIVERSE_TAXONOMY_ID,
      acceptImportedPortfolio,
      loadInvestorDefaults,
      loadUserContentLocale,
      sanitizePortfolioInput,
      toInvestorDefaultsForLLM,
      getUniverseForLLM,
      getExecutableUniverseForPrompt,
      mergeE2ERequestContext,
      generatePortfolioProposalWithWholeShareRetry: generatePortfolioProposalWithWholeShareRetryBound,
      enrichProposalHoldings,
      resolvePortfolioOperationalAssetMap: resolveImportedPortfolioOperationalAssetMap,
      getEodFxRate,
      getWholeShareAmountIssueHoldings,
      buildWholeShareAmountIssuePayload,
      getIncompleteEnrichedHoldings,
    })
  );

  router.use(
    createPortfolioRebalanceRouter({
      requireInternalJwt,
      normalizeEmail,
      getPortfolioSelectionFromRequest,
      handleApiError,
      logger,
      findRequestedPortfolio,
      loadUserContentLocale,
      getRequiredPortfolioBaseCurrencyFromDoc,
      buildDirectRebalanceSuggestion,
      resolvePortfolioAssetMap,
      getFxRate,
      resolveClassicUniverseMembershipFilter,
      DEFAULT_UNIVERSE_SET_ID,
      DEFAULT_UNIVERSE_TAXONOMY_ID,
      createRebalanceApplyTokenPayload,
      enrichProposalHoldings,
      getWholeShareAmountIssueHoldings,
      getIncompleteEnrichedHoldings,
      buildWholeShareAmountIssuePayload,
      normalizeAdjustmentRequest,
      buildConstrainedAlternativeSuggestion,
      buildGuidedRebalanceSuggestion,
      loadInvestorDefaults,
      getRequiredHoldingPriceCurrency,
      daysSinceDate,
      hoursSinceDate,
      normalizeRiskProfileValue,
      sanitizePortfolioInput,
      toInvestorDefaultsForLLM,
      isFxRelatedWeakness,
      isAiProviderError,
      isAiProviderTimeoutError,
      mergeE2ERequestContext,
      getUniverseForLLM,
      getExecutableUniverseForPrompt,
      getMinExecutableRowsForInput,
      portfolioRebalancePrompt,
      portfolioConstrainedRebalancePrompt,
      generatePortfolioProposalWithWholeShareRetry: generatePortfolioProposalWithWholeShareRetryBound,
      buildPortfolioAiFingerprint,
      findFreshAiSnapshot,
      findLatestFreshAiSnapshotForPortfolioState,
      getAdaptationAiUsageStatus,
      getRebalanceAvailability,
      serializeAiSnapshotMeta,
      withAiSnapshotMeta,
      saveAiSnapshot,
      GUIDED_ADAPT_AI_TIMEOUT_MS,
      REBALANCE_AI_TIMEOUT_MS,
      applyRebalanceDraft,
      hashRebalanceApplyToken,
      inferImportedRiskFromAllocation,
      getPortfolioInputQualityIssue,
      deleteStalePortfolioAiSnapshots,
    })
  );

  router.use(
    createPortfolioChatRouter({
      requireInternalJwt,
      normalizeEmail,
      getPortfolioSelectionFromRequest,
      handleApiError,
      findRequestedPortfolio,
      loadUserContentLocale,
      sanitizeChatText,
      normalizePortfolioChatHistory,
      buildPortfolioChatResult,
      aiService,
      buildPortfolioChatPrompt,
      mergeE2ERequestContext,
      getRequiredPortfolioBaseCurrencyFromDoc,
    })
  );

  router.use(
    createPortfolioDeleteRouter({
      requireInternalJwt,
      normalizeEmail,
      getPortfolioSelectionFromRequest,
      handleApiError,
      findRequestedPortfolio,
      getPortfolioLimitStatus,
      findCurrentPortfolio,
      getUserDefaultPortfolioId,
      deletePortfolioAiSnapshots,
      logger,
    })
  );

  return router;
}

module.exports = {
  createPortfolioRouter,
};
