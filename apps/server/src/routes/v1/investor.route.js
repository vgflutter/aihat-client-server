// src/routes/v1/investor.route.js
const express = require('express');

const router = express.Router();

const AIService = require('../../services/ai.service');
const logger = require('../../config/logger');
const { logRequest } = require('../../utils/loggerHelper');
const { safeJsonParse } = require('../../utils/helpers');
const requireInternalJwt = require('../../middlewares/requireInternalJwt');
const { getInternalErrorDetails, internalErrorBody } = require('../../utils/internalErrorBody');
const {
  RiskProfileValidationError,
  getRiskProfileQuestionnaire,
  scoreRiskProfileAnswers,
} = require('../../services/investorRiskProfile.service');
const { invalidatePortfolioHealthChecksForUser } = require('../../services/portfolioHealth.service');
const { hasCalculatedRiskProfile } = require('../../services/portfolioAiReallocationPolicy.service');

function safeLogToken(value, fallback, pattern) {
  const normalized = String(value || '').slice(0, 80);
  return pattern.test(normalized) ? normalized : fallback;
}

function logHealthInvalidationFailure(error) {
  logger.warn(
    'portfolio_health_invalidation_failed %s',
    JSON.stringify({
      flow: 'risk_profile_update',
      status: 'failed',
      errorCode: safeLogToken(error?.code, 'UNKNOWN', /^[A-Z0-9_]{1,80}$/),
      errorType: safeLogToken(error?.name, 'Error', /^[a-zA-Z][a-zA-Z0-9]{0,79}$/),
    })
  );
}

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

function handleApiError(res, error, endpoint) {
  if (error?.provider === 'openai') {
    logger.error(`${endpoint} AI provider error: %j`, {
      provider: error.provider,
      providerCode: error.providerCode,
      providerType: error.providerType,
      status: error.status,
      message: error.providerMessage || error.message,
    });

    return res.status(503).json({
      error: 'AI_PROVIDER_UNAVAILABLE',
      message: 'Servizio AI temporaneamente non disponibile. Riprova tra poco.',
      provider: error.provider,
      providerCode: error.providerCode || null,
      providerType: error.providerType || null,
    });
  }

  const details = getInternalErrorDetails(error);
  logger.error(`${endpoint} API Error: %s`, details);
  return res.status(500).json(internalErrorBody(`${endpoint} API Error`, error));
}

async function loadUserContentLocale(db, emailNorm) {
  const user = await db
    .collection('users')
    .findOne({ email: emailNorm }, { projection: { 'preferences.contentLocale': 1 } });

  const raw =
    typeof user?.preferences?.contentLocale === 'string' ? user.preferences.contentLocale.trim().toLowerCase() : '';
  const base = raw.split(/[-_]/)[0];
  return base === 'en' ? 'en' : 'it';
}

const VOLATILITY_COMFORT_MEANINGS = {
  very_low:
    'Il cliente dichiara che le oscillazioni gli danno molto fastidio, quindi mostra tolleranza emotiva molto bassa alla volatilità.',
  low: 'Il cliente dichiara che le oscillazioni gli danno abbastanza fastidio, quindi mostra tolleranza emotiva bassa alla volatilità.',
  medium: 'Il cliente dichiara fastidio moderato per le oscillazioni, quindi mostra tolleranza emotiva media.',
  high: 'Il cliente dichiara che le oscillazioni gli danno poco fastidio, quindi mostra buona tolleranza emotiva alla volatilità.',
};

const MARKET_RISK_UNDERSTANDING_MEANINGS = {
  long_term_always_positive:
    'La risposta indica che la comprensione del rischio azionario è da rafforzare: il lungo periodo non garantisce rendimento positivo.',
  loss_only_if_sell:
    'La risposta indica che la comprensione del rischio azionario è da rafforzare: le perdite di valore possono essere rilevanti anche prima della vendita.',
  dont_know: 'La risposta indica che la comprensione del rischio azionario è da rafforzare.',
};

const AI_TEXT_FORBIDDEN_PATTERNS = [
  /eligibleInstrumentFamilies/i,
  /restrictedInstrumentFamilies/i,
  /famiglie ammissibili/i,
  /famiglie restritte/i,
  /maxComplexityRank/i,
  /complexityRank/i,
  /livello di complessit[àa]\s+fino a/i,
  /complessit[àa]\s+fino a\s+livello/i,
  /up to complexity level/i,
];

