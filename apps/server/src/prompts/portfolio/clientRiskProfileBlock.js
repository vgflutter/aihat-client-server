const { resolvePortfolioLiquidityPolicy } = require('../../services/portfolioLiquidityPolicy.service');
const { sanitizeRiskProfilePortfolioPromptText } = require('./sections');

function formatValue(value) {
  if (value === null || value === undefined || value === '') return 'Non disponibile';
  return String(value);
}

function formatPct(value) {
  const numberValue = Number(value);
  if (!Number.isFinite(numberValue)) return 'non disponibile';
  return `${Number(numberValue.toFixed(2))}%`;
}

function getRiskProfileForPrompt(source) {
  const safeSource = source && typeof source === 'object' ? source : {};
  if (safeSource.riskProfile && typeof safeSource.riskProfile === 'object') return safeSource.riskProfile;
  if (safeSource.result && typeof safeSource.result === 'object') return safeSource.result;
  return safeSource;
}

function buildLiquidityLine(portfolioInput) {
  const liquidityPolicy = resolvePortfolioLiquidityPolicy(portfolioInput);
  if (liquidityPolicy.reason === 'planned_withdrawal') {
    return `- Capitale riservato al prelievo programmato: minimo ${formatPct(
      liquidityPolicy.minLiquidityPct
    )}. Nel testo client-facing usa questa formulazione, o il suo equivalente naturale nella lingua di output, e non presentarlo come liquidita difensiva generica.`;
  }
  if (liquidityPolicy.strategicCashAllowed) {
    return `- Componente monetaria strategica: ammessa per l'esigenza dichiarata (${
      liquidityPolicy.reason
    }); minimo ${formatPct(liquidityPolicy.minLiquidityPct)}.`;
  }
  return '- Componente monetaria strategica: 0%; non inserirla in assenza di una richiesta o esigenza esplicita.';
}

function getMaxEquityExplanation(riskProfile) {
  if (riskProfile.constructionPolicy?.override?.type === 'user_directed_all_equity') {
    return 'un override esplicito richiesto dal cliente soltanto per questo portafoglio; il profilo calcolato non e stato modificato';
  }
  const guardrail = riskProfile.constructionPolicy?.guardrail || {};
  const baselineEquityGuardrail = riskProfile.constructionPolicy?.baselineEquityGuardrail || {};
  if (baselineEquityGuardrail.applied) {
    const allowedIncreasePct = Number(baselineEquityGuardrail.allowedIncreasePct);
    const increaseText =
      Number.isFinite(allowedIncreasePct) && allowedIncreasePct > 0
        ? ` con un incremento massimo di ${formatPct(allowedIncreasePct)}`
        : ' senza aumenti';
    return `il minore tra il limite del profilo e la baseline azionaria di ${formatPct(
      baselineEquityGuardrail.baselineEquityPct
    )}${increaseText}; il cliente non ha richiesto esplicitamente un aumento del rischio`;
  }
  if (guardrail.code && guardrail.code !== 'none') {
    return `un limite di costruzione aggiuntivo imposto dal guardrail ${formatValue(
      guardrail.code
    )}; non attribuirlo al profilo ${formatValue(riskProfile.profile?.label)}`;
  }
  return 'il tetto base della construction policy associata al profilo';
}

function buildClientRiskProfilePromptBlock(source, portfolioInput = {}) {
  const riskProfile = getRiskProfileForPrompt(source);
  const hardLimits = riskProfile.constructionPolicy?.limits || {};
  const summary =
    sanitizeRiskProfilePortfolioPromptText(riskProfile.portfolioPromptText) ||
    riskProfile.profileSummary ||
    riskProfile.description_en ||
    'Non disponibile.';

  return `PROFILO RISCHIO CLIENTE

Profilo calcolato: ${formatValue(riskProfile.profile?.label)}.

Sintesi operativa:
${summary}

Limiti da rispettare:
- Azionario massimo: ${formatPct(hardLimits.maxEquityPct)}.
- Materie prime massimo: ${formatPct(hardLimits.maxCommoditiesPct)}.
${buildLiquidityLine(portfolioInput)}
- I cap specifici per strumento sono indicati nel campo cap dell'universo candidato.

Interpretazione:
- Il profilo calcolato descrive l'investitore e non deve essere dedotto dai limiti numerici della construction policy.
- Il massimo azionario sopra indicato e' ${getMaxEquityExplanation(riskProfile)}.
- Un limite derivato dalla tolleranza alla perdita modera la costruzione: non garantisce ne dimostra una perdita massima del portafoglio.
- Il portafoglio puo' essere piu prudente dei limiti.
- L'esperienza sugli strumenti e' solo contesto di conoscenza, non una richiesta di usarli.
- Non ricalcolare il profilo.
- Non reinterpretare il questionario.`;
}

module.exports = {
  buildClientRiskProfilePromptBlock,
  getRiskProfileForPrompt,
};
