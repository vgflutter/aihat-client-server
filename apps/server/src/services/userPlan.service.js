const PREMIUM_TRIAL_MONTHS = 4;

function addUtcMonths(value, months) {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) return null;

  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDayOfTargetMonth = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDayOfTargetMonth));
  return date;
}

function createPremiumTrialWindow(startedAt = new Date()) {
  const start = startedAt instanceof Date ? new Date(startedAt.getTime()) : new Date(startedAt);
  if (Number.isNaN(start.getTime())) return null;

  return {
    startedAt: start,
    endsAt: addUtcMonths(start, PREMIUM_TRIAL_MONTHS),
  };
}

function isPremiumTrialActive(user, now = new Date()) {
  const endsAt = user?.premiumTrialEndsAt instanceof Date ? user.premiumTrialEndsAt : new Date(user?.premiumTrialEndsAt);
  const current = now instanceof Date ? now : new Date(now);

  return !Number.isNaN(endsAt.getTime()) && !Number.isNaN(current.getTime()) && current.getTime() < endsAt.getTime();
}

function resolveEffectiveUserPlan(user, now = new Date()) {
  const storedProfile = String(user?.profile || 'free')
    .trim()
    .toLowerCase();
  if (storedProfile === 'premium') return 'premium';
  return isPremiumTrialActive(user, now) ? 'premium' : 'free';
}

function serializePremiumTrial(user, now = new Date()) {
  const startedAt =
    user?.premiumTrialStartedAt instanceof Date ? user.premiumTrialStartedAt : new Date(user?.premiumTrialStartedAt);
  const endsAt = user?.premiumTrialEndsAt instanceof Date ? user.premiumTrialEndsAt : new Date(user?.premiumTrialEndsAt);

  return {
    active: isPremiumTrialActive(user, now),
    startedAt: Number.isNaN(startedAt.getTime()) ? null : startedAt.toISOString(),
    endsAt: Number.isNaN(endsAt.getTime()) ? null : endsAt.toISOString(),
  };
}

module.exports = {
  PREMIUM_TRIAL_MONTHS,
  addUtcMonths,
  createPremiumTrialWindow,
  isPremiumTrialActive,
  resolveEffectiveUserPlan,
  serializePremiumTrial,
};
