/* eslint-disable no-param-reassign */

function normalizeImportProposalNarrative(proposal, contentLocale = 'it') {
  if (!proposal || typeof proposal !== 'object') return proposal;

  const normalizedContentLocale = contentLocale === 'en' ? 'en' : 'it';
  const inferNarrativeLocale = (value) => {
    const sample = String(value || '').toLowerCase();
    if (
      sample.includes(' portafoglio ') ||
      sample.includes(' proposta ') ||
      sample.includes(' azioni ') ||
      sample.includes(' obbligazioni ') ||
      sample.includes(' liquidità') ||
      sample.includes(' concentrazione ') ||
      sample.includes(' rischio ') ||
      sample.includes(' quota ') ||
      sample.includes(' valuta ') ||
      sample.includes(' orizzonte ')
    ) {
      return 'it';
    }
    return normalizedContentLocale;
  };

  const normalizeImportNarrativeText = (value) => {
    const narrativeLocale = inferNarrativeLocale(value);
    let text = String(value || '');

    if (narrativeLocale === 'en') {
      text = text
        .replace(
          /Preferenza tra accumulazione e distribuzione non garantita senza verifica puntuale delle classi quota\.?/gi,
          'Yield preference not fully guaranteed without a verified universe; verify each selected share class.'
        )
        .replace(/\babout\s+(\d+)\s+years\b/gi, 'around $1 years')
        .replace(/\babout\s+(\d+)\s+anni\b/gi, 'around $1 years')
        .replace(/\bmacro-neutrale\b/gi, 'macro-neutral')
        .replace(/\bclasse quota\b/gi, 'share class');
    } else {
      text = text
        .replace(
          /Yield preference not fully guaranteed without a verified universe; verify each selected (share class|classe quota)\.?/gi,
          'Preferenza tra accumulazione e distribuzione non garantita senza verifica puntuale delle classi quota.'
        )
        .replace(/\babout\s+(\d+)\s+years\b/gi, 'circa $1 anni')
        .replace(/\babout\s+(\d+)\s+anni\b/gi, 'circa $1 anni')
        .replace(/\baround\s+(\d+)\s+years\b/gi, 'circa $1 anni')
        .replace(/\baround\s+(\d+)\s+anni\b/gi, 'circa $1 anni')
        .replace(/\bmacro-neutral\b/gi, 'macro-neutrale')
        .replace(/\basset allocation finale\b/gi, 'Allocazione finale')
        .replace(/\btrade-off\b/gi, 'compromesso')
        .replace(/\bupside\b/gi, 'potenziale rialzo')
        .replace(/\bshare class\b/gi, 'classi quota')
        .replace(/\bclasse quota\b/gi, 'classi quota')
        .replace(/\bunhedged\b/gi, 'non coperta')
        .replace(/\bvs\s+la valuta base\b/gi, 'rispetto alla valuta base')
        .replace(/\bvs\s+([A-Z]{3})\b/g, 'rispetto a $1');
    }

    return text;
  };

  if (typeof proposal.summary_en === 'string') {
    proposal.summary_en = normalizeImportNarrativeText(proposal.summary_en)
      .replace(/\bHo applicato\b/gi, 'La proposta applica')
      .replace(/\bHo mantenuto\b/gi, 'La proposta mantiene')
      .replace(/\bHo ridotto\b/gi, 'La proposta riduce')
      .replace(/\bHo aggiunto\b/gi, 'La proposta aggiunge');
  }

  if (typeof proposal.strategy_en === 'string') {
    proposal.strategy_en = normalizeImportNarrativeText(proposal.strategy_en)
      .replace(/\bHo prima analizzato il portafoglio importato\b/gi, 'Il portafoglio importato è stato prima analizzato')
      .replace(/\bHo analizzato il portafoglio importato\b/gi, 'Il portafoglio importato è stato analizzato')
      .replace(/\bHo mantenuto\b/gi, 'La proposta mantiene')
      .replace(/\bHo ridotto\b/gi, 'La proposta riduce')
      .replace(/\bHo aggiunto\b/gi, 'La proposta aggiunge')
      .replace(/\bHo inserito\b/gi, 'La proposta inserisce')
      .replace(/\bHo affiancato\b/gi, 'La proposta affianca')
      .replace(/\bHo ampliato\b/gi, 'La proposta amplia')
      .replace(/\bMantengo\b/gi, 'La proposta mantiene')
      .replace(/\bRiduco\b/gi, 'La proposta riduce')
      .replace(/\bAggiungo\b/gi, 'La proposta aggiunge')
      .replace(/\bInserisco\b/gi, 'La proposta inserisce');
  }

  ['strengths', 'future_watchouts', 'warnings'].forEach((key) => {
    if (!Array.isArray(proposal[key])) return;
    proposal[key] = proposal[key].map((item) => (typeof item === 'string' ? normalizeImportNarrativeText(item) : item));
  });

  return proposal;
}

