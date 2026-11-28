/* eslint-disable security/detect-non-literal-fs-filename */
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  completePortfolioAudit,
  createPortfolioAuditContext,
  initializePortfolioAudit,
  recordPortfolioAuditAiInvocation,
  writePersistedPortfolioAudit,
  writePortfolioAuditWholeShareAllocation,
  writePortfolioAuditJson,
} = require('./portfolioAuditExport');

describe('portfolio audit export', () => {
  const previousEnabled = process.env.PORTFOLIO_AUDIT_EXPORTS;
  const previousDirectory = process.env.PORTFOLIO_AUDIT_DIR;
  let temporaryDirectory;

  beforeEach(() => {
    temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'portfolio-audit-test-'));
    process.env.PORTFOLIO_AUDIT_DIR = temporaryDirectory;
    process.env.PORTFOLIO_AUDIT_EXPORTS = 'true';
  });

  afterEach(() => {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
    if (previousEnabled === undefined) delete process.env.PORTFOLIO_AUDIT_EXPORTS;
    else process.env.PORTFOLIO_AUDIT_EXPORTS = previousEnabled;
    if (previousDirectory === undefined) delete process.env.PORTFOLIO_AUDIT_DIR;
    else process.env.PORTFOLIO_AUDIT_DIR = previousDirectory;
  });

  it('is disabled unless the explicit flag is true', () => {
    delete process.env.PORTFOLIO_AUDIT_EXPORTS;
    expect(
      createPortfolioAuditContext({ flow: 'portfolio_create', traceId: 'trace-disabled', userEmail: 'user@test.it' })
    ).toBeNull();
  });

  it('writes searchable full domain data while redacting credentials and tokens', async () => {
    const context = createPortfolioAuditContext({
      flow: 'portfolio_create',
      traceId: 'trace-123',
      userEmail: 'family@example.com',
    });

    await initializePortfolioAudit(context, { policyMode: 'enabled' });
    await writePortfolioAuditJson(context, 'input.json', {
      portfolioInput: {
        objective: 'growth',
        amount: 25000,
        plannedWithdrawals: [{ amount: 2000, date: '2028-06-01' }],
      },
      Authorization: 'Bearer audit-secret-token',
      apiKey: 'sk-super-secret-key-value',
      applyToken: 'apply-secret',
      signature: 'signed-review',
      connectionString: 'mongodb://user:pass@host/database',
    });
    await recordPortfolioAuditAiInvocation({
      context,
      aiSetup: { engine: 'chatgpt', model: 'gpt-5.6-terra', purpose: 'create_portfolio' },
      prompt: 'EXACT PROMPT WITH UNIVERSE',
      system: 'EXACT SYSTEM',
      response: '{"holdings":[{"isin":"IE00TEST","weight":100}]}',
      startedAt: new Date('2026-07-14T10:00:00.000Z'),
      finishedAt: new Date('2026-07-14T10:00:02.500Z'),
    });
    await completePortfolioAudit(context, { status: 'completed', httpStatus: 200, portfolioId: 'portfolio-1' });

    const meta = JSON.parse(fs.readFileSync(path.join(context.directory, 'meta.json'), 'utf8'));
    const input = fs.readFileSync(path.join(context.directory, 'input.json'), 'utf8');
    const aiMeta = JSON.parse(fs.readFileSync(path.join(context.directory, 'ai-attempt-01-meta.json'), 'utf8'));

    expect(meta.userEmail).toBe('family@example.com');
    expect(input).toContain('plannedWithdrawals');
    expect(input).toContain('25000');
    expect(input).toContain('[REDACTED]');
    expect(input).not.toContain('audit-secret-token');
    expect(input).not.toContain('sk-super-secret-key-value');
    expect(input).not.toContain('apply-secret');
    expect(input).not.toContain('signed-review');
    expect(input).not.toContain('mongodb://');
    expect(fs.readFileSync(path.join(context.directory, 'prompt-01.txt'), 'utf8')).toBe('EXACT PROMPT WITH UNIVERSE');
    expect(fs.readFileSync(path.join(context.directory, 'system-01.txt'), 'utf8')).toBe('EXACT SYSTEM');
    expect(fs.readFileSync(path.join(context.directory, 'response-01.txt'), 'utf8')).toContain('IE00TEST');
    expect(aiMeta).toEqual(
      expect.objectContaining({
        attempt: 1,
        purpose: 'create_portfolio',
        model: 'gpt-5.6-terra',
        latencyMs: 2500,
        status: 'completed',
      })
    );
  });

  it('keeps every AI attempt in a separate set of files', async () => {
    const context = createPortfolioAuditContext({
      flow: 'portfolio_rebalance_suggest',
      traceId: 'trace-retry',
      userEmail: 'family@example.com',
    });

    await recordPortfolioAuditAiInvocation({ context, prompt: 'first', system: 'system', response: 'invalid' });
    await recordPortfolioAuditAiInvocation({ context, prompt: 'retry', system: 'system', response: 'valid' });

    expect(fs.readFileSync(path.join(context.directory, 'prompt-01.txt'), 'utf8')).toBe('first');
    expect(fs.readFileSync(path.join(context.directory, 'response-01.txt'), 'utf8')).toBe('invalid');
    expect(fs.readFileSync(path.join(context.directory, 'prompt-02.txt'), 'utf8')).toBe('retry');
    expect(fs.readFileSync(path.join(context.directory, 'response-02.txt'), 'utf8')).toBe('valid');
  });

  it('writes target and whole-share purchasable weights without presenting them as executed trades', async () => {
    const context = createPortfolioAuditContext({
      flow: 'portfolio_create',
      traceId: 'trace-whole-share',
      userEmail: 'family@example.com',
    });

    await writePortfolioAuditWholeShareAllocation(
      context,
      {
        holdings: [
          {
            isin: 'IE00TEST',
            symbol: 'TEST.XETRA',
            weight: 70,
            qty: 6,
            calc: {
              baseCcy: 'EUR',
              priceCcy: 'USD',
              targetBase: 700,
              qty: 6,
              price: 110,
              fxRate: 1.1,
            },
          },
        ],
      },
      { capitalBase: 1000, baseCurrency: 'EUR' }
    );

    const summary = JSON.parse(fs.readFileSync(path.join(context.directory, 'whole-share-allocation.json'), 'utf8'));

    expect(summary.interpretation).toBe('planned_whole_share_allocation_not_execution_record');
    expect(summary.baseCurrency).toBe('EUR');
    expect(summary.holdings[0]).toEqual(
      expect.objectContaining({
        targetWeightPct: 70,
        purchasableWeightPct: 60,
        weightDeltaPct: -10,
        targetAmountBase: 700,
        purchasableAmountBase: 600,
        roundingResidualBase: 100,
      })
    );
    expect(summary.totals).toEqual(
      expect.objectContaining({
        targetAmountBase: 700,
        purchasableAmountBase: 600,
        roundingResidualBase: 100,
        purchasableWeightPct: 60,
      })
    );
  });

  it('does not fail the portfolio flow when reading the persisted document fails', async () => {
    const warning = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const context = createPortfolioAuditContext({
      flow: 'portfolio_create',
      traceId: 'trace-db-failure',
      userEmail: 'family@example.com',
    });
    const db = {
      collection: () => ({
        findOne: async () => {
          const error = new Error('database unavailable');
          error.code = 'E_DB';
          throw error;
        },
      }),
    };

    await expect(writePersistedPortfolioAudit(context, db, { _id: 'portfolio-1' })).resolves.toBe(false);
    expect(warning).toHaveBeenCalledWith('portfolio_audit_write_failed', expect.stringContaining('"errorCode":"E_DB"'));
  });
});
