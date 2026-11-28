const { logPortfolioAiEvent, sanitizeErrorMessage } = require('./portfolioAiLogger');

describe('portfolio AI log safety', () => {
  const originalEnv = process.env;
  let logger;

  beforeEach(() => {
    process.env = { ...originalEnv };
    logger = { info: jest.fn() };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  test.each([
    ['production', undefined],
    ['development', undefined],
    ['production', 'true'],
  ])('blocks details in %s with flag %s', (nodeEnv, flag) => {
    process.env.NODE_ENV = nodeEnv;
    if (flag === undefined) delete process.env.PORTFOLIO_AI_DEBUG_LOGS;
    else process.env.PORTFOLIO_AI_DEBUG_LOGS = flag;

    logPortfolioAiEvent(
      logger,
      {
        traceId: 'trace-1',
        flow: 'portfolio_create',
        provider: 'openai',
        status: 'completed',
        holdingsCount: 2,
        email: 'private@example.com',
        body: { capital: 100000 },
      },
      { prompt: 'SECRET_PROMPT', response: 'SECRET_RESPONSE', holdings: ['SECRET_HOLDING'] }
    );

    const output = JSON.stringify(logger.info.mock.calls);
    expect(output).toContain('trace-1');
    expect(output).toContain('holdingsCount');
    expect(output).not.toContain('SECRET_PROMPT');
    expect(output).not.toContain('SECRET_RESPONSE');
    expect(output).not.toContain('SECRET_HOLDING');
    expect(output).not.toContain('private@example.com');
    expect(output).not.toContain('100000');
  });

  test('allows details only in development with explicit flag', () => {
    process.env.NODE_ENV = 'development';
    process.env.PORTFOLIO_AI_DEBUG_LOGS = 'true';
    logPortfolioAiEvent(
      logger,
      { traceId: 'trace-2', flow: 'portfolio_import' },
      {
        prompt: 'DEBUG_PROMPT Authorization: Bearer debug-secret',
        response: 'DEBUG_RESPONSE',
      }
    );
    expect(JSON.stringify(logger.info.mock.calls)).toContain('DEBUG_PROMPT');
    expect(JSON.stringify(logger.info.mock.calls)).toContain('DEBUG_RESPONSE');
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain('debug-secret');
  });

  test('sanitizes provider error messages and never logs error objects', () => {
    const message = sanitizeErrorMessage(
      'Authorization: Bearer secret-token api_key=secret-key password=hunter2 request failed'
    );
    logPortfolioAiEvent(logger, {
      traceId: 'trace-3',
      flow: 'portfolio_import',
      status: 503,
      errorCode: 'AI_PROVIDER_UNAVAILABLE',
      errorType: 'AxiosError',
      retryCount: 2,
      message,
      config: { headers: { Authorization: 'Bearer secret-token' }, data: { holdings: ['private'] } },
    });
    const output = JSON.stringify(logger.info.mock.calls);
    expect(output).toContain('AI_PROVIDER_UNAVAILABLE');
    expect(output).not.toContain('secret-token');
    expect(output).not.toContain('secret-key');
    expect(output).not.toContain('hunter2');
    expect(output).not.toContain('headers');
    expect(output).not.toContain('holdings');
  });
});