function importedKindToAssetBucket(kind) {
  const normalizedKind = typeof kind === 'string' ? kind.trim().toUpperCase() : '';
  if (!normalizedKind) return null;
  if (normalizedKind.startsWith('ETF_EQ') || normalizedKind === 'STOCK') return 'equities';
  if (normalizedKind.startsWith('ETF_BD') || normalizedKind === 'BOND') return 'bonds';
  if (normalizedKind.startsWith('ETF_CM') || normalizedKind === 'ETC') return 'commodities';
  if (normalizedKind.startsWith('ETF_MM')) return 'cash';
  return null;
}

function rebuildImportedProposalAllocation(proposal, universe) {
  const holdings = Array.isArray(proposal?.holdings) ? proposal.holdings : [];
  const universeByIsin = new Map(
    (Array.isArray(universe) ? universe : []).map((row) => [
      typeof row?.i === 'string' ? row.i.trim().toUpperCase() : '',
      row,
    ])
  );

  const totals = { equities: 0, bonds: 0, commodities: 0, cash: 0 };

  holdings.forEach((holding) => {
    const isin = typeof holding?.isin === 'string' ? holding.isin.trim().toUpperCase() : '';
    const kind = universeByIsin.get(isin)?.k;
    const bucket = importedKindToAssetBucket(kind);
    const weight = Number(holding?.weight || 0);

    if (!bucket || !(weight > 0)) return;
    totals[bucket] += weight;
  });

  return totals;
}

