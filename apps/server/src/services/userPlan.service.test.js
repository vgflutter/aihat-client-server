const {
  PREMIUM_TRIAL_MONTHS,
  addUtcMonths,
  createPremiumTrialWindow,
  isPremiumTrialActive,
  resolveEffectiveUserPlan,
} = require('./userPlan.service');

describe('user premium trial', () => {
  test('creates a four-calendar-month trial without overflowing short months', () => {
    const startedAt = new Date('2026-10-31T12:00:00.000Z');
    const trial = createPremiumTrialWindow(startedAt);

    expect(PREMIUM_TRIAL_MONTHS).toBe(4);
    expect(trial).toEqual({
      startedAt,
      endsAt: new Date('2027-02-28T12:00:00.000Z'),
    });
    expect(addUtcMonths(startedAt, 4)).toEqual(trial.endsAt);
  });

  test('treats a free user as premium only while the trial is active', () => {
    const user = {
      profile: 'free',
      premiumTrialEndsAt: new Date('2026-11-24T12:00:00.000Z'),
    };

    expect(isPremiumTrialActive(user, new Date('2026-10-24T12:00:00.000Z'))).toBe(true);
    expect(resolveEffectiveUserPlan(user, new Date('2026-10-24T12:00:00.000Z'))).toBe('premium');
    expect(isPremiumTrialActive(user, new Date('2026-11-24T12:00:00.000Z'))).toBe(false);
    expect(resolveEffectiveUserPlan(user, new Date('2026-11-24T12:00:00.000Z'))).toBe('free');
  });

  test('keeps an explicit premium plan active after the trial expires', () => {
    const user = {
      profile: 'premium',
      premiumTrialEndsAt: new Date('2026-01-01T00:00:00.000Z'),
    };

    expect(resolveEffectiveUserPlan(user, new Date('2026-07-24T00:00:00.000Z'))).toBe('premium');
  });
});