const HIGH_VOLATILITY_COMFORT_FORBIDDEN_PATTERNS = [
  /comfort limitato/i,
  /bassa tolleranza (emotiva )?alla volatilità/i,
  /low volatility tolerance/i,
];

function normalizeRiskProfileText(text, { noInstrumentExperience = false } = {}) {
  if (typeof text !== 'string') return '';
  let normalizedText = text;

  // No instruments were named: retain the model's explicit negation without an
  // anaphor that the no-experience validator correctly rejects in other uses.
  if (noInstrumentExperience) {
    normalizedText = text
      .replace(
        /\bil cliente dichiara esperienza su:\s*(il cliente non dichiara esperienza specifica sugli strumenti finanziari)/gi,
        '$1'
      )
      .replace(
        /\bnon implica che tali strumenti debbano essere (usati|utilizzati)\b/gi,
        'non implica che strumenti finanziari debbano essere $1'
      );
  }

  const preserveInitialCase = (match, replacement) =>
    match[0] === match[0].toUpperCase() ? `${replacement[0].toUpperCase()}${replacement.slice(1)}` : replacement;

  return normalizedText
    .replace(/\bil cliente dichiara esperienza su Nessuno\b/gi, (match) =>
      preserveInitialCase(match, 'il cliente non dichiara esperienza specifica sugli strumenti finanziari')
    )
    .replace(/\besperienza dichiarata su Nessuno\b/gi, (match) =>
      preserveInitialCase(match, 'nessuna esperienza specifica sugli strumenti finanziari')
    )
    .replace(/\besperienza su Nessuno\b/gi, (match) =>
      preserveInitialCase(match, 'nessuna esperienza specifica sugli strumenti finanziari')
    )
    .replace(/\besperienza contestuale\s+(?:in|su)\b/gi, (match) => preserveInitialCase(match, 'esperienza dichiarata su'))
    .replace(/\besperienza contestuale\b/gi, (match) => preserveInitialCase(match, 'esperienza dichiarata'))
    .replace(/\bquei strumenti\b/gi, (match) => preserveInitialCase(match, 'quegli strumenti'))
    .replace(/\bstrumenti selezionati\b/gi, (match) => preserveInitialCase(match, 'aree di esperienza dichiarate'))
    .replace(/\bprodotti selezionati\b/gi, (match) => preserveInitialCase(match, 'aree di esperienza dichiarate'))
    .replace(/\borizzonte di investimento\b/gi, (match) => preserveInitialCase(match, 'pazienza nelle fasi negative'))
    .replace(/\borizzonte temporale\b/gi, (match) => preserveInitialCase(match, 'pazienza nelle fasi negative'))
    .replace(/\bdurata dell[’']investimento\b/gi, (match) => preserveInitialCase(match, 'pazienza nelle fasi negative'))
    .replace(/\bcapitale investito per oltre 5 anni\b/gi, (match) =>
      preserveInitialCase(match, 'disponibilità ad attendere oltre 5 anni durante fasi di mercato negative')
    );
}

function formatItalianList(items) {
  const cleanItems = items.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim());
  if (cleanItems.length <= 1) return cleanItems[0] || '';
  if (cleanItems.length === 2) return `${cleanItems[0]} e ${cleanItems[1]}`;
  return `${cleanItems.slice(0, -1).join(', ')} e ${cleanItems[cleanItems.length - 1]}`;
}

function buildAiTextInput(riskProfile) {
  const answers = {
    ...riskProfile.answers,
  };

  const volatilityAnswerId = answers.volatilityComfort?.answerId;
  if (volatilityAnswerId && VOLATILITY_COMFORT_MEANINGS[volatilityAnswerId]) {
    answers.volatilityComfort = {
      ...answers.volatilityComfort,
      meaning: VOLATILITY_COMFORT_MEANINGS[volatilityAnswerId],
    };
  }

  const marketRiskAnswerId = answers.marketRiskUnderstanding?.answerId;
  if (marketRiskAnswerId && MARKET_RISK_UNDERSTANDING_MEANINGS[marketRiskAnswerId]) {
    answers.marketRiskUnderstanding = {
      ...answers.marketRiskUnderstanding,
      meaning: MARKET_RISK_UNDERSTANDING_MEANINGS[marketRiskAnswerId],
      shouldMentionRiskUnderstandingToStrengthen: true,
    };
  }

  if (answers.instrumentExperience) {
    const instrumentAnswerIds = Array.isArray(answers.instrumentExperience.answerIds)
      ? answers.instrumentExperience.answerIds
      : [];
    const hasNoInstrumentExperience = instrumentAnswerIds.length === 1 && instrumentAnswerIds[0] === 'none';
    let instrumentLabels = [];
    if (!hasNoInstrumentExperience && Array.isArray(answers.instrumentExperience.labels)) {
      instrumentLabels = answers.instrumentExperience.labels;
    }
    const instrumentExperienceText = hasNoInstrumentExperience
      ? 'Il cliente non dichiara esperienza specifica sugli strumenti finanziari.'
      : `Il cliente dichiara esperienza su ${formatItalianList(
          instrumentLabels
        )}. Questa informazione è solo contesto di conoscenza e non implica che tali strumenti debbano essere usati nel portafoglio.`;

    answers.instrumentExperience = {
      ...answers.instrumentExperience,
      labels: instrumentLabels,
      hasNoInstrumentExperience,
      semanticDescription: instrumentExperienceText,
    };
  }

  const downturnPatienceLabel = answers.downturnPatience?.label;
  if (typeof downturnPatienceLabel === 'string' && downturnPatienceLabel.trim()) {
    answers.downturnPatience = {
      ...answers.downturnPatience,
      meaning: `Pazienza dichiarata durante una fase di mercato negativa: ${downturnPatienceLabel}. Usa questa informazione solo come disponibilità ad attendere durante ribassi prolungati.`,
    };
  }

  if (answers.maxTemporaryLoss) {
    answers.maxTemporaryLoss = {
      ...answers.maxTemporaryLoss,
      meaning:
        'Tolleranza dichiarata alla perdita, usata per moderare la costruzione. Non è una perdita massima garantita: perdite superiori alla soglia restano possibili.',
    };
  }

  return {
    answers,
    scores: riskProfile.scores,
    result: riskProfile.deterministicResult,
  };
}

function assertAiTextResultAllowed(aiTextResult, aiTextInput) {
  const combinedText = `${aiTextResult.profileSummary}\n${aiTextResult.portfolioPromptText}`;

  const forbiddenPattern = AI_TEXT_FORBIDDEN_PATTERNS.find((pattern) => pattern.test(combinedText));
  if (forbiddenPattern) {
    throw new Error(`AI response contains forbidden risk profile wording: ${forbiddenPattern}`);
  }

  if (aiTextInput.answers?.volatilityComfort?.answerId === 'high') {
    const highVolatilityForbiddenPattern = HIGH_VOLATILITY_COMFORT_FORBIDDEN_PATTERNS.find((pattern) =>
      pattern.test(combinedText)
    );
    if (highVolatilityForbiddenPattern) {
      throw new Error(`AI response misinterprets volatilityComfort=high: ${highVolatilityForbiddenPattern}`);
    }
  }

  if (aiTextInput.answers?.instrumentExperience?.hasNoInstrumentExperience) {
    const noExperienceForbiddenPattern = [/\bNessuno\b/i, /\btali strumenti\b/i].find((pattern) =>
      pattern.test(combinedText)
    );
    if (noExperienceForbiddenPattern) {
      throw new Error(`AI response misinterprets instrumentExperience=none: ${noExperienceForbiddenPattern}`);
    }
  }
}

function investorRiskProfileTextPrompt(deterministicProfile, contentLocale) {
  const normalizedContentLocale = contentLocale === 'en' ? 'en' : 'it';

  return `
You are a financial risk profiling assistant.

Goal: write two concise texts from an already computed deterministic risk profile.

Rules:
- Rely solely on the deterministic input below. No assumptions.
- Do not calculate, change, re-score, cap, or reinterpret result.profile or result.constructionPolicy.
- Do not add product names, ISINs, tickers, performance promises, or allocation percentages.
- Declared maximum temporary loss is a tolerance preference, not a guaranteed loss limit or a forecast. Construction limits moderate risk but cannot ensure losses stay within that threshold.
- In both texts, never say that losses will be limited to, kept within, or will respect the declared percentage. When mentioning the threshold, explicitly state that larger losses remain possible.
- Treat declared instrument experience as client knowledge only. Do not convert it into database product-category rules.
- Interpret ambiguous answers using the provided meaning fields, especially volatilityComfort.
- If volatilityComfort label is "Poco", it means low discomfort and good emotional tolerance to volatility. Never describe it as low comfort or low tolerance.
- downturnPatience is not investment horizon, time horizon, investment duration, or a commitment to keep capital invested for that period. It is patience during negative market phases; use answers.downturnPatience.meaning.
- Declared instrument experience is not authorization to use those instruments. Do not write that products may be selected up to a complexity level, and do not mention complexityRank or maxComplexityRank.
- If marketRiskUnderstanding has shouldMentionRiskUnderstandingToStrengthen=true, you may naturally mention that market-risk understanding should be strengthened, but do not output structured warnings.
- Output ONLY valid JSON (no markdown/text). Include ALL schema keys.

Writing rules:
- Never use the Italian phrase "esperienza contestuale".
- When mentioning instruments indicated by the client, always use "esperienza dichiarata su <strumenti>" or "il cliente dichiara esperienza su <strumenti>".
- Use answers.instrumentExperience.semanticDescription as the only source for declared instrument-experience wording.
- If hasNoInstrumentExperience=true, never use "Nessuno" as an instrument name, never write "esperienza su Nessuno", and never write "tali strumenti" about instrument experience.
- Do not use "strumenti selezionati".
- Do not use "prodotti selezionati".
- Do not use "orizzonte di investimento", "orizzonte temporale", "durata dell'investimento", or "capitale investito per oltre 5 anni" for downturnPatience. Use "pazienza nelle fasi negative", "disponibilità ad attendere durante ribassi prolungati", or "pazienza dichiarata durante una fase di mercato negativa: <label>".
- Do not repeat the list of declared experience areas more than once inside profileSummary or inside portfolioPromptText.
- Declared experience does not automatically authorize using those instruments in the portfolio.
- If the profile is conservative or very_conservative, state that experience with riskier instruments is context only.
- Never say that instruments must be used only because the client knows them.
- Do not use product-family terms or eligible/restricted family names.

Output JSON schema (ONLY these keys):
{
  "profileSummary": string,
  "portfolioPromptText": string,
  "error": null
}

profileSummary:
- Brief dashboard-ready client risk profile description.
- Start with the final profile label from result.profile.label, for example "Profilo Prudente:".
- If result.constructionPolicy.guardrail.code is not "none", explain naturally that portfolio construction will be moderated using the declared maximum temporary loss. Do not imply that the investor profile was downgraded.
- If marketRiskUnderstanding has shouldMentionRiskUnderstandingToStrengthen=true, you may mention that market-risk understanding should be strengthened.
- Avoid vague wording like "constraints that limit the maximum profile".
- Use plain, non-technical language. Do not mention guardrail, constructionPolicy, profile codes, score values, levels, or numeric scores.
- 1 or 2 sentences.
- Do not mention investment horizon, time horizon, investment duration, or score numbers.

portfolioPromptText:
- Specific text for a future portfolio generation prompt.
- Mention the calculated profile label, financial capacity, declared knowledge/experience, tolerance, diversification, volatility control, and complexity coherence when relevant.
- If portfolio construction is moderated by the declared maximum temporary loss, state this without renaming or downgrading the calculated profile.
- If the client declares experience with specific instruments, state that this is context only and does not imply those instruments should be used.
- For conservative profiles with experience in single stocks or high-risk products, prefer diversified, simple instruments coherent with the calculated profile and final construction limits.
- State that concrete instruments must be selected later by the portfolio engine using its available universe and policies.
- Do not add database category allow/deny rules.

Response language rules:
- Keep JSON keys unchanged.
- If contentLocale is "it", write profileSummary and portfolioPromptText in natural Italian.
- If contentLocale is "en", write profileSummary and portfolioPromptText in natural English.
- Do not translate null.

Requested contentLocale:
${normalizedContentLocale}

Deterministic input:
${JSON.stringify(deterministicProfile, null, 2)}
`.trim();
}

function parseAiTextResult(aiResponse, aiTextInput) {
  const parsed = safeJsonParse(aiResponse);
  const options = { noInstrumentExperience: aiTextInput?.answers?.instrumentExperience?.hasNoInstrumentExperience === true };
  const profileSummary =
    typeof parsed?.profileSummary === 'string' ? normalizeRiskProfileText(parsed.profileSummary.trim(), options) : '';
  const portfolioPromptText =
    typeof parsed?.portfolioPromptText === 'string'
      ? normalizeRiskProfileText(parsed.portfolioPromptText.trim(), options)
      : '';

  if (!profileSummary || !portfolioPromptText) {
    throw new Error('AI response missing profileSummary or portfolioPromptText.');
  }

  return {
    profileSummary,
    portfolioPromptText,
    error: parsed?.error ?? null,
  };
}

function buildFinalResult(deterministicResult, aiTextResult) {
  return {
    description_en: aiTextResult.profileSummary,
    profile: deterministicResult.profile,
    profileSummary: aiTextResult.profileSummary,
    portfolioPromptText: aiTextResult.portfolioPromptText,
    constructionPolicy: deterministicResult.constructionPolicy,
    error: aiTextResult.error,
  };
}

router.get('/risk-profile/questionnaire', requireInternalJwt, (_req, res) => {
  return res.json(getRiskProfileQuestionnaire());
});

router.post('/risk-profile', requireInternalJwt, async (req, res) => {
  const body = req.body || {};
  const { aiSetup, answers } = body;

  if (Object.prototype.hasOwnProperty.call(body, 'profile')) {
    return res.status(400).json({ error: 'Unexpected "profile" in request body. Use "answers".' });
  }

  if (!answers) {
    return res.status(400).json({ error: 'Missing "answers" in request body.' });
  }

  const db = req.app?.locals?.db;
  if (!db) {
    return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });
  }

  const email = req.auth?.email || req.auth?.sub;
  if (!email) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    const emailNorm = String(email).trim().toLowerCase();
    const riskProfile = scoreRiskProfileAnswers(answers);
    const contentLocale = await loadUserContentLocale(db, emailNorm);
    const aiTextInput = buildAiTextInput(riskProfile);
    const prompt = investorRiskProfileTextPrompt(aiTextInput, contentLocale);
    const system = 'You write concise financial risk profile descriptions. Return only JSON.';

    const aiService = getAiService();
    const aiResponse = await aiService.invokeAI(aiSetup, prompt, system);
    const aiTextResult = parseAiTextResult(aiResponse, aiTextInput);
    assertAiTextResultAllowed(aiTextResult, aiTextInput);
    const finalResult = buildFinalResult(riskProfile.deterministicResult, aiTextResult);

    // ✅ Persistenza su Mongo (1 record per utente)
    const now = new Date();

    await db.collection('risk_profiles').updateOne(
      { email: emailNorm },
      {
        $set: {
          email: emailNorm,
          answers: riskProfile.answers,
          scores: riskProfile.scores,
          result: finalResult,
          updatedAt: now,
        },
        $setOnInsert: {
          createdAt: now,
        },
      },
      { upsert: true }
    );

    try {
      await invalidatePortfolioHealthChecksForUser({ db, emailNorm });
    } catch (invalidationError) {
      logHealthInvalidationFailure(invalidationError);
    }

    logRequest('investor -> /risk-profile', { user: emailNorm }, prompt, finalResult);

    return res.json({ result: finalResult });
  } catch (error) {
    if (error instanceof RiskProfileValidationError) {
      return res.status(400).json({
        error: error.code,
        message: error.message,
        details: error.details,
      });
    }

    return handleApiError(res, error, '/risk-profile');
  }
});

router.get('/risk-profile', requireInternalJwt, async (req, res) => {
  const email = req.auth?.email || req.auth?.sub;
  if (!email) return res.status(401).json({ error: 'Unauthorized' });

  const db = req.app?.locals?.db;
  if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });

  const emailNorm = String(email).trim().toLowerCase();

  const doc = await db.collection('risk_profiles').findOne(
    { email: emailNorm },
    {
      projection: {
        _id: 0,
        answers: 1,
        scores: 1,
        result: 1,
        updatedAt: 1,
        createdAt: 1,
      },
    }
  );

  return res.json({
    answers: doc?.answers ?? null,
    aiReallocationProfileReady: hasCalculatedRiskProfile(doc),
    scores: doc?.scores ?? null,
    result: doc?.result ?? null,
    updatedAt: doc?.updatedAt ?? null,
    createdAt: doc?.createdAt ?? null,
  });
});

module.exports = router;