function refreshImportedProposalSummaryAllocation(proposal, contentLocale = 'it', universe = []) {
  if (!proposal || typeof proposal !== 'object' || !proposal.asset_allocation || typeof proposal.summary_en !== 'string') {
    return proposal;
  }

  const allocation = proposal.asset_allocation;
  const normalizedContentLocale = contentLocale === 'en' ? 'en' : 'it';
  const categoryByIsin = new Map(
    (Array.isArray(universe) ? universe : []).map((row) => [
      typeof row?.i === 'string' ? row.i.trim().toUpperCase() : '',
      typeof row?.cat === 'string' ? row.cat.trim().toUpperCase() : '',
    ])
  );
  const cryptoPct = (Array.isArray(proposal.holdings) ? proposal.holdings : []).reduce((sum, holding) => {
    const isin = typeof holding?.isin === 'string' ? holding.isin.trim().toUpperCase() : '';
    return categoryByIsin.get(isin) === 'ALT_CRYPTO_ETP_SAT' ? sum + Number(holding?.weight || 0) : sum;
  }, 0);
  const nonCryptoCommoditiesPct = Math.max(0, Number(allocation.commodities || 0) - cryptoPct);
  const allocationLabel =
    normalizedContentLocale === 'en'
      ? `Final allocation: ${allocation.equities}% equities, ${
          allocation.bonds
        }% bonds, ${nonCryptoCommoditiesPct}% commodities${cryptoPct > 0 ? `, ${cryptoPct}% crypto` : ''}, ${
          allocation.cash
        }% cash.`
      : `Allocazione finale: ${allocation.equities}% azioni, ${
          allocation.bonds
        }% obbligazioni, ${nonCryptoCommoditiesPct}% materie prime${cryptoPct > 0 ? `, ${cryptoPct}% crypto` : ''}, ${
          allocation.cash
        }% liquidità.`;
  const explicitAllocationPatterns = [
    /(?:l['’]allocazione finale\s+(?:è|e')|allocazione finale\s*:)\s*[^.]+\.?/i,
    /(?:the final allocation is|final allocation\s*:)\s*[^.]+\.?/i,
  ];
  const allocationTerms =
    normalizedContentLocale === 'en'
      ? [/equities/i, /bonds/i, /commodities/i, /cash/i]
      : [/azion/i, /obbligazion/i, /materie prime/i, /liquidit/i];

  const synchronizeAllocationText = (text, { ensurePresent = false } = {}) => {
    if (typeof text !== 'string') return text;

    for (const pattern of explicitAllocationPatterns) {
      if (pattern.test(text)) return text.replace(pattern, allocationLabel);
    }

    const sentences = text.match(/[^.!?]+[.!?]?/g) || [];
    const allocationSentenceIndex = sentences.findIndex(
      (sentence) => sentence.split('%').length - 1 >= 4 && allocationTerms.every((term) => term.test(sentence))
    );
    if (allocationSentenceIndex >= 0) {
      sentences[allocationSentenceIndex] = ` ${allocationLabel}`;
      return sentences.join('').trim();
    }

    return ensurePresent ? `${allocationLabel} ${text}`.trim() : text;
  };

  const holdingCount = Array.isArray(proposal.holdings) ? proposal.holdings.length : null;
  const synchronizeHoldingCountText = (text) => {
    if (typeof text !== 'string' || !Number.isInteger(holdingCount)) return text;
    const italianCount =
      /\b(?:un|uno|due|tre|quattro|cinque|sei|sette|otto|nove|dieci|undici|dodici|\d+)\s+strument(?:o|i)\b/gi;
    const englishCount =
      /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d+)\s+(?:instruments?|holdings?)\b/gi;
    const replacement =
      normalizedContentLocale === 'en'
        ? `${holdingCount} ${holdingCount === 1 ? 'instrument' : 'instruments'}`
        : `${holdingCount} ${holdingCount === 1 ? 'strumento' : 'strumenti'}`;
    return text.replace(italianCount, replacement).replace(englishCount, replacement);
  };

  const synchronizeAllocationComponents = (text) => {
    if (typeof text !== 'string') return text;
    if (
      /(?:portafoglio importat|baseline|allocazione iniziale|portafoglio iniziale|imported portfolio|initial allocation|previous portfolio)/i.test(
        text
      )
    ) {
      return text;
    }

    const isLetter = (character) =>
      typeof character === 'string' && character.toLocaleLowerCase() !== character.toLocaleUpperCase();
    const replacePercentagesBeforeTerms = (source, terms, value) => {
      let output = source;

      terms.forEach((term) => {
        let cursor = 0;
        while (cursor < output.length) {
          const lowerOutput = output.toLocaleLowerCase();
          const termIndex = lowerOutput.indexOf(term, cursor);
          if (termIndex < 0) break;

          const termEnd = termIndex + term.length;
          const hasWordBoundary = !isLetter(output[termIndex - 1]) && !isLetter(output[termEnd]);
          const percentIndex = lowerOutput.lastIndexOf('%', termIndex);
          const connector = percentIndex >= 0 ? lowerOutput.slice(percentIndex + 1, termIndex).trim() : null;
          if (hasWordBoundary && percentIndex >= 0 && ['', 'di', 'in'].includes(connector)) {
            let numberStart = percentIndex;
            while (numberStart > 0 && '0123456789.,'.includes(output[numberStart - 1])) numberStart -= 1;
            const numericToken = output.slice(numberStart, percentIndex).replace(',', '.');
            if (numericToken && Number.isFinite(Number(numericToken))) {
              output = `${output.slice(0, numberStart)}${value}${output.slice(percentIndex)}`;
              cursor = termEnd + String(value).length - numericToken.length;
              continue;
            }
          }

          cursor = termEnd;
        }
      });

      return output;
    };

    let synchronized = replacePercentagesBeforeTerms(
      text,
      ['azionario', 'azionaria', 'azioni', 'equities', 'equity'],
      allocation.equities
    );
    synchronized = replacePercentagesBeforeTerms(
      synchronized,
      ['obbligazionario', 'obbligazionaria', 'obbligazioni', 'bonds', 'bond'],
      allocation.bonds
    );
    synchronized = replacePercentagesBeforeTerms(synchronized, ['materie prime', 'commodities'], nonCryptoCommoditiesPct);
    synchronized = replacePercentagesBeforeTerms(synchronized, ['crypto'], cryptoPct);
    synchronized = replacePercentagesBeforeTerms(synchronized, ['liquidità', 'liquidita', 'cash'], allocation.cash);

    [...new Set(Object.values(allocation).map(String))].forEach((value) => {
      [`L'${value}%`, `L’${value}%`, `l'${value}%`, `l’${value}%`].forEach((article) => {
        synchronized = synchronized.split(article).join(`Il ${value}%`);
      });
    });
    return synchronized;
  };

  const synchronizeNarrativeText = (text, { ensureAllocation = false } = {}) =>
    synchronizeHoldingCountText(
      synchronizeAllocationComponents(synchronizeAllocationText(text, { ensurePresent: ensureAllocation }))
    );

  proposal.summary_en = synchronizeNarrativeText(proposal.summary_en, { ensureAllocation: true });
  if (typeof proposal.strategy_en === 'string') {
    proposal.strategy_en = synchronizeNarrativeText(proposal.strategy_en);
  }
  ['strengths', 'future_watchouts', 'warnings'].forEach((key) => {
    if (!Array.isArray(proposal[key])) return;
    proposal[key] = proposal[key].map((item) => synchronizeNarrativeText(item));
  });

  return proposal;
}

module.exports = {
  importedKindToAssetBucket,
  normalizeImportProposalNarrative,
  rebuildImportedProposalAllocation,
  refreshImportedProposalSummaryAllocation,
};
