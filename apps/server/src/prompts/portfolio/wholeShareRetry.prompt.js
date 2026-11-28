// Prompt portfolio: retry per vincolo quote intere.

function roundMoney(value) {
  const amount = Number(value);
  return Number.isFinite(amount) ? Number(amount.toFixed(2)) : null;
}

function roundAmountUp(value, step = 50) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return Number((Math.ceil(amount / step) * step).toFixed(2));
}

function getSuggestedMinimumAmount(holdings) {
  const holdingRows = Array.isArray(holdings) ? holdings : [];
  const requiredAmounts = holdingRows
    .map((holding) => Number(holding?.requiredBaseAmount))
    .filter((value) => Number.isFinite(value) && value > 0);
  const requiredMinimumAmount = requiredAmounts.length ? Math.max(...requiredAmounts) : null;
  return roundAmountUp(requiredMinimumAmount);
}

/**
 * Prompt usato da generatePortfolioProposalWithWholeShareRetry.
 * Scenario: retry quando una proposta AI non e eseguibile con quote intere.
 * Richiede lo stesso schema JSON proposal del prompt originale.
 * Corregge quantita/pesi senza cambiare importo utente, schema o provider logic.
 */
function buildWholeShareRetryPrompt(prompt, holdings, context = {}) {
  const baseCurrency =
    typeof context.baseCurrency === 'string' && context.baseCurrency.trim()
      ? context.baseCurrency.trim().toUpperCase()
      : 'base currency';
  const currentAmount = roundMoney(context.currentAmount);
  const executionIssues = (Array.isArray(holdings) ? holdings : []).filter((holding) => holding?.issueType);
  if (executionIssues.length) {
    const targetAssetAllocation =
      context.targetAssetAllocation && typeof context.targetAssetAllocation === 'object'
        ? context.targetAssetAllocation
        : null;
    const allocationConstraint = targetAssetAllocation
      ? `- Keep asset_allocation exactly equal to the previous financial decision: ${JSON.stringify(
          targetAssetAllocation
        )}. A satellite must be financed by reducing another holding inside the same asset class, never by changing the total asset-class bucket.`
      : '- Preserve the previous asset-allocation buckets exactly; this retry is operational, not a new risk decision.';
    const rows = executionIssues
      .slice(0, 8)
      .map((issue) => {
        if (issue.issueType === 'execution_residual') {
          return `- total operational residual: ${issue.executionResidualCashPct}% (${issue.executionResidualCashBase} ${baseCurrency}); allowed ${issue.maxTotalResidualPct}%`;
        }
        if (issue.issueType === 'execution_target_over_budget') {
          return `- target allocation exceeds the available capital: ${issue.targetAmountBase} ${baseCurrency} (${issue.targetWeightPct}%) on ${issue.capitalBase} ${baseCurrency}`;
        }
        if (issue.issueType === 'execution_over_budget') {
          return `- executable amount exceeds the available capital: ${issue.investedAmountBase} ${baseCurrency} (${issue.realizedWeightPct}%) on ${issue.capitalBase} ${baseCurrency}`;
        }
        return `- ${issue.isin || 'unknown'}: target ${issue.targetWeightPct}%, realizable ${
          issue.realizedWeightPct
        }%, drift ${issue.weightDriftPct}% with unit price ${issue.unitPrice} ${issue.priceCurrency || ''}`;
      })
      .join('\n');

    return `${prompt}

Whole-share execution-quality retry (MUST follow):
- The previous proposal was purchasable, but whole-share quantities were materially different from its target weights.
- Keep the same financial objective, asset-allocation intent, explicit user preferences and hard limits.
- Preserve the requested currency-hedge mode. Every defensive bond or cash-like replacement must remain compatible with ${baseCurrency}: explicitly hedged to ${baseCurrency}, or unhedged and quoted in ${baseCurrency} when allowed by the original request.
${allocationConstraint}
- Prefer an equivalent lower-unit-price instrument from the same exposure/category when that improves execution precision.
- You may adjust weights minimally when needed, while keeping integer weights summing exactly to 100.
- Do not add unrelated factors, regions or themes merely to absorb residual cash.
- Do not increase portfolioInput.amount.

Previous execution issues:
${rows}

Return JSON only.`;
  }
  const suggestedMinimumAmount = getSuggestedMinimumAmount(holdings);
  const failedLines = Array.isArray(holdings)
    ? holdings
        .slice(0, 8)
        .map((holding) => {
          const name = typeof holding?.name === 'string' && holding.name.trim() ? holding.name.trim() : holding?.isin;
          const required = roundMoney(holding?.requiredBaseAmount);
          return `- ${holding?.isin || 'unknown'} (${name || 'unknown'}): previous weight ${
            holding?.weight ?? 'n/a'
          }%, price ${holding?.price ?? 'n/a'} ${holding?.currency || ''}, minimum amount about ${
            required ?? 'n/a'
          } ${baseCurrency}`;
        })
        .join('\n')
    : '';

  return `${prompt}

Whole-share feasibility retry (MUST follow):
- The previous proposal was not executable with ${currentAmount ?? 'the provided amount'} ${baseCurrency}.
- Do NOT increase or rewrite portfolioInput.amount in the output; the user's amount stays fixed.
- Regenerate a more compact and executable portfolio for the same amount.
- Avoid the instruments listed below unless you can make them executable with at least one whole unit.
- Prefer fewer, broader and lower-notional instruments from the allowed universe.
- If the same strategic exposure cannot be implemented, choose the nearest broad substitute from the universe.
- Estimated minimum capital for the failed combination was ${
    suggestedMinimumAmount ?? 'not available'
  } ${baseCurrency}; stay below that by changing the combination, not by changing the user amount.

Failed whole-share checks:
${failedLines || '- n/a'}

Return JSON only.`;
}

module.exports = { buildWholeShareRetryPrompt };
