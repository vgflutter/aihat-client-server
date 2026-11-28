const { ObjectId } = require('mongodb');

const GOALS_COLLECTION = 'goals';
const GOALS_VERSION = 'goals_v1';

const DEFAULT_RETURNS = {
  prudent: 0.02,
  expected: 0.04,
  favorable: 0.06,
};

let indexesReady = false;

async function ensureGoalIndexes(db) {
  if (indexesReady) return;
  await Promise.all([
    db.collection(GOALS_COLLECTION).createIndex({ userEmail: 1, updatedAt: -1 }),
    db.collection(GOALS_COLLECTION).createIndex({ userEmail: 1, linkedPortfolioId: 1 }),
  ]);
  indexesReady = true;
}

function clampNumber(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function roundNumber(value, decimals = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const factor = 10 ** decimals;
  return Math.round(n * factor) / factor;
}

function nonNegativeNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function positiveNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function normalizeCurrency(value) {
  const currency = typeof value === 'string' ? value.trim().toUpperCase() : '';
  return /^[A-Z]{3}$/.test(currency) ? currency : 'CHF';
}

function normalizeGoalType(value) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  const allowed = new Set([
    'house',
    'retirement',
    'emergency',
    'children',
    'financial_independence',
    'capital_growth',
    'other',
  ]);
  return allowed.has(normalized) ? normalized : 'other';
}

function normalizeContributionFrequency(value) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (['none', 'monthly', 'quarterly', 'yearly'].includes(normalized)) return normalized;
  return 'monthly';
}

function contributionToMonthly(amount, frequency) {
  const n = nonNegativeNumber(amount) ?? 0;
  if (!n) return 0;
  if (frequency === 'yearly') return n / 12;
  if (frequency === 'quarterly') return n / 3;
  if (frequency === 'monthly') return n;
  return 0;
}

function normalizeTargetDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function yearsUntil(targetDate, now) {
  const date = normalizeTargetDate(targetDate);
  if (!date) return null;
  const years = (date.getTime() - now.getTime()) / (365.25 * 24 * 60 * 60 * 1000);
  return years > 0 ? years : null;
}

function resolveHorizonYears(goal, now) {
  const explicit = positiveNumber(goal?.horizonYears);
  if (explicit) return clampNumber(explicit, 0.25, 80);
  const fromDate = yearsUntil(goal?.targetDate, now);
  return fromDate ? clampNumber(fromDate, 0.25, 80) : null;
}

function futureValue({ currentAmount, monthlyContribution, annualReturn, months }) {
  const monthRate = annualReturn / 12;
  const currentFv = currentAmount * (1 + monthRate) ** months;
  let contributionFv = 0;
  if (monthlyContribution > 0) {
    contributionFv =
      monthRate === 0 ? monthlyContribution * months : monthlyContribution * (((1 + monthRate) ** months - 1) / monthRate);
  }
  return currentFv + contributionFv;
}

function requiredMonthlyContribution({ targetAmount, currentAmount, annualReturn, months }) {
  const monthRate = annualReturn / 12;
  const currentFv = currentAmount * (1 + monthRate) ** months;
  const remaining = targetAmount - currentFv;
  if (remaining <= 0) return 0;
  if (monthRate === 0) return remaining / months;
  const annuityFactor = ((1 + monthRate) ** months - 1) / monthRate;
  return annuityFactor > 0 ? remaining / annuityFactor : 0;
}

function monthsToReachTarget({ targetAmount, currentAmount, monthlyContribution, annualReturn }) {
  if (currentAmount >= targetAmount) return 0;

  const monthRate = annualReturn / 12;
  if (monthRate === 0) {
    if (monthlyContribution <= 0) return null;
    return Math.ceil((targetAmount - currentAmount) / monthlyContribution);
  }

  if (monthlyContribution <= 0) {
    if (currentAmount <= 0) return null;
    const months = Math.log(targetAmount / currentAmount) / Math.log(1 + monthRate);
    return Number.isFinite(months) && months >= 0 ? Math.ceil(months) : null;
  }

  const numerator = targetAmount + monthlyContribution / monthRate;
  const denominator = currentAmount + monthlyContribution / monthRate;
  if (numerator <= 0 || denominator <= 0) return null;

  const months = Math.log(numerator / denominator) / Math.log(1 + monthRate);
  if (!Number.isFinite(months) || months < 0) return null;
  return Math.ceil(months);
}

