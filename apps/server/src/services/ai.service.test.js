/* eslint-disable security/detect-non-literal-fs-filename */
jest.mock('axios', () => ({
  post: jest.fn(),
}));
jest.mock('../utils/e2eAiAudit', () => ({
  recordE2EAiInvocation: jest.fn(async () => {}),
}));

const fs = require('fs');

const os = require('os');

const path = require('path');

const axios = require('axios');

const { mergeE2ERequestContext } = require('../utils/e2eRequestContext');

const { createPortfolioAuditContext } = require('../utils/portfolioAuditExport');

const AIService = require('./ai.service');

describe('AI model routing by portfolio purpose', () => {
  const previousOpenAiKey = process.env.OPENAI_API_KEY;
  beforeAll(() => {
    process.env.OPENAI_API_KEY = 'test-openai-key';
  });
  afterAll(() => {
    if (previousOpenAiKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousOpenAiKey;
  });
  beforeEach(() => {
    AIService.instance = null;
    axios.post.mockResolvedValue({
      data: {
        output_text: 'ok',
      },
    });
  });
  test('exposes the same resolved model used by runtime routing', () => {
    expect(AIService.resolveModel(undefined, { aiPurpose: 'import_improved' })).toBe('gpt-5.6-terra');
    expect(AIService.resolveModel(undefined, {})).toBe('gpt-5-mini');
  });
  test.each([
    ['create_portfolio', 'gpt-5.6-terra'],
    ['import_improved', 'gpt-5.6-terra'],
    ['guided_adapt', 'gpt-5.6-terra'],
    ['rebalance_constrained', 'gpt-5.6-terra'],
    ['rebalance_suggest', 'gpt-5.6-terra'],
    ['diagnosis', 'gpt-5.6-terra'],
    ['macro_report', 'gpt-5.6-terra'],
    ['risk_profile', 'gpt-5-mini'],
    ['interest_rates_check', 'gpt-5-mini'],
    ['portfolio_chat', 'gpt-5-mini'],
  ])('routes %s to %s with medium reasoning', async (purpose, expectedModel) => {
    await mergeE2ERequestContext(
      {
        aiPurpose: purpose,
      },
      () => AIService.getInstance().invokeAI(undefined, 'test prompt', 'test system')
    );
    expect(axios.post).toHaveBeenCalledWith(
      'https://api.openai.com/v1/responses',
      expect.objectContaining({
        model: expectedModel,
        reasoning: {
          effort: 'medium',
        },
      }),
      expect.any(Object)
    );
  });
  test('ignores a legacy global override and preserves purpose-specific routing', async () => {
    const previous = process.env.UNMATT_AI_MODEL;
    process.env.UNMATT_AI_MODEL = 'gpt-5-mini';
    try {
      await AIService.getInstance().invokeAI({ purpose: 'create_portfolio' }, 'test prompt', 'test system');
      expect(axios.post.mock.calls[0][1].model).toBe('gpt-5.6-terra');
      expect(AIService.resolveModel({ purpose: 'risk_profile' })).toBe('gpt-5-mini');
      expect(AIService.getRequiredModels().sort()).toEqual(['gpt-5-mini', 'gpt-5.6-terra'].sort());
    } finally {
      if (previous === undefined) delete process.env.UNMATT_AI_MODEL;
      else process.env.UNMATT_AI_MODEL = previous;
    }
  });
  test('keeps gpt-5-mini as the default when no purpose is known', async () => {
    await AIService.getInstance().invokeAI(undefined, 'test prompt', 'test system');
    expect(axios.post).toHaveBeenCalledWith(
      'https://api.openai.com/v1/responses',
      expect.objectContaining({
        model: 'gpt-5-mini',
      }),
      expect.any(Object)
    );
  });
  test('passes a structured output schema only when explicitly requested', async () => {
    const textFormat = {
      type: 'json_schema',
      name: 'macro_report',
      strict: true,
      schema: {
        type: 'object',
        additionalProperties: false,
        required: [],
        properties: {},
      },
    };
    await AIService.getInstance().invokeAI(
      {
        purpose: 'macro_report',
      },
      'test prompt',
      'test system',
      {
        textFormat,
      }
    );
    expect(axios.post).toHaveBeenCalledWith(
      'https://api.openai.com/v1/responses',
      expect.objectContaining({
        text: {
          format: textFormat,
        },
      }),
      expect.any(Object)
    );
  });
  test('sends scanned PDFs as non-stored high-detail file inputs', async () => {
    axios.post.mockResolvedValue({
      data: {
        output_text: JSON.stringify({
          positions: [
            {
              section: 'Certificati',
              name: 'Certificate',
              isin: 'IE00 B5ZW 6Z28',
              amount: '13.800,00',
              currency: 'EUR',
            },
          ],
        }),
      },
    });
    const result = await AIService.getInstance().extractTextFromScannedPdf({
      originalname: 'bank-report.pdf',
      buffer: Buffer.from('test-pdf'),
    });
    expect(result).toBe(
      'Tipologia;Nome;ISIN;Controvalore;Valuta\n"Certificati";"Certificate";"IE00B5ZW6Z28";"13.800,00";"EUR"'
    );
    expect(axios.post).toHaveBeenCalledWith(
      'https://api.openai.com/v1/responses',
      expect.objectContaining({
        model: 'gpt-5.6-terra',
        store: false,
        reasoning: {
          effort: 'low',
        },
        text: {
          format: expect.objectContaining({
            type: 'json_schema',
            strict: true,
          }),
        },
        input: [
          expect.objectContaining({
            content: expect.arrayContaining([
              expect.objectContaining({
                type: 'input_file',
                filename: 'bank-report.pdf',
                detail: 'high',
                file_data: expect.stringMatching(/^data:application\/pdf;base64,/),
              }),
            ]),
          }),
        ],
      }),
      expect.any(Object)
    );
  });
  test('exports the exact prompt and AI text when a portfolio audit context is active', async () => {
    const previousEnabled = process.env.PORTFOLIO_AUDIT_EXPORTS;
    const previousDirectory = process.env.PORTFOLIO_AUDIT_DIR;
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'portfolio-ai-audit-test-'));
    process.env.PORTFOLIO_AUDIT_EXPORTS = 'true';
    process.env.PORTFOLIO_AUDIT_DIR = directory;
    axios.post.mockResolvedValue({
      data: {
        output_text: 'exact AI response',
      },
    });

    try {
      const portfolioAuditContext = createPortfolioAuditContext({
        flow: 'portfolio_create',
        traceId: 'ai-service-audit',
        userEmail: 'family@example.com',
      });
      await mergeE2ERequestContext(
        {
          aiPurpose: 'create_portfolio',
          portfolioAuditContext,
        },
        () => AIService.getInstance().invokeAI(undefined, 'exact portfolio prompt', 'exact system prompt')
      );
      expect(fs.readFileSync(path.join(portfolioAuditContext.directory, 'prompt-01.txt'), 'utf8')).toBe(
        'exact portfolio prompt'
      );
      expect(fs.readFileSync(path.join(portfolioAuditContext.directory, 'system-01.txt'), 'utf8')).toBe(
        'exact system prompt'
      );
      expect(fs.readFileSync(path.join(portfolioAuditContext.directory, 'response-01.txt'), 'utf8')).toBe(
        'exact AI response'
      );
    } finally {
      fs.rmSync(directory, {
        recursive: true,
        force: true,
      });
      if (previousEnabled === undefined) delete process.env.PORTFOLIO_AUDIT_EXPORTS;
      else process.env.PORTFOLIO_AUDIT_EXPORTS = previousEnabled;
      if (previousDirectory === undefined) delete process.env.PORTFOLIO_AUDIT_DIR;
      else process.env.PORTFOLIO_AUDIT_DIR = previousDirectory;
    }
  });
});
