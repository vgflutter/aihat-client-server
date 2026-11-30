const express = require('express');

const request = require('supertest');

function validAnswers(overrides = {}) {
  return {
    incomeStability: 'stable',
    emergencyReserve: 'over_12_months',
    financialCommitments: 'low',
    lossImpact: 'limited',
    forcedSaleRisk: 'unlikely',
    investmentExperienceYears: 'over_seven_years',
    instrumentExperience: ['complex_high_risk_products'],
    decisionFrequency: 'over_ten',
    marketRiskUnderstanding: 'can_fluctuate_no_guarantee',
    maxTemporaryLoss: 'loss_40',
    reactionToLoss: 'buy_more',
    volatilityComfort: 'high',
    downturnPatience: 'over_five_years',
    financialBaseCurrency: 'CHF',
    ...overrides,
  };
}

const FORBIDDEN_PORTFOLIO_PROMPT_TEXT =
  /eligibleInstrumentFamilies|restrictedInstrumentFamilies|famiglie ammissibili|famiglie restritte/i;
const FORBIDDEN_HIGH_VOLATILITY_TEXT = /comfort limitato|bassa tolleranza (emotiva )?alla volatilità/i;
const FORBIDDEN_CONTEXTUAL_EXPERIENCE_TEXT = /esperienza contestuale/i;
const FORBIDDEN_NONE_EXPERIENCE_TEXT = /esperienza (?:dichiarata )?su Nessuno|dichiara esperienza su Nessuno/i;
const FORBIDDEN_SELECTED_INSTRUMENTS_TEXT = /strumenti selezionati|prodotti selezionati/i;
const FORBIDDEN_DOWNTURN_HORIZON_TEXT =
  /orizzonte di investimento|orizzonte temporale|durata dell[’']investimento|capitale investito per oltre 5 anni/i;

function createFakeDb({ riskProfileUpdateOne, healthDeleteMany, healthDocuments = [] } = {}) {
  const storedHealthDocuments = healthDocuments.map((doc) => ({ ...doc }));
  const collections = {
    users: {
      findOne: jest.fn(async () => ({
        preferences: {
          contentLocale: 'it',
        },
      })),
    },
    risk_profiles: {
      findOne: jest.fn(async () => null),
      updateOne:
        riskProfileUpdateOne ||
        jest.fn(async () => ({
          matchedCount: 0,
          modifiedCount: 0,
          upsertedCount: 1,
        })),
    },
    portfolio_health_checks: {
      deleteMany:
        healthDeleteMany ||
        jest.fn(async (filter) => {
          const retained = storedHealthDocuments.filter((doc) => doc.userEmail !== filter.userEmail);
          const deletedCount = storedHealthDocuments.length - retained.length;
          storedHealthDocuments.splice(0, storedHealthDocuments.length, ...retained);
          return {
            acknowledged: true,
            deletedCount,
          };
        }),
    },
  };
  return {
    collections,
    healthDocuments: storedHealthDocuments,

    collection(name) {
      const collection = collections[name];
      if (!collection) throw new Error(`Unexpected collection ${name}`);
      return collection;
    },
  };
}

function createInvestorApp({ invokeAI, db: providedDb, logger: providedLogger } = {}) {
  jest.resetModules();
  const invokeAIMock =
    invokeAI ||
    jest.fn(async () =>
      JSON.stringify({
        profileSummary: 'Profilo sintetico generato.',
        portfolioPromptText: 'Testo per prompt portafoglio generato.',
        error: null,
      })
    );
  jest.doMock('../../middlewares/requireInternalJwt', () => (req, _res, next) => {
    req.auth = {
      email: ' User@Example.COM ',
    };
    next();
  });
  jest.doMock('../../services/ai.service', () => ({
    getInstance: jest.fn(() => ({
      invokeAI: invokeAIMock,
    })),
  }));
  const loggerMock = providedLogger || {
    error: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
  };
  jest.doMock('../../config/logger', () => loggerMock);

  // The route must be loaded after the per-test mocks above are installed.
  // eslint-disable-next-line global-require
  const investorRoute = require('./investor.route');

  const app = express();
  const db = providedDb || createFakeDb();
  app.use(express.json());
  app.locals.db = db;
  app.use('/api/v1/investor', investorRoute);
  return {
    app,
    db,
    invokeAI: invokeAIMock,
    logger: loggerMock,
  };
}

function createStatefulRiskHealthDb({ healthDocuments = [] } = {}) {
  const state = {
    riskProfile: {
      email: 'user@example.com',
      updatedAt: new Date('2025-12-01T00:00:00.000Z'),
      result: {
        profile: expect.objectContaining({
          code: 'aggressive',
          label: 'Aggressivo',
        }),
      },
    },
    healthDocuments: healthDocuments.map((doc) => ({ ...doc })),
  };
  const collections = {
    users: {
      findOne: jest.fn(async () => ({
        preferences: {
          contentLocale: 'it',
        },
      })),
    },
    risk_profiles: {
      findOne: jest.fn(async (filter) => (filter.email === state.riskProfile.email ? state.riskProfile : null)),
      updateOne: jest.fn(async (filter, update) => {
        state.riskProfile = {
          ...state.riskProfile,
          ...update.$set,
          email: filter.email,
          createdAt: state.riskProfile.createdAt || update.$setOnInsert?.createdAt,
        };
        return {
          acknowledged: true,
          matchedCount: 1,
          modifiedCount: 1,
        };
      }),
    },
    portfolio_health_checks: {
      createIndex: jest.fn().mockResolvedValue('index'),
      deleteMany: jest.fn(async (filter) => {
        const retained = state.healthDocuments.filter((doc) => doc.userEmail !== filter.userEmail);
        const deletedCount = state.healthDocuments.length - retained.length;
        state.healthDocuments.splice(0, state.healthDocuments.length, ...retained);
        return {
          acknowledged: true,
          deletedCount,
        };
      }),
      findOne: jest.fn(async (filter) => {
        return (
          state.healthDocuments.find(
            (doc) =>
              doc.userEmail === filter.userEmail && doc.portfolioId === filter.portfolioId && doc.version === filter.version
          ) || null
        );
      }),
      replaceOne: jest.fn(async (filter, snapshot) => {
        const index = state.healthDocuments.findIndex(
          (doc) =>
            doc.userEmail === filter.userEmail && doc.portfolioId === filter.portfolioId && doc.version === filter.version
        );
        if (index >= 0) state.healthDocuments[index] = snapshot;
        else state.healthDocuments.push(snapshot);
        return {
          acknowledged: true,
          matchedCount: index >= 0 ? 1 : 0,
          upsertedCount: index >= 0 ? 0 : 1,
        };
      }),
    },
  };
  return {
    collections,
    state,

    collection(name) {
      const collection = collections[name];
      if (!collection) throw new Error(`Unexpected collection ${name}`);
      return collection;
    },
  };
}

describe('investor risk profile route', () => {
  afterEach(() => {
    jest.resetModules();
    jest.dontMock('../../middlewares/requireInternalJwt');
    jest.dontMock('../../services/ai.service');
    jest.dontMock('../../config/logger');
  });
  it('saves risk_profiles with email and deterministic fields', async () => {
    const { app, db, invokeAI } = createInvestorApp();
    const answers = validAnswers();
    const response = await request(app).post('/api/v1/investor/risk-profile').send({
      answers,
    });
    expect(response.status).toBe(200);
    expect(response.body.result).toEqual(
      expect.objectContaining({
        description_en: 'Profilo sintetico generato.',
        profileSummary: 'Profilo sintetico generato.',
        portfolioPromptText: 'Testo per prompt portafoglio generato.',
        profile: expect.objectContaining({
          code: 'aggressive',
          label: 'Aggressivo',
        }),
      })
    );
    expect(response.body.result).not.toHaveProperty('warnings');
    expect(response.body.result).not.toHaveProperty('eligibleInstrumentFamilies');
    expect(response.body.result).not.toHaveProperty('restrictedInstrumentFamilies');
    expect(response.body.result.portfolioPromptText).not.toMatch(FORBIDDEN_PORTFOLIO_PROMPT_TEXT);
    expect(invokeAI).toHaveBeenCalledTimes(1);
    const [, prompt] = invokeAI.mock.calls[0];
    expect(prompt).not.toMatch(FORBIDDEN_PORTFOLIO_PROMPT_TEXT);
    expect(db.collections.risk_profiles.updateOne).toHaveBeenCalledTimes(1);
    expect(db.collections.portfolio_health_checks.deleteMany).toHaveBeenCalledWith({
      userEmail: 'user@example.com',
    });
    const [filter, update, options] = db.collections.risk_profiles.updateOne.mock.calls[0];
    expect(filter).toEqual({
      email: 'user@example.com',
    });
    expect(options).toEqual({
      upsert: true,
    });
    expect(update.$set.email).toBe('user@example.com');
    expect(update.$set.userEmail).toBeUndefined();
    expect(update.$set.profileInput).toBeUndefined();
    expect(update.$set).not.toHaveProperty('profileInput');
    expect(update.$set.answers.instrumentExperience).toEqual(
      expect.objectContaining({
        answerIds: ['complex_high_risk_products'],
        labels: ['Prodotti complessi o ad alta volatilità'],
        score: 25,
        maxComplexityRank: 7,
      })
    );
    expect(update.$set.scores.finalScore).toBe(100);
    expect(update.$set.result.description_en).toBe('Profilo sintetico generato.');
    expect(update.$set.result).not.toHaveProperty('warnings');
    expect(update.$set.result).not.toHaveProperty('eligibleInstrumentFamilies');
    expect(update.$set.result).not.toHaveProperty('restrictedInstrumentFamilies');
    expect(update.$set.result).not.toHaveProperty('isActive');
    expect(update.$set.result).not.toHaveProperty('version');
    expect(update.$set.result).not.toHaveProperty('questionnaireVersion');
    expect(update.$set.result.portfolioPromptText).not.toMatch(FORBIDDEN_PORTFOLIO_PROMPT_TEXT);
    expect(update.$setOnInsert.createdAt).toBeInstanceOf(Date);
  });
  it('invalidates every health check for only the authenticated user after saving the profile', async () => {
    const db = createFakeDb({
      healthDocuments: [
        {
          userEmail: 'user@example.com',
          portfolioId: 'portfolio-a',
        },
        {
          userEmail: 'user@example.com',
          portfolioId: 'portfolio-b',
        },
        {
          userEmail: 'other@example.com',
          portfolioId: 'portfolio-c',
        },
      ],
    });
    const { app } = createInvestorApp({
      db,
    });
    const response = await request(app).post('/api/v1/investor/risk-profile').send({
      answers: validAnswers(),
    });
    expect(response.status).toBe(200);
    expect(db.collections.portfolio_health_checks.deleteMany).toHaveBeenCalledWith({
      userEmail: 'user@example.com',
    });
    expect(db.healthDocuments).toEqual([
      {
        userEmail: 'other@example.com',
        portfolioId: 'portfolio-c',
      },
    ]);
    expect(db.collections.risk_profiles.updateOne.mock.invocationCallOrder[0]).toBeLessThan(
      db.collections.portfolio_health_checks.deleteMany.mock.invocationCallOrder[0]
    );
  });
  it('does not invalidate health checks when saving the profile fails', async () => {
    const riskProfileUpdateOne = jest.fn().mockRejectedValue(new Error('Risk profile write failed'));
    const db = createFakeDb({
      riskProfileUpdateOne,
    });
    const { app } = createInvestorApp({
      db,
    });
    const response = await request(app).post('/api/v1/investor/risk-profile').send({
      answers: validAnswers(),
    });
    expect(response.status).toBe(500);
    expect(riskProfileUpdateOne).toHaveBeenCalledTimes(1);
    expect(db.collections.portfolio_health_checks.deleteMany).not.toHaveBeenCalled();
  });
  it('keeps a successful profile response and emits only sanitized metadata when invalidation fails', async () => {
    const invalidationError = Object.assign(
      new Error('private-user@example.com Authorization Bearer secret-token holdings=[private]'),
      {
        code: 'MONGO_NETWORK_ERROR',
        name: 'MongoServerSelectionError',
      }
    );
    const healthDeleteMany = jest.fn().mockRejectedValue(invalidationError);
    const oldHealthDocuments = [
      {
        userEmail: 'user@example.com',
        portfolioId: 'portfolio-a',
        version: 'health_check_v4',
      },
    ];
    const db = createFakeDb({
      healthDeleteMany,
      healthDocuments: oldHealthDocuments,
    });
    const { app, invokeAI, logger } = createInvestorApp({
      db,
    });
    const response = await request(app).post('/api/v1/investor/risk-profile').send({
      answers: validAnswers(),
    });
    expect(response.status).toBe(200);
    expect(response.body.result.profile.code).toBe('aggressive');
    expect(db.collections.risk_profiles.updateOne).toHaveBeenCalledTimes(1);
    expect(healthDeleteMany).toHaveBeenCalledWith({
      userEmail: 'user@example.com',
    });
    expect(db.healthDocuments).toEqual(oldHealthDocuments);
    expect(invokeAI).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith('portfolio_health_invalidation_failed %s', expect.any(String));
    const metadata = JSON.parse(logger.warn.mock.calls[0][1]);
    expect(metadata).toEqual({
      flow: 'risk_profile_update',
      status: 'failed',
      errorCode: 'MONGO_NETWORK_ERROR',
      errorType: 'MongoServerSelectionError',
    });
    const logOutput = JSON.stringify(logger.warn.mock.calls);
    expect(logOutput).not.toContain('private-user@example.com');
    expect(logOutput).not.toContain('secret-token');
    expect(logOutput).not.toContain('holdings');
    expect(logOutput).not.toContain('answers');
    expect(logOutput).not.toContain('stack');
  });
  it('recalculates and persists health_check_v4 with the newly saved profile after invalidation', async () => {
    const portfolioId = 'portfolio-after-risk-update';
    const portfolioFingerprint = 'fingerprint-after-risk-update';
    const oldCachedHealth = {
      userEmail: 'user@example.com',
      portfolioId,
      portfolioFingerprint,
      version: 'health_check_v4',
      score: 99,
      status: 'healthy',
      sourceMetrics: {
        investorRisk: 'aggressive',
      },
      nextCheckAt: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
    };
    const db = createStatefulRiskHealthDb({
      healthDocuments: [oldCachedHealth],
    });
    const { app, invokeAI } = createInvestorApp({
      db,
    });
    const updateResponse = await request(app)
      .post('/api/v1/investor/risk-profile')
      .send({
        answers: validAnswers({
          maxTemporaryLoss: 'loss_10',
        }),
      });
    expect(updateResponse.status).toBe(200);
    expect(updateResponse.body.result.profile.code).toBe('aggressive');
    expect(db.state.healthDocuments).toEqual([]);

    // This module must observe the same mocked database used by the route.
    // eslint-disable-next-line global-require
    const { getPortfolioHealthCheck } = require('../../services/portfolioHealth.service');

    const portfolio = {
      _id: portfolioId,
      userEmail: 'user@example.com',
      updatedAt: new Date('2025-12-01T00:00:00.000Z'),
      portfolioInput: {
        baseCurrency: 'EUR',
        riskUsage: 'profile_consistent',
      },
      result: {
        asset_allocation: {
          equities: 80,
          bonds: 10,
          commodities: 0,
          cash: 10,
        },
        holdings: ['AAA', 'BBB', 'CCC', 'DDD', 'EEE'].map((symbol) => ({
          isin: `ISIN-${symbol}`,
          symbol,
          weight: 20,
          m: {
            ccy: 'EUR',
          },
        })),
      },
    };
    const health = await getPortfolioHealthCheck({
      db,
      emailNorm: 'user@example.com',
      doc: portfolio,
      portfolioFingerprint,
    });
    expect(health.fromCache).toBe(false);
    expect(health.version).toBe('health_check_v4');
    expect(health.score).not.toBe(oldCachedHealth.score);
    expect(health.sourceMetrics.investorRisk).toBe('aggressive');
    expect(health.sourceMetrics.portfolioRisk).toBe('aggressive');
    expect(health.drivers).not.toEqual(expect.arrayContaining([expect.objectContaining({ code: 'risk_profile_mismatch' })]));
    expect(db.collections.portfolio_health_checks.findOne).toHaveBeenCalledWith({
      userEmail: 'user@example.com',
      portfolioId,
      version: 'health_check_v4',
    });
    expect(db.collections.risk_profiles.findOne).toHaveBeenCalledWith({
      email: 'user@example.com',
    });
    expect(db.collections.portfolio_health_checks.replaceOne).toHaveBeenCalledWith(
      {
        userEmail: 'user@example.com',
        portfolioId,
        version: 'health_check_v4',
      },
      expect.objectContaining({
        userEmail: 'user@example.com',
        portfolioId,
        version: 'health_check_v4',
        sourceMetrics: expect.objectContaining({ investorRisk: 'aggressive' }),
      }),
      {
        upsert: true,
      }
    );
    expect(invokeAI).toHaveBeenCalledTimes(1);
  });
  it('saves new B2 instrumentExperience shape without product-family or warnings fields', async () => {
    const { app, db } = createInvestorApp();
    const answers = validAnswers({
      instrumentExperience: ['money_market', 'bond_etfs'],
    });
    const response = await request(app).post('/api/v1/investor/risk-profile').send({
      answers,
    });
    expect(response.status).toBe(200);
    const [, update] = db.collections.risk_profiles.updateOne.mock.calls[0];
    expect(update.$set.answers.instrumentExperience).toEqual({
      answerIds: ['money_market', 'bond_etfs'],
      labels: ['Strumenti monetari / ETF money market', 'ETF obbligazionari'],
      score: 11,
      maxComplexityRank: 3,
    });
    expect(update.$set.result).not.toHaveProperty('warnings');
    expect(update.$set.result).not.toHaveProperty('eligibleInstrumentFamilies');
    expect(update.$set.result).not.toHaveProperty('restrictedInstrumentFamilies');
  });
  it('normalizes contextual experience wording for equity ETF experience without changing deterministic fields', async () => {
    const invokeAI = jest.fn(async () =>
      JSON.stringify({
        profileSummary: 'Profilo Aggressivo. Il cliente ha esperienza contestuale in ETF azionari.',
        portfolioPromptText:
          'Profilo massimo consentito: Aggressivo. Il cliente ha esperienza contestuale su ETF azionari, ma la costruzione deve restare coerente con il profilo.',
        error: null,
      })
    );
    const { app, db } = createInvestorApp({
      invokeAI,
    });
    const answers = validAnswers({
      instrumentExperience: ['equity_etfs'],
    });
    const response = await request(app).post('/api/v1/investor/risk-profile').send({
      answers,
    });
    expect(response.status).toBe(200);
    expect(response.body.result.profileSummary).not.toMatch(FORBIDDEN_CONTEXTUAL_EXPERIENCE_TEXT);
    expect(response.body.result.portfolioPromptText).not.toMatch(FORBIDDEN_CONTEXTUAL_EXPERIENCE_TEXT);
    expect(response.body.result.description_en).toBe(response.body.result.profileSummary);
    expect(response.body.result.profileSummary).toContain('esperienza dichiarata su ETF azionari');
    expect(response.body.result.portfolioPromptText).toContain('esperienza dichiarata su ETF azionari');
    expect(response.body.result).toEqual(
      expect.objectContaining({
        profile: expect.objectContaining({
          code: 'aggressive',
          label: 'Aggressivo',
        }),
      })
    );
    const [, prompt] = invokeAI.mock.calls[0];
    expect(prompt).toContain('Never use the Italian phrase "esperienza contestuale".');
    expect(prompt).toContain('esperienza dichiarata su <strumenti>');
    expect(prompt).toContain('il cliente dichiara esperienza su <strumenti>');
    const [, update] = db.collections.risk_profiles.updateOne.mock.calls[0];
    expect(update.$set.profileInput).toBeUndefined();
    expect(update.$set).not.toHaveProperty('profileInput');
    expect(update.$set.answers.instrumentExperience).toEqual({
      answerIds: ['equity_etfs'],
      labels: ['ETF azionari'],
      score: 14,
      maxComplexityRank: 4,
    });
    expect(update.$set.scores).toEqual(
      expect.objectContaining({
        knowledgeScore: 89,
        finalScore: 98,
      })
    );
    expect(update.$set.result.constructionPolicy.limits).toEqual({
      maxEquityPct: 100,
      maxCommoditiesPct: 15,
    });
  });
  it('instructs AI to describe the calculated profile without exposing construction internals', async () => {
    const invokeAI = jest.fn(async () =>
      JSON.stringify({
        profileSummary: 'Profilo Aggressivo: capacità finanziaria e tolleranza sostengono un livello di rischio elevato.',
        portfolioPromptText:
          'Profilo calcolato: Aggressivo. Mantenere una costruzione diversificata, semplice e coerente con i limiti operativi.',
        error: null,
      })
    );
    const { app, db } = createInvestorApp({
      invokeAI,
    });
    const answers = validAnswers({
      financialCommitments: 'high',
      forcedSaleRisk: 'likely',
      marketRiskUnderstanding: 'dont_know',
    });
    const response = await request(app).post('/api/v1/investor/risk-profile').send({
      answers,
    });
    expect(response.status).toBe(200);
    expect(response.body.result.profileSummary).toContain('Profilo Aggressivo:');
    expect(response.body.result.profileSummary).not.toMatch(/\d+\s*(?:\/|su|%)|risk_score|score/i);
    expect(response.body.result.profileSummary).not.toMatch(FORBIDDEN_DOWNTURN_HORIZON_TEXT);
    const [, prompt] = invokeAI.mock.calls[0];
    expect(prompt).toContain('Start with the final profile label from result.profile.label');
    expect(prompt).toContain('Avoid vague wording like "constraints that limit the maximum profile"');
    expect(prompt).toContain('Do not mention guardrail, constructionPolicy');
    expect(prompt).toContain('"label": "Aggressivo"');
    const [, update] = db.collections.risk_profiles.updateOne.mock.calls[0];
    expect(update.$set).not.toHaveProperty('profileInput');
    expect(update.$set.scores).toEqual(
      expect.objectContaining({
        finalScore: 81,
      })
    );
    expect(update.$set.result).toEqual(
      expect.objectContaining({
        profile: expect.objectContaining({
          code: 'aggressive',
          label: 'Aggressivo',
        }),
        constructionPolicy: expect.objectContaining({
          limits: {
            maxEquityPct: 100,
            maxCommoditiesPct: 15,
          },
        }),
      })
    );
    expect(update.$set.result).not.toHaveProperty('warnings');
    expect(update.$set.result).not.toHaveProperty('eligibleInstrumentFamilies');
    expect(update.$set.result).not.toHaveProperty('restrictedInstrumentFamilies');
  });
  it('does not write Nessuno as an instrument when no instrument experience is declared', async () => {
    const invokeAI = jest.fn(async () =>
      JSON.stringify({
        profileSummary: 'Profilo Molto prudente. Il cliente dichiara esperienza su Nessuno.',
        portfolioPromptText:
          'Profilo massimo consentito: Molto prudente. Esperienza dichiarata su Nessuno. Usare aree di esperienza dichiarate solo come contesto.',
        error: null,
      })
    );
    const { app, db } = createInvestorApp({
      invokeAI,
    });
    const answers = validAnswers({
      investmentExperienceYears: 'none',
      instrumentExperience: ['none'],
      maxTemporaryLoss: 'loss_5',
      reactionToLoss: 'sell_all',
      volatilityComfort: 'very_low',
      downturnPatience: 'under_one_year',
    });
    const response = await request(app).post('/api/v1/investor/risk-profile').send({
      answers,
    });
    expect(response.status).toBe(200);
    const combinedText = `${response.body.result.profileSummary}\n${response.body.result.portfolioPromptText}`;
    expect(combinedText).not.toMatch(FORBIDDEN_NONE_EXPERIENCE_TEXT);
    expect(combinedText).not.toMatch(/\bNessuno\b/i);
    expect(combinedText).not.toMatch(/\btali strumenti\b/i);
    expect(response.body.result.profileSummary).toContain(
      'cliente non dichiara esperienza specifica sugli strumenti finanziari'
    );
    expect(response.body.result.portfolioPromptText).toMatch(/nessuna esperienza specifica sugli strumenti finanziari/i);
    expect(response.body.result).toEqual(
      expect.objectContaining({
        profile: expect.objectContaining({
          code: 'balanced',
          label: 'Bilanciato',
        }),
      })
    );
    const [, prompt] = invokeAI.mock.calls[0];
    expect(prompt).toContain('Il cliente non dichiara esperienza specifica sugli strumenti finanziari.');
    expect(prompt).toContain('"hasNoInstrumentExperience": true');
    expect(prompt).toContain('"labels": []');
    expect(prompt).toContain('never use "Nessuno" as an instrument name');
    expect(prompt).toContain('Pazienza dichiarata durante una fase di mercato negativa: Meno di 1 anno.');
    const [, update] = db.collections.risk_profiles.updateOne.mock.calls[0];
    expect(update.$set).not.toHaveProperty('profileInput');
    expect(update.$set.answers.instrumentExperience).toEqual({
      answerIds: ['none'],
      labels: ['Nessuno'],
      score: 0,
      maxComplexityRank: 0,
    });
    expect(update.$set.scores.finalScore).toBe(response.body.result.profile.score);
    expect(update.$set.result.description_en).toBe(update.$set.result.profileSummary);
  });
  it('accepts the observed no-experience negation without treating it as a named instrument', async () => {
    const invokeAI = jest.fn(async () =>
      JSON.stringify({
        profileSummary:
          'Dinamico. Il cliente dichiara esperienza su: Il cliente non dichiara esperienza specifica sugli strumenti finanziari.',
        portfolioPromptText:
          'Il cliente dichiara esperienza su: Il cliente non dichiara esperienza specifica sugli strumenti finanziari — questa informazione è contestuale e non implica che tali strumenti debbano essere utilizzati.',
        error: null,
      })
    );
    const { app, db } = createInvestorApp({ invokeAI });
    const response = await request(app)
      .post('/api/v1/investor/risk-profile')
      .send({
        answers: validAnswers({ instrumentExperience: ['none'] }),
      });
    expect(response.status).toBe(200);
    expect(response.body.result.profileSummary).not.toContain('dichiara esperienza su:');
    expect(response.body.result.portfolioPromptText).toContain(
      'non implica che strumenti finanziari debbano essere utilizzati'
    );
    expect(response.body.result.portfolioPromptText).not.toContain('tali strumenti');
    const [, update] = db.collections.risk_profiles.updateOne.mock.calls[0];
    expect(update.$set.answers.instrumentExperience.answerIds).toEqual(['none']);
    expect(update.$set.result.profile).toEqual(response.body.result.profile);
  });
  it('still rejects an unsupported instrument reference when experience is absent', async () => {
    const { app, db } = createInvestorApp({
      invokeAI: jest.fn(async () =>
        JSON.stringify({
          profileSummary: 'Profilo Bilanciato.',
          portfolioPromptText: 'Il cliente conosce tali strumenti e può utilizzarli.',
          error: null,
        })
      ),
    });
    const response = await request(app)
      .post('/api/v1/investor/risk-profile')
      .send({
        answers: validAnswers({ instrumentExperience: ['none'] }),
      });
    expect(response.status).toBe(500);
    expect(db.collections.risk_profiles.updateOne).not.toHaveBeenCalled();
  });
  it('keeps declared instrument experience and downturn patience as context without ambiguous wording', async () => {
    const invokeAI = jest.fn(async () =>
      JSON.stringify({
        profileSummary:
          'Profilo Aggressivo. Il cliente dichiara esperienza su Azioni singole e ETF obbligazionari, da usare come informazione di contesto. Il suo orizzonte di investimento è oltre 5 anni.',
        portfolioPromptText:
          'Profilo massimo consentito: Aggressivo. Esperienza dichiarata su Azioni singole e ETF obbligazionari; questa informazione non implica che tali strumenti debbano essere usati nel portafoglio. I prodotti selezionati restano successivi; considerare orizzonte temporale e diversificazione.',
        error: null,
      })
    );
    const { app, db } = createInvestorApp({
      invokeAI,
    });
    const answers = validAnswers({
      instrumentExperience: ['single_stocks', 'bond_etfs'],
      downturnPatience: 'over_five_years',
    });
    const response = await request(app).post('/api/v1/investor/risk-profile').send({
      answers,
    });
    expect(response.status).toBe(200);
    expect(response.body.result.profileSummary).not.toMatch(FORBIDDEN_CONTEXTUAL_EXPERIENCE_TEXT);
    expect(response.body.result.portfolioPromptText).not.toMatch(FORBIDDEN_CONTEXTUAL_EXPERIENCE_TEXT);
    expect(response.body.result.profileSummary).not.toMatch(FORBIDDEN_SELECTED_INSTRUMENTS_TEXT);
    expect(response.body.result.portfolioPromptText).not.toMatch(FORBIDDEN_SELECTED_INSTRUMENTS_TEXT);
    expect(response.body.result.profileSummary).not.toMatch(FORBIDDEN_DOWNTURN_HORIZON_TEXT);
    expect(response.body.result.portfolioPromptText).not.toMatch(FORBIDDEN_DOWNTURN_HORIZON_TEXT);
    expect(response.body.result.profileSummary).toContain('pazienza nelle fasi negative');
    expect(response.body.result.portfolioPromptText).toContain('pazienza nelle fasi negative');
    expect(response.body.result.profileSummary.match(/esperienza su Azioni singole e ETF obbligazionari/gi)).toHaveLength(1);
    expect(
      response.body.result.portfolioPromptText.match(/esperienza dichiarata su Azioni singole e ETF obbligazionari/gi)
    ).toHaveLength(1);
    expect(response.body.result.portfolioPromptText).toMatch(/non implica che tali strumenti debbano essere usati/i);
    const [, prompt] = invokeAI.mock.calls[0];
    expect(prompt).toContain('Il cliente dichiara esperienza su Azioni singole e ETF obbligazionari.');
    expect(prompt).toContain('"hasNoInstrumentExperience": false');
    expect(prompt).toContain('Do not repeat the list of declared experience areas more than once');
    expect(prompt).toContain('Pazienza dichiarata durante una fase di mercato negativa: Oltre 5 anni.');
    expect(prompt).toContain('downturnPatience is not investment horizon');
    const [, update] = db.collections.risk_profiles.updateOne.mock.calls[0];
    expect(update.$set).not.toHaveProperty('profileInput');
    expect(update.$set.answers.instrumentExperience).toEqual({
      answerIds: ['single_stocks', 'bond_etfs'],
      labels: ['Azioni singole', 'ETF obbligazionari'],
      score: 17,
      maxComplexityRank: 5,
    });
    expect(update.$set.result).toEqual(
      expect.objectContaining({
        profile: expect.objectContaining({
          code: response.body.result.profile.code,
          label: response.body.result.profile.label,
        }),
      })
    );
  });
  it('passes the correct semantic meaning for volatilityComfort high/Poco', async () => {
    const invokeAI = jest.fn(async () =>
      JSON.stringify({
        profileSummary: 'Profilo Dinamico con buona tolleranza emotiva alla volatilità.',
        portfolioPromptText:
          'La risposta Poco indica che le oscillazioni danno poco fastidio. Mantenere comunque diversificazione e controllo della volatilità.',
        error: null,
      })
    );
    const { app, db } = createInvestorApp({
      invokeAI,
    });
    const response = await request(app)
      .post('/api/v1/investor/risk-profile')
      .send({
        answers: validAnswers({
          volatilityComfort: 'high',
        }),
      });
    expect(response.status).toBe(200);
    const [, prompt] = invokeAI.mock.calls[0];
    expect(prompt).toContain(
      'Il cliente dichiara che le oscillazioni gli danno poco fastidio, quindi mostra buona tolleranza emotiva alla volatilità.'
    );
    expect(prompt).toContain('Never describe it as low comfort or low tolerance.');
    const combinedText = `${response.body.result.profileSummary} ${response.body.result.portfolioPromptText}`;
    expect(combinedText).not.toMatch(FORBIDDEN_HIGH_VOLATILITY_TEXT);
    const [, update] = db.collections.risk_profiles.updateOne.mock.calls[0];
    expect(update.$set.result).not.toHaveProperty('warnings');
  });
  it('treats single-stock experience as context, not portfolio authorization', async () => {
    const invokeAI = jest.fn(async () =>
      JSON.stringify({
        profileSummary:
          'Profilo Prudente. Il cliente dichiara esperienza su azioni singole, ma il profilo resta prudente per i vincoli di rischio.',
        portfolioPromptText:
          'Profilo massimo consentito: Prudente. Il cliente dichiara esperienza su azioni singole, ma questa informazione non implica che debbano essere usate nel portafoglio. Privilegiare strumenti diversificati, semplici e coerenti con il profilo prudente.',
        error: null,
      })
    );
    const { app, db } = createInvestorApp({
      invokeAI,
    });
    const response = await request(app)
      .post('/api/v1/investor/risk-profile')
      .send({
        answers: validAnswers({
          instrumentExperience: ['single_stocks'],
          maxTemporaryLoss: 'loss_10',
        }),
      });
    expect(response.status).toBe(200);
    const [, prompt] = invokeAI.mock.calls[0];
    expect(prompt).toContain(
      'Il cliente dichiara esperienza su Azioni singole. Questa informazione è solo contesto di conoscenza'
    );
    expect(prompt).toContain('Declared instrument experience is not authorization to use those instruments');
    expect(prompt).toContain('Azioni singole');
    expect(response.body.result.profile.code).toBe('aggressive');
    expect(response.body.result.portfolioPromptText).toMatch(/non implica/i);
    expect(response.body.result.portfolioPromptText).toMatch(/strumenti diversificati/i);
    expect(response.body.result.portfolioPromptText).toMatch(/profilo prudente/i);
    const [, update] = db.collections.risk_profiles.updateOne.mock.calls[0];
    expect(update.$set.result).not.toHaveProperty('warnings');
  });
  it('can mention weak market-risk understanding without saving structured warnings', async () => {
    const invokeAI = jest.fn(async () =>
      JSON.stringify({
        profileSummary:
          'Profilo Aggressivo. La comprensione del rischio azionario appare da rafforzare, pur con alta tolleranza dichiarata.',
        portfolioPromptText:
          'La comprensione del rischio azionario appare da rafforzare; usare spiegazioni chiare ed evitare complessità non necessaria.',
        error: null,
      })
    );
    const { app, db } = createInvestorApp({
      invokeAI,
    });
    const response = await request(app)
      .post('/api/v1/investor/risk-profile')
      .send({
        answers: validAnswers({
          marketRiskUnderstanding: 'long_term_always_positive',
        }),
      });
    expect(response.status).toBe(200);
    const [, prompt] = invokeAI.mock.calls[0];
    expect(prompt).toContain('shouldMentionRiskUnderstandingToStrengthen');
    expect(prompt).toContain('la comprensione del rischio azionario è da rafforzare');
    expect(response.body.result.profileSummary).toMatch(/comprensione del rischio azionario/i);
    expect(response.body.result).not.toHaveProperty('warnings');
    const [, update] = db.collections.risk_profiles.updateOne.mock.calls[0];
    expect(update.$set.result).not.toHaveProperty('warnings');
  });
  it('returns 400 when instrumentExperience combines none with another answer', async () => {
    const { app, db, invokeAI } = createInvestorApp();
    const response = await request(app)
      .post('/api/v1/investor/risk-profile')
      .send({
        answers: validAnswers({
          instrumentExperience: ['none', 'bond_etfs'],
        }),
      });
    expect(response.status).toBe(400);
    expect(response.body.error).toBe('INVALID_RISK_PROFILE_ANSWERS');
    expect(invokeAI).not.toHaveBeenCalled();
    expect(db.collections.risk_profiles.updateOne).not.toHaveBeenCalled();
  });
  it('returns 400 when an answerId is invalid', async () => {
    const { app, db, invokeAI } = createInvestorApp();
    const response = await request(app)
      .post('/api/v1/investor/risk-profile')
      .send({
        answers: validAnswers({
          emergencyReserve: 'invalid_answer',
        }),
      });
    expect(response.status).toBe(400);
    expect(response.body.error).toBe('INVALID_RISK_PROFILE_ANSWERS');
    expect(response.body.details).toEqual([
      expect.objectContaining({
        field: 'answers.emergencyReserve',
      }),
    ]);
    expect(invokeAI).not.toHaveBeenCalled();
    expect(db.collections.risk_profiles.updateOne).not.toHaveBeenCalled();
  });
  it('returns 400 when legacy profile input is sent', async () => {
    const { app, db, invokeAI } = createInvestorApp();
    const response = await request(app)
      .post('/api/v1/investor/risk-profile')
      .send({
        profile: {
          riskTolerance: 'high',
        },
        answers: validAnswers(),
      });
    expect(response.status).toBe(400);
    expect(response.body.error).toBe('Unexpected "profile" in request body. Use "answers".');
    expect(invokeAI).not.toHaveBeenCalled();
    expect(db.collections.risk_profiles.updateOne).not.toHaveBeenCalled();
  });
});

describe('risk profile readiness for portfolio context recovery', () => {
  test.each([false, true])('returns authoritative readiness without calling AI (valid=%s)', async (valid) => {
    const { app, db, invokeAI } = createInvestorApp();
    if (valid) {
      const { scoreRiskProfileAnswers } = jest.requireActual('../../services/investorRiskProfile.service');
      const scored = scoreRiskProfileAnswers(validAnswers());
      db.collections.risk_profiles.findOne.mockResolvedValue({
        answers: scored.answers,
        result: scored.deterministicResult,
      });
    }
    const response = await request(app).get('/api/v1/investor/risk-profile');
    expect(response.status).toBe(200);
    expect(response.body.aiReallocationProfileReady).toBe(valid);
    expect(invokeAI).not.toHaveBeenCalled();
    expect(db.collections.risk_profiles.updateOne).not.toHaveBeenCalled();
  });
});


describe('risk profile provider errors', () => {
  it('distinguishes exhausted API quota from rate limiting and never saves a failed profile', async () => {
    const error = Object.assign(new Error('provider failed'), { provider: 'openai', status: 429, providerCode: 'insufficient_quota', providerType: 'insufficient_quota', providerMessage: 'private upstream detail' });
    const { app, db } = createInvestorApp({ invokeAI: jest.fn(async () => { throw error; }) });
    const response = await request(app).post('/api/v1/investor/risk-profile').send({ answers: validAnswers() });
    expect(response.status).toBe(503);
    expect(response.body.providerCode).toBe('insufficient_quota');
    expect(response.body.providerStatus).toBe(429);
    expect(response.body.message).toMatch(/credito|spesa/i);
    expect(JSON.stringify(response.body)).not.toContain('private upstream detail');
    expect(db.collections.risk_profiles.updateOne).not.toHaveBeenCalled();
  });
});