function addMonths(date, months) {
  const next = new Date(date);
  next.setMonth(next.getMonth() + months);
  return next;
}

function goalStatusFromScenario(expected, targetAmount) {
  const ratio = targetAmount > 0 ? expected / targetAmount : 0;
  if (ratio >= 1.05) return 'on_track';
  if (ratio >= 0.9) return 'close';
  return 'behind';
}

function computeGoalProjection(goal, now = new Date()) {
  const targetAmount = positiveNumber(goal?.targetAmount);
  const currentAmount = nonNegativeNumber(goal?.currentAmount);
  const horizonYears = resolveHorizonYears(goal, now);
  if (!targetAmount || currentAmount === null || !horizonYears) {
    return {
      isComputable: false,
      status: 'behind',
      scenarios: null,
      gap: null,
      targetRatio: null,
      horizonYears,
      months: horizonYears ? Math.max(1, Math.round(horizonYears * 12)) : null,
    };
  }

  const contributionFrequency = normalizeContributionFrequency(goal?.contributionFrequency);
  const contributionAmount = nonNegativeNumber(goal?.contributionAmount) ?? 0;
  const monthlyContribution = contributionToMonthly(contributionAmount, contributionFrequency);
  const months = Math.max(1, Math.round(horizonYears * 12));
  const scenarios = {
    prudent: roundNumber(
      futureValue({ currentAmount, monthlyContribution, annualReturn: DEFAULT_RETURNS.prudent, months }),
      2
    ),
    expected: roundNumber(
      futureValue({ currentAmount, monthlyContribution, annualReturn: DEFAULT_RETURNS.expected, months }),
      2
    ),
    favorable: roundNumber(
      futureValue({ currentAmount, monthlyContribution, annualReturn: DEFAULT_RETURNS.favorable, months }),
      2
    ),
  };
  const expected = scenarios.expected ?? 0;
  const targetRatio = targetAmount > 0 ? expected / targetAmount : 0;
  const requiredMonthly = requiredMonthlyContribution({
    targetAmount,
    currentAmount,
    annualReturn: DEFAULT_RETURNS.expected,
    months,
  });
  const additionalMonthly = Math.max(0, requiredMonthly - monthlyContribution);
  const estimatedMonthsToTarget = monthsToReachTarget({
    targetAmount,
    currentAmount,
    monthlyContribution,
    annualReturn: DEFAULT_RETURNS.expected,
  });
  const estimatedTargetDate =
    typeof estimatedMonthsToTarget === 'number' && estimatedMonthsToTarget <= 1200
      ? addMonths(now, estimatedMonthsToTarget).toISOString()
      : null;

  return {
    isComputable: true,
    targetAmount: roundNumber(targetAmount, 2),
    currentAmount: roundNumber(currentAmount, 2),
    contributionAmount: roundNumber(contributionAmount, 2),
    contributionFrequency,
    monthlyContribution: roundNumber(monthlyContribution, 2),
    horizonYears: roundNumber(months / 12, 1),
    months,
    assumptions: DEFAULT_RETURNS,
    scenarios,
    status: goalStatusFromScenario(expected, targetAmount),
    gap: roundNumber(expected - targetAmount, 2),
    targetRatio: roundNumber(targetRatio, 3),
    requiredMonthlyContribution: roundNumber(requiredMonthly, 2),
    additionalMonthlyContribution: roundNumber(additionalMonthly, 2),
    estimatedMonthsToTarget:
      typeof estimatedMonthsToTarget === 'number' && estimatedMonthsToTarget <= 1200 ? estimatedMonthsToTarget : null,
    estimatedTargetDate,
    targetReachableWithCurrentPlan: typeof estimatedMonthsToTarget === 'number' && estimatedMonthsToTarget <= 1200,
  };
}

