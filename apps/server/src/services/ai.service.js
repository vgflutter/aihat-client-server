require('dotenv').config();
const axios = require('axios');

const { recordE2EAiInvocation } = require('../utils/e2eAiAudit');
const { getE2ERequestContext } = require('../utils/e2eRequestContext');
const { recordPortfolioAuditAiInvocation } = require('../utils/portfolioAuditExport');
const { extractPortfolioTextFromVisualFiles } = require('./portfolioImportVision.service');

const DEFAULT_AI_REQUEST_TIMEOUT_MS = 1_200_000;
const DEFAULT_OPENAI_MODEL = 'gpt-5-mini';
const AI_MODEL_BY_PURPOSE = {
  risk_profile: 'gpt-5-mini',
  create_portfolio: 'gpt-5.6-terra',
  import_improved: 'gpt-5.6-terra',
  guided_adapt: 'gpt-5.6-terra',
  rebalance_constrained: 'gpt-5.6-terra',
  rebalance_suggest: 'gpt-5.6-terra',
  diagnosis: 'gpt-5.6-terra',
  macro_report: 'gpt-5.6-terra',
  market_ideas: 'gpt-5.6-terra',
  interest_rates_check: 'gpt-5-mini',
  portfolio_chat: 'gpt-5-mini',
};

function getAiRequestTimeoutMs(overrideMs) {
  const raw =
    overrideMs != null
      ? overrideMs
      : process.env.AI_REQUEST_TIMEOUT_MS || process.env.OPENAI_REQUEST_TIMEOUT_MS || DEFAULT_AI_REQUEST_TIMEOUT_MS;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return DEFAULT_AI_REQUEST_TIMEOUT_MS;
  return Math.max(5_000, Math.floor(value));
}

function inferAiPurpose(aiSetup, context) {
  if (context && typeof context.aiPurpose === 'string' && context.aiPurpose.trim()) {
    return context.aiPurpose.trim();
  }
  if (aiSetup && typeof aiSetup.purpose === 'string' && aiSetup.purpose.trim()) {
    return aiSetup.purpose.trim();
  }

  const route = typeof context?.endpoint === 'string' ? context.endpoint.toLowerCase() : '';
  if (route.includes('/investor/risk-profile')) return 'risk_profile';
  if (route.includes('/portfolio/insights')) return 'diagnosis';
  if (route.includes('/portfolio/interest-rates-check')) return 'interest_rates_check';
  if (route.includes('/portfolio/rebalance/constrained-alternative')) return 'rebalance_constrained';
  if (route.includes('/portfolio/rebalance/suggest')) return 'rebalance_suggest';
  if (route.includes('/portfolio/chat')) return 'portfolio_chat';
  if (route === '/api/v1/portfolio' || route.endsWith('/portfolio')) return 'create_portfolio';
  return null;
}

function normalizeChatGptSetup(aiSetup, context = {}) {
  const setup = aiSetup && typeof aiSetup === 'object' ? { ...aiSetup } : {};
  const purpose = inferAiPurpose(setup, context);
  const mappedModel = purpose ? AI_MODEL_BY_PURPOSE[purpose] : null;
  return {
    ...setup,
    engine: 'chatgpt',
    ...(purpose ? { purpose } : {}),
    model: mappedModel || DEFAULT_OPENAI_MODEL,
  };
}

class AIService {
  constructor() {
    if (AIService.instance) {
      return AIService.instance;
    }

    this.openAiKey = process.env.OPENAI_API_KEY;

    if (!this.openAiKey) {
      throw new Error('OPENAI_API_KEY must be defined in the environment.');
    }

    AIService.instance = this;
    return this;
  }

  static extractOpenAIText(payload) {
    if (!payload || typeof payload !== 'object') return null;

    if (typeof payload.output_text === 'string' && payload.output_text.trim()) {
      return payload.output_text.trim();
    }

    const output = Array.isArray(payload.output) ? payload.output : [];
    for (const item of output) {
      const content = Array.isArray(item?.content) ? item.content : [];
      for (const part of content) {
        if (typeof part?.text === 'string' && part.text.trim()) {
          return part.text.trim();
        }
      }
    }

    return null;
  }

