jest.mock('crypto', () => {
  const actual = jest.requireActual('crypto');
  let tokenSequence = 0;

  return {
    ...actual,
    randomUUID: jest.fn(() => {
      tokenSequence += 1;
      return `lock-token-${tokenSequence}`;
    }),
  };
});

const { ObjectId } = require('mongodb');

const {
  findRequestedPortfolio,
  getPortfolioLimitStatus,
  insertPortfolio,
  portfolioCreationInProgressPayload,
  portfolioLimitPayload,
  releasePortfolioCreationLock,
} = require('./portfolioStore.service');

function duplicateKeyError() {
  const error = new Error('duplicate key');
  error.code = 11000;
  return error;
}

function createFakeDb({ existingPortfolioCount = 0, lockHeld = false } = {}) {
  const state = {
    portfolios: Array.from({ length: existingPortfolioCount }, (_, index) => ({
      _id: `existing-${index + 1}`,
      userEmail: 'user@example.com',
    })),
    locks: new Map(lockHeld ? [['user@example.com', { _id: 'user@example.com', token: 'held-token' }]] : []),
    lockInsertDocs: [],
    user: { email: 'user@example.com', profile: 'premium', preferences: {} },
    nextId: 1,
  };

  const collections = {
    portfolio_creation_locks: {
      async insertOne(doc) {
        if (state.locks.has(doc._id)) throw duplicateKeyError();
        state.locks.set(doc._id, { ...doc });
        state.lockInsertDocs.push({ ...doc });
        return { insertedId: doc._id };
      },
      async deleteOne(filter) {
        const existing = state.locks.get(filter._id);
        const deleted = existing && existing.token === filter.token;
        if (deleted) state.locks.delete(filter._id);
        return { deletedCount: deleted ? 1 : 0 };
      },
    },
    portfolios: {
      async countDocuments(filter) {
        return state.portfolios.filter((portfolio) => portfolio.userEmail === filter.userEmail).length;
      },
      async insertOne(doc) {
        const insertedId = `portfolio-${state.nextId}`;
        state.nextId += 1;
        state.portfolios.push({ ...doc, _id: insertedId });
        return { insertedId };
      },
    },
    users: {
      async findOne(filter) {
        if (filter.email !== state.user.email) return null;
        return state.user;
      },
      async updateOne(filter, update) {
        if (filter.email === state.user.email && update?.$set) {
          state.user.preferences = {
            ...state.user.preferences,
            defaultPortfolioId: update.$set['preferences.defaultPortfolioId'],
            defaultPortfolioUpdatedAt: update.$set['preferences.defaultPortfolioUpdatedAt'],
          };
        }
        return { modifiedCount: 1 };
      },
    },
  };

  return {
    state,
    collection(name) {
      const collection = collections[name];
      if (!collection) throw new Error(`Unexpected collection ${name}`);
      return collection;
    },
  };
}

function portfolioArgs() {
  return {
    emailNorm: 'user@example.com',
    portfolioInput: { amount: 1000 },
    portfolioMeta: null,
    result: { holdings: [] },
    now: new Date('2026-01-01T00:00:00.000Z'),
  };
}

describe('insertPortfolio portfolio limit locking', () => {
  it('uses a fresh lock timestamp even when portfolio now is old', async () => {
    const db = createFakeDb();
    const staleNow = new Date(Date.now() - 10 * 60 * 1000);
    const beforeInsert = Date.now();

    const result = await insertPortfolio(db, {
      ...portfolioArgs(),
      now: staleNow,
    });

    expect(result.ok).toBe(true);
    expect(db.state.lockInsertDocs).toHaveLength(1);
    const lockCreatedAt = db.state.lockInsertDocs[0].createdAt;
    expect(lockCreatedAt).toBeInstanceOf(Date);
    expect(lockCreatedAt.getTime()).toBeGreaterThanOrEqual(beforeInsert);
    expect(lockCreatedAt.getTime()).not.toBe(staleNow.getTime());
    expect(db.state.portfolios[0].createdAt).toBe(staleNow);
    expect(db.state.portfolios[0].updatedAt).toBe(staleNow);
    expect(db.state.locks.size).toBe(0);
  });

  it('does not release a newer lock with an older token', async () => {
    const db = createFakeDb();
    db.state.locks.set('user@example.com', {
      _id: 'user@example.com',
      token: 'new-token',
      createdAt: new Date(),
    });

    await releasePortfolioCreationLock(db, 'user@example.com', 'old-token');

    expect(db.state.locks.has('user@example.com')).toBe(true);
    expect(db.state.locks.get('user@example.com').token).toBe('new-token');
  });

  it('allows only one concurrent insert when a single portfolio slot remains', async () => {
    const db = createFakeDb({ existingPortfolioCount: 1 });

    const results = await Promise.all([insertPortfolio(db, portfolioArgs()), insertPortfolio(db, portfolioArgs())]);

    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok)).toHaveLength(1);
    expect(db.state.portfolios).toHaveLength(2);
    expect(db.state.locks.size).toBe(0);

    const failed = results.find((result) => !result.ok);
    expect(failed.statusCode).toBe(409);
    expect(failed.body).toEqual(portfolioCreationInProgressPayload());
  });

  it('rechecks the portfolio limit after acquiring the lock', async () => {
    const db = createFakeDb({ existingPortfolioCount: 10000 });

    const result = await insertPortfolio(db, portfolioArgs());

    expect(result.ok).toBe(false);
    expect(result.statusCode).toBe(409);
    expect(result.body).toEqual(portfolioLimitPayload(10000));
    expect(db.state.portfolios).toHaveLength(10000);
    expect(db.state.locks.size).toBe(0);
  });

  it('returns a controlled conflict while another portfolio creation is in progress', async () => {
    const db = createFakeDb({ existingPortfolioCount: 0, lockHeld: true });

    const result = await insertPortfolio(db, portfolioArgs());

    expect(result.ok).toBe(false);
    expect(result.statusCode).toBe(409);
    expect(result.body).toEqual(portfolioCreationInProgressPayload());
    expect(db.state.portfolios).toHaveLength(0);
    expect(db.state.locks.size).toBe(1);
  });
});

describe('local edition has no paid plan gates', () => {
  test.each(['free','premium'])('allows additional portfolios for legacy profile %s', async (profile) => {
    const db=createFakeDb({existingPortfolioCount:3});db.state.user.profile=profile;
    const status=await getPortfolioLimitStatus(db,'user@example.com');
    const result=await insertPortfolio(db,portfolioArgs());
    expect(status.portfolioLimit).toBe(10000);expect(status.premiumRequired).toBe(false);
    expect(result.ok).toBe(true);expect(db.state.portfolios).toHaveLength(4);
  });
});

describe('findRequestedPortfolio ownership', () => {
  it('does not return a portfolio owned by another authenticated user', async () => {
    const portfolioId = new ObjectId();
    const findOne = jest.fn(async (filter) =>
      filter.userEmail === 'owner@example.com' ? { _id: portfolioId, userEmail: 'owner@example.com' } : null
    );
    const db = { collection: jest.fn(() => ({ findOne })) };

    const result = await findRequestedPortfolio(db, 'other@example.com', {
      bodyPortfolioId: String(portfolioId),
    });

    expect(result).toBeNull();
    expect(findOne).toHaveBeenCalledWith({ _id: expect.any(ObjectId), userEmail: 'other@example.com' }, {});
  });
});