function serializePortfolioOption(portfolio, index = 0) {
  if (!portfolio?._id) return null;
  const input = portfolio.portfolioInput && typeof portfolio.portfolioInput === 'object' ? portfolio.portfolioInput : {};
  const amount = positiveNumber(input.amount) || positiveNumber(input.initialAmount) || null;
  const currency = normalizeCurrency(input.baseCurrency);
  const origin = portfolio?.portfolioMeta?.origin || null;
  return {
    id: String(portfolio._id),
    label: origin === 'imported' ? `Portafoglio importato ${index + 1}` : `Portafoglio ${index + 1}`,
    amount,
    currency,
    isDefault: portfolio.isDefault === true,
    updatedAt: portfolio.updatedAt || portfolio.createdAt || null,
  };
}

async function listPortfolioOptions(db, emailNorm) {
  const docs = await db
    .collection('portfolios')
    .find(
      { userEmail: emailNorm },
      { projection: { portfolioInput: 1, portfolioMeta: 1, isDefault: 1, createdAt: 1, updatedAt: 1 } }
    )
    .sort({ updatedAt: -1, createdAt: -1 })
    .limit(10)
    .toArray();

  return docs.map((doc, index) => serializePortfolioOption(doc, index)).filter(Boolean);
}

async function validateLinkedPortfolio(db, emailNorm, linkedPortfolioId) {
  if (!linkedPortfolioId) return null;
  if (!ObjectId.isValid(linkedPortfolioId)) {
    const error = new Error('Invalid linkedPortfolioId.');
    error.statusCode = 400;
    throw error;
  }

  const portfolio = await db
    .collection('portfolios')
    .findOne({ _id: new ObjectId(linkedPortfolioId), userEmail: emailNorm }, { projection: { _id: 1 } });
  if (!portfolio) {
    const error = new Error('Linked portfolio not found.');
    error.statusCode = 404;
    throw error;
  }
  return String(portfolio._id);
}

function buildGoalDoc({ userEmail, input, linkedPortfolioId, now }) {
  const source = input && typeof input === 'object' ? input : {};
  const name = typeof source.name === 'string' && source.name.trim() ? source.name.trim().slice(0, 90) : '';
  const targetAmount = positiveNumber(source.targetAmount);
  const currentAmount = nonNegativeNumber(source.currentAmount);
  const horizonYears = positiveNumber(source.horizonYears);
  const targetDate = normalizeTargetDate(source.targetDate);
  const targetDateYears = targetDate ? yearsUntil(targetDate, now) : null;
  const contributionAmount = nonNegativeNumber(source.contributionAmount);
  const contributionFrequency = normalizeContributionFrequency(source.contributionFrequency);

  if (!name) {
    const error = new Error('Goal name is required.');
    error.statusCode = 400;
    throw error;
  }
  if (!targetAmount) {
    const error = new Error('A positive targetAmount is required.');
    error.statusCode = 400;
    throw error;
  }
  if (currentAmount === null) {
    const error = new Error('A non-negative currentAmount is required.');
    error.statusCode = 400;
    throw error;
  }
  if (!horizonYears && !targetDateYears) {
    const error = new Error('A horizonYears or future targetDate is required.');
    error.statusCode = 400;
    throw error;
  }
  if (contributionAmount === null) {
    const error = new Error('A non-negative contributionAmount is required.');
    error.statusCode = 400;
    throw error;
  }

  return {
    userEmail,
    version: GOALS_VERSION,
    name,
    type: normalizeGoalType(source.type || source.goalType),
    currency: normalizeCurrency(source.currency),
    targetAmount: roundNumber(targetAmount, 2),
    currentAmount: roundNumber(currentAmount, 2),
    targetDate: targetDate ? targetDate.toISOString() : null,
    horizonYears: horizonYears ? roundNumber(clampNumber(horizonYears, 0.25, 80), 2) : null,
    contributionAmount: roundNumber(contributionAmount, 2),
    contributionFrequency,
    linkedPortfolioId,
    updatedAt: now,
  };
}