  static getRequiredModels() {
    return [...new Set([DEFAULT_OPENAI_MODEL, ...Object.values(AI_MODEL_BY_PURPOSE)])];
  }

  static resolveModel(aiSetup, context = {}) {
    return normalizeChatGptSetup(aiSetup, context).model;
  }

  async callChatGPT(model, prompt, content, options = {}) {
    const timeoutMs = getAiRequestTimeoutMs(options.timeoutMs);
    const textFormat = options.textFormat && typeof options.textFormat === 'object' ? options.textFormat : null;
    const tools = Array.isArray(options.tools) ? options.tools : null;
    try {
      const response = await axios.post(
        'https://api.openai.com/v1/responses',
        {
          model,
          reasoning: { effort: 'medium' },
          input: [
            { role: 'system', content: content || 'Sei un esperto di analisi finanziaria.' },
            { role: 'user', content: prompt },
          ],
          ...(textFormat ? { text: { format: textFormat } } : {}),
          ...(tools ? { tools } : {}),
        },
        {
          timeout: timeoutMs,
          headers: {
            Authorization: `Bearer ${this.openAiKey}`,
            'Content-Type': 'application/json',
          },
        }
      );

      const text = AIService.extractOpenAIText(response.data);
      if (!text) {
        throw new Error('Risposta OpenAI senza testo utile');
      }

      return text;
    } catch (error) {
      const upstream = error.response?.data;
      const wrapped = new Error('Errore durante la chiamata API OpenAI');
      wrapped.provider = 'openai';
      wrapped.status = error.response?.status || null;
      wrapped.providerCode = upstream?.error?.code || null;
      wrapped.providerType = upstream?.error?.type || null;
      wrapped.providerMessage = upstream?.error?.message || error.message || null;
      wrapped.code = error.code || null;
      wrapped.isTimeout =
        error.isTimeout === true ||
        error.code === 'ECONNABORTED' ||
        error.code === 'ETIMEDOUT' ||
        /timeout|timed out|aborted/i.test(String(error.message || ''));
      wrapped.timeoutMs = error.timeoutMs || timeoutMs;
      throw wrapped;
    }
  }

  async extractTextFromVisualPortfolio(files, options = {}) {
    return extractPortfolioTextFromVisualFiles({
      files: Array.isArray(files) ? files : [files],
      openAiKey: this.openAiKey,
      timeoutMs: getAiRequestTimeoutMs(options.timeoutMs),
      model: options.model || 'gpt-5.6-terra',
      extractResponseText: AIService.extractOpenAIText,
    });
  }

  async extractTextFromScannedPdf(file, options = {}) {
    return this.extractTextFromVisualPortfolio([file], options);
  }

  async invokeAI(aiSetup, prompt, content, options = {}) {
    const requestContext = getE2ERequestContext();
    const normalizedAiSetup = normalizeChatGptSetup(aiSetup, requestContext);

    const startedAt = new Date();
    try {
      const result = await this.callChatGPT(normalizedAiSetup.model, prompt, content, options);
      const finishedAt = new Date();

      await recordE2EAiInvocation({
        aiSetup: normalizedAiSetup,
        success: true,
        startedAt,
        finishedAt,
      });
      await recordPortfolioAuditAiInvocation({
        context: requestContext.portfolioAuditContext,
        aiSetup: normalizedAiSetup,
        prompt,
        system: content,
        response: result,
        startedAt,
        finishedAt,
      });
      return result;
    } catch (error) {
      const finishedAt = new Date();
      await recordE2EAiInvocation({
        aiSetup: normalizedAiSetup,
        success: false,
        error,
        startedAt,
        finishedAt,
      });
      await recordPortfolioAuditAiInvocation({
        context: requestContext.portfolioAuditContext,
        aiSetup: normalizedAiSetup,
        prompt,
        system: content,
        error,
        startedAt,
        finishedAt,
      });
      throw error;
    }
  }

  static getInstance() {
    if (!AIService.instance) {
      AIService.instance = new AIService();
    }
    return AIService.instance;
  }
}

module.exports = AIService;
