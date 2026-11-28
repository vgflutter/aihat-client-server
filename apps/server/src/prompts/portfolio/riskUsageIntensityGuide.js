function getRiskUsage(portfolioInput) {
  return typeof portfolioInput?.riskUsage === 'string' ? portfolioInput.riskUsage.trim() : '';
}

function buildItalianGuide(portfolioInput) {
  const lines = [
    'Guida intensita azionaria:',
    '- auto = fascia centrale coerente;',
    '- profile_consistent = fascia alta coerente;',
    '- more_defensive = fascia bassa coerente;',
    '- capital_protection = molto bassa o zero;',
    '- all_equity = esattamente 100% azionario quando i requisiti deterministici sono compatibili oppure il server ha registrato una scelta esplicita dell’utente per questo portafoglio.',
  ];

  if (getRiskUsage(portfolioInput) === 'profile_consistent') {
    lines.push(
      'Con riskUsage=profile_consistent, non usare maxEquityPct come target automatico; tuttavia, se profilo, obiettivo e orizzonte sono compatibili, posizionati sensibilmente piu vicino al limite superiore rispetto ad auto.'
    );
  }

  if (getRiskUsage(portfolioInput) === 'capital_protection') {
    lines.push(
      'Con riskUsage=capital_protection, tra alternative comparabili e coerenti con valuta e copertura, privilegia componente monetaria e governativi investment grade con durata breve; usa obbligazionario aggregate solo quando aggiunge diversificazione coerente con obiettivo e orizzonte. Non presentare mai la protezione del capitale come una garanzia.'
    );
  }

  if (getRiskUsage(portfolioInput) === 'more_defensive') {
    lines.push(
      'Con riskUsage=more_defensive, riduci il rischio soprattutto tramite qualita e obbligazionario difensivo; non inserire automaticamente strumenti monetari senza una specifica esigenza di liquidita.'
    );
  }

  if (getRiskUsage(portfolioInput) === 'all_equity') {
    lines.push(
      'Con riskUsage=all_equity, usa esattamente 100% azionario e 0% obbligazioni, materie prime e componente monetaria. Mantieni diversificazione globale, cap individuali e budget aggregati; non usare leva.'
    );
  }

  return lines.join('\n');
}

function buildEnglishGuide(portfolioInput, options = {}) {
  const lines = [
    'Equity intensity guidance:',
    '- auto = central coherent range;',
    '- profile_consistent = upper coherent range;',
    '- more_defensive = lower coherent range;',
    '- capital_protection = very low or zero equity;',
    '- all_equity = exactly 100% equity when deterministic eligibility requirements are compatible or the server recorded an explicit user choice for this portfolio.',
  ];

  if (getRiskUsage(portfolioInput) === 'profile_consistent') {
    lines.push(
      'With riskUsage=profile_consistent, do not use maxEquityPct as an automatic target; however, when profile, objective and horizon are compatible, position the portfolio materially closer to the upper limit than auto.'
    );
  }

  if (getRiskUsage(portfolioInput) === 'capital_protection') {
    lines.push(
      'With riskUsage=capital_protection, among comparable alternatives consistent with currency and hedging, prefer money-market instruments and short-duration investment-grade government bonds; use aggregate bonds only when they add diversification consistent with the objective and horizon. Never present capital protection as a guarantee.'
    );
  }

  if (getRiskUsage(portfolioInput) === 'more_defensive') {
    lines.push(
      'With riskUsage=more_defensive, reduce risk mainly through quality and defensive bonds; do not add money-market instruments automatically without a specific liquidity need.'
    );
  }

  if (getRiskUsage(portfolioInput) === 'all_equity') {
    lines.push(
      'With riskUsage=all_equity, use exactly 100% equities and 0% bonds, commodities and cash-like instruments. Preserve global diversification, individual caps and aggregate budgets; do not use leverage.'
    );
  }

  if (options.includeImportRebalanceSoftConstraint === true) {
    lines.push(
      'In import/rebalance flows, this guidance is subordinate to hard limits, feasibility, the baseline portfolio, protected/kept holdings, requestedKeep/requestedAdd/requestedExclude constraints, and practical execution constraints.'
    );
  }

  return lines.join('\n');
}

function buildRiskUsageIntensityGuide(portfolioInput, _riskProfileResult, options = {}) {
  const variant = options.variant || options.language || 'it';
  if (variant === 'en' || variant === 'runtime_en' || variant === 'import_rebalance') {
    return buildEnglishGuide(portfolioInput, {
      includeImportRebalanceSoftConstraint:
        options.includeImportRebalanceSoftConstraint === true || variant === 'import_rebalance',
    });
  }

  return buildItalianGuide(portfolioInput);
}

module.exports = {
  buildRiskUsageIntensityGuide,
};