function serializeGoal(goal, portfolioById = new Map(), now = new Date()) {
  if (!goal) return null;
  const linkedPortfolioId = typeof goal.linkedPortfolioId === 'string' ? goal.linkedPortfolioId : null;
  const linkedPortfolio = linkedPortfolioId ? portfolioById.get(linkedPortfolioId) || null : null;
  const projection = computeGoalProjection(goal, now);
  return {
    id: String(goal._id),
    name: goal.name || '',
    type: goal.type || 'other',
    currency: goal.currency || 'CHF',
    targetAmount: goal.targetAmount ?? null,
    currentAmount: goal.currentAmount ?? null,
    targetDate: goal.targetDate || null,
    horizonYears: goal.horizonYears ?? null,
    contributionAmount: goal.contributionAmount ?? null,
    contributionFrequency: goal.contributionFrequency || 'monthly',
    linkedPortfolioId,
    linkedPortfolio,
    status: projection.status,
    scenarios: projection.scenarios,
    projection,
    createdAt: goal.createdAt || null,
    updatedAt: goal.updatedAt || null,
  };
}

function summarizeGoals(goals) {
  const summary = {
    total: goals.length,
    onTrack: 0,
    close: 0,
    behind: 0,
  };

  goals.forEach((goal) => {
    if (goal.status === 'on_track') summary.onTrack += 1;
    else if (goal.status === 'close') summary.close += 1;
    else summary.behind += 1;
  });

  return summary;
}

async function portfolioOptionsMap(db, emailNorm) {
  const options = await listPortfolioOptions(db, emailNorm);
  return {
    options,
    byId: new Map(options.map((option) => [option.id, option])),
  };
}

async function listGoals({ db, emailNorm }) {
  await ensureGoalIndexes(db);
  const [goalDocs, portfolioData] = await Promise.all([
    db.collection(GOALS_COLLECTION).find({ userEmail: emailNorm }).sort({ updatedAt: -1, createdAt: -1 }).toArray(),
    portfolioOptionsMap(db, emailNorm),
  ]);
  const now = new Date();
  const goals = goalDocs.map((goal) => serializeGoal(goal, portfolioData.byId, now));
  return {
    goals,
    summary: summarizeGoals(goals),
    portfolioOptions: portfolioData.options,
  };
}

async function getGoal({ db, emailNorm, goalId }) {
  await ensureGoalIndexes(db);
  if (!ObjectId.isValid(goalId)) return null;
  const [goal, portfolioData] = await Promise.all([
    db.collection(GOALS_COLLECTION).findOne({ _id: new ObjectId(goalId), userEmail: emailNorm }),
    portfolioOptionsMap(db, emailNorm),
  ]);
  return serializeGoal(goal, portfolioData.byId);
}

async function createGoal({ db, emailNorm, input }) {
  await ensureGoalIndexes(db);
  const now = new Date();
  const linkedPortfolioId = await validateLinkedPortfolio(db, emailNorm, input?.linkedPortfolioId || null);
  const doc = {
    ...buildGoalDoc({ userEmail: emailNorm, input, linkedPortfolioId, now }),
    createdAt: now,
  };
  const result = await db.collection(GOALS_COLLECTION).insertOne(doc);
  return getGoal({ db, emailNorm, goalId: String(result.insertedId) });
}

async function updateGoal({ db, emailNorm, goalId, input }) {
  await ensureGoalIndexes(db);
  if (!ObjectId.isValid(goalId)) {
    const error = new Error('Invalid goal id.');
    error.statusCode = 400;
    throw error;
  }

  const existing = await db.collection(GOALS_COLLECTION).findOne({ _id: new ObjectId(goalId), userEmail: emailNorm });
  if (!existing) return null;

  const merged = { ...existing, ...(input && typeof input === 'object' ? input : {}) };
  const linkedPortfolioId = await validateLinkedPortfolio(db, emailNorm, merged.linkedPortfolioId || null);
  const next = buildGoalDoc({
    userEmail: emailNorm,
    input: merged,
    linkedPortfolioId,
    now: new Date(),
  });

  await db.collection(GOALS_COLLECTION).updateOne({ _id: existing._id, userEmail: emailNorm }, { $set: next });
  return getGoal({ db, emailNorm, goalId });
}

async function deleteGoal({ db, emailNorm, goalId }) {
  await ensureGoalIndexes(db);
  if (!ObjectId.isValid(goalId)) return false;
  const result = await db.collection(GOALS_COLLECTION).deleteOne({ _id: new ObjectId(goalId), userEmail: emailNorm });
  return result.deletedCount > 0;
}

module.exports = {
  listGoals,
  getGoal,
  createGoal,
  updateGoal,
  deleteGoal,
};
