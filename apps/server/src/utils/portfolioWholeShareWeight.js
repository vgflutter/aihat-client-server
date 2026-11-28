function calculateMinimumWholeShareWeight({ oneShareBase, budget } = {}) {
  const oneShareValue = Number(oneShareBase);
  const budgetValue = Number(budget);

  if (!Number.isFinite(oneShareValue) || oneShareValue <= 0 || !Number.isFinite(budgetValue) || budgetValue <= 0) {
    return {
      rawPct: null,
      integerPct: null,
    };
  }

  const rawPct = (oneShareValue / budgetValue) * 100;
  return {
    rawPct,
    integerPct: Math.ceil(rawPct),
  };
}

module.exports = {
  calculateMinimumWholeShareWeight,
};
