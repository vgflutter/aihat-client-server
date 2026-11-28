/* eslint-disable no-nested-ternary */
const express = require('express');
const crypto = require('crypto');

function createPortfolioImportRouter({
  requireInternalJwt,
  normalizeEmail,
  handleApiError,
  importUpload,
  maxPortfolioImportFiles,
  normalizeImportedCurrency,
  extractTextFromImportFile,
  extractTextFromPortfolioImportFiles,
  extractScannedPdfText,
  extractVisualFilesText,
  portfolioImportSource,
  extractImportedHoldingsFromText,
  calculateImportedTotalAmountInBase,
  logger,
  analyzeImportedPortfolio,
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
  generatePortfolioProposalWithWholeShareRetry,
  enrichProposalHoldings,
  resolvePortfolioOperationalAssetMap,
  getEodFxRate,
  getWholeShareAmountIssueHoldings,
  buildWholeShareAmountIssuePayload,
  getIncompleteEnrichedHoldings,
}) {
  const router = express.Router();

  router.post('/import/extract', requireInternalJwt, (req, res) => {
    importUpload.array('file', maxPortfolioImportFiles)(req, res, async (uploadError) => {
      const emailNorm = normalizeEmail(req);
      if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

      if (uploadError) {
        const isTooLarge = uploadError.code === 'LIMIT_FILE_SIZE';
        const isTooMany = uploadError.code === 'LIMIT_UNEXPECTED_FILE';
        return res.status(isTooLarge ? 413 : 400).json({
          error: isTooLarge
            ? 'File too large. Upload files with a combined size under 8 MB.'
            : isTooMany
            ? `Upload up to ${maxPortfolioImportFiles} screenshots.`
            : uploadError.message,
        });
      }

      const traceId = `imp-ex-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;

      try {
        const files = Array.isArray(req.files) ? req.files : [];
        if (!files.length) {
          return res.status(400).json({ error: 'Missing portfolio file.' });
        }

        const fallbackCurrency = normalizeImportedCurrency(req.body?.baseCurrency) || 'EUR';
        const extracted = await extractTextFromPortfolioImportFiles(files, {
          extractTextFromImportFile,
          extractScannedPdfText,
          extractVisualFilesText,
        });
        const { holdings, warnings } = extractImportedHoldingsFromText(extracted.text, fallbackCurrency);
        const source = portfolioImportSource(files, extracted.format);
        let totalAmountBase = null;

        try {
          totalAmountBase = await calculateImportedTotalAmountInBase(holdings, fallbackCurrency);
        } catch (error) {
          logger.warn('[%s] import/extract total unavailable: %s', traceId, error?.message || error);
        }

        logger.info(
          '[%s] import/extract result=%s',
          traceId,
          JSON.stringify({
            emailNorm,
            fileNames: source.fileNames,
            fileSize: source.fileSize,
            format: extracted.format,
            baseCurrency: fallbackCurrency,
            holdings: holdings.length,
            warnings: warnings.length,
          })
        );

        if (!holdings.length) {
          return res.status(422).json({
            error: 'NO_IMPORT_HOLDINGS_FOUND',
            message: 'No ISIN positions were found in the uploaded file.',
            holdings: [],
            baseCurrency: fallbackCurrency,
            summary: 'Nessuna posizione con ISIN trovata nel file.',
            warnings: [
              'Prova con un CSV, TXT, PDF o screenshot che mostri ISIN e controvalori, oppure inserisci gli ISIN manualmente.',
            ],
            source,
          });
        }

        return res.json({
          holdings,
          baseCurrency: fallbackCurrency,
          totalAmountBase,
          summary:
            holdings.length === 1
              ? "Ho trovato 1 posizione. Controlla importo e valuta prima dell'analisi."
              : `Ho trovato ${holdings.length} posizioni. Controlla importi e valute prima dell'analisi.`,
          warnings,
          source,
        });
      } catch (error) {
        if (error?.statusCode) {
          return res.status(error.statusCode).json({ error: error.message });
        }
        return handleApiError(res, error, '/portfolio/import/extract');
      }
    });
  });

  router.post('/import/analyze', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);
    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });
    const traceId = `imp-an-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;

    try {
      const result = await analyzeImportedPortfolio({
        db,
        emailNorm,
        requestBody: req.body || {},
        traceId,
      });
      return res.status(result.status).json(result.body);
    } catch (error) {
      return handleApiError(res, error, '/portfolio/import/analyze');
    }
  });

  router.post('/import/accept', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);
    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });
    const traceId = `imp-ac-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;

    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const review = body.review && typeof body.review === 'object' ? body.review : null;
      const portfolioMeta = body.portfolioMeta && typeof body.portfolioMeta === 'object' ? body.portfolioMeta : null;
      const acceptMode = body.acceptMode === 'as_imported' ? 'as_imported' : 'unmatt_improved';
      const portfolioConstructionDirective = body.portfolioConstructionDirective ?? null;

      if (!review) {
        return res.status(400).json({ error: 'Missing import review payload.' });
      }
      if (acceptMode === 'as_imported' && portfolioConstructionDirective !== null) {
        return res.status(400).json({
          error: 'PORTFOLIO_ALL_EQUITY_IMPORT_MODE_INCOMPATIBLE',
          message: 'A construction directive cannot be combined with an as-imported portfolio.',
        });
      }

      const result = await acceptImportedPortfolio({
        app: req.app,
        db,
        emailNorm,
        review,
        portfolioMeta,
        acceptMode,
        portfolioConstructionDirective,
        traceId,
        taxonomyId: DEFAULT_UNIVERSE_TAXONOMY_ID,
        logger,
        loadInvestorDefaults,
        loadUserContentLocale,
        sanitizePortfolioInput,
        getPortfolioInputQualityIssue,
        toInvestorDefaultsForLLM,
        getUniverseForLLM,
        getExecutableUniverseForPrompt,
        mergeE2ERequestContext,
        generatePortfolioProposalWithWholeShareRetry,
        enrichProposalHoldings,
        resolvePortfolioOperationalAssetMap,
        getEodFxRate,
        getWholeShareAmountIssueHoldings,
        buildWholeShareAmountIssuePayload,
        getIncompleteEnrichedHoldings,
      });

      return res.status(result.status).json(result.body);
    } catch (error) {
      return handleApiError(res, error, '/portfolio/import/accept');
    }
  });

  return router;
}

module.exports = {
  createPortfolioImportRouter,
};
