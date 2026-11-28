import type { ReactNode } from "react";
import type { UiLocale } from "@/lib/i18n/ui-copy";

export type PrintReportSection = {
  title: string;
  value: unknown;
};

export type PrintReportMetric = {
  label: string;
  value: ReactNode;
};

const INTERNAL_PRINT_KEYS = new Set([
  "categoryId",
  "classificationSource",
  "classificationConfidence",
  "marketData",
  "provider",
  "providerStatus",
  "inUniverse",
  "historicalAvailable",
  "historyPoints",
  "okSymbols",
  "skipped",
  "source",
  "method",
  "calc",
  "m",
  "taxonomy",
  "verification",
  "qty",
  "allocation",
  "weightPct",
]);

function isCustomerFacingKey(key: string) {
  return !INTERNAL_PRINT_KEYS.has(key);
}

export function hasPrintContent(value: unknown): boolean {
  if (value == null) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value === "boolean") return true;
  if (Array.isArray(value)) return value.some(hasPrintContent);
  if (typeof value === "object")
    return Object.values(value as Record<string, unknown>).some(hasPrintContent);
  return false;
}

function humanizeKey(key: string, locale: UiLocale) {
  const known: Record<string, { it: string; en: string }> = {
    summary: { it: "Sintesi", en: "Summary" },
    comment: { it: "Lettura", en: "Comment" },
    notes: { it: "Note", en: "Notes" },
    limitations: { it: "Limiti", en: "Limitations" },
    recommendations: { it: "Indicazioni", en: "Recommendations" },
    explanation: { it: "Spiegazione", en: "Explanation" },
    warnings: { it: "Avvertenze", en: "Warnings" },
    strategy: { it: "Strategia", en: "Strategy" },
    mode: { it: "Stato della valutazione", en: "Assessment status" },
    source: { it: "Origine", en: "Source" },
    verification: { it: "Verifica contabile", en: "Accounting check" },
    key_strength: { it: "Forza chiave", en: "Key strength" },
    key_strengths: { it: "Punti di forza", en: "Key strengths" },
    key_risk: { it: "Rischio chiave", en: "Key risk" },
    key_weaknesses: { it: "Punti da monitorare", en: "Weaknesses" },
    priority_action: { it: "Priorità", en: "Priority action" },
    impact_level: { it: "Livello di impatto", en: "Impact level" },
    asset_class_impact: { it: "Impatto per classe di attivo", en: "Asset-class impact" },
    equities: { it: "Azioni", en: "Equities" },
    bonds: { it: "Obbligazioni", en: "Bonds" },
    cash: { it: "Liquidità", en: "Cash" },
    commodities: { it: "Materie prime", en: "Commodities" },
    structured_products: {
      it: "Prodotti strutturati",
      en: "Structured products",
    },
    multi_asset: { it: "Multi-asset", en: "Multi-asset" },
    real_estate: { it: "Immobiliare", en: "Real estate" },
    other: { it: "Altre esposizioni", en: "Other exposures" },
    optimistic: { it: "Scenario favorevole", en: "Optimistic" },
    neutral: { it: "Scenario neutrale", en: "Neutral" },
    pessimistic: { it: "Scenario sfavorevole", en: "Pessimistic" },
    country_specific_warnings: { it: "Aree da monitorare", en: "Country warnings" },
    mitigation_tips: { it: "Possibili azioni", en: "Mitigation ideas" },
    risk_warning: { it: "Segnale di rischio", en: "Risk warning" },
    benchmark_deviation: { it: "Scostamento dal benchmark", en: "Benchmark deviation" },
    action: { it: "Azione", en: "Action" },
    rationale: { it: "Perché", en: "Rationale" },
    tradeoff: { it: "Compromesso", en: "Trade-off" },
    assessment: { it: "Valutazione", en: "Assessment" },
    level: { it: "Livello", en: "Level" },
    value: { it: "Valore", en: "Value" },
    confidence: { it: "Confidenza", en: "Confidence" },
    quantitative: { it: "Lettura quantitativa", en: "Quantitative view" },
    qualitative: { it: "Lettura qualitativa", en: "Qualitative view" },
    volatility: { it: "Volatilità", en: "Volatility" },
    observed_volatility_on_covered_weight: {
      it: "Volatilità osservata sulla quota coperta",
      en: "Volatility observed on covered weight",
    },
    concentration: { it: "Concentrazione", en: "Concentration" },
    currency_risk: { it: "Rischio valutario", en: "Currency risk" },
    quote_currency_distribution: {
      it: "Valute di quotazione osservate",
      en: "Observed quote currencies",
    },
    evidence_status: {
      it: "Copertura dell'evidenza",
      en: "Evidence coverage",
    },
    risk_level: { it: "Classificazione del rischio", en: "Risk classification" },
    equity_stress: { it: "Stress azionario", en: "Equity stress" },
    value_pct: { it: "Valore percentuale", en: "Percentage value" },
    fx_shock_5pct_pct: {
      it: "Impatto dello shock valutario",
      en: "Currency-shock impact",
    },
    region: { it: "Area geografica", en: "Region" },
    country: { it: "Paese", en: "Country" },
    item: { it: "Voce", en: "Item" },
    view: { it: "Vista", en: "View" },
    reported_values: { it: "Valori riportati", en: "Reported values" },
    interpretation: { it: "Come interpretarla", en: "How to interpret it" },
    informational_only: { it: "Solo informativa", en: "Informational only" },
    frozen_weight: { it: "Peso congelato", en: "Frozen weight" },
    modifiable_weight: { it: "Peso modificabile", en: "Modifiable weight" },
    frozen_holdings: { it: "Posizioni congelate", en: "Frozen holdings" },
    residual_limit_breaches: {
      it: "Limiti residui",
      en: "Residual limits",
    },
    profile_alignment: {
      it: "Allineamento al profilo",
      en: "Profile alignment",
    },
    missing_fields: { it: "Dati mancanti", en: "Missing data" },
    limit: { it: "Limite", en: "Limit" },
    required: { it: "Soglia", en: "Threshold" },
    resulting: { it: "Valore risultante", en: "Resulting value" },
    weight: { it: "Peso", en: "Weight" },
    instruments: { it: "Strumenti", en: "Instruments" },
    bucket: { it: "Fascia", en: "Band" },
    objective: { it: "Obiettivo", en: "Objective" },
    time_horizon: { it: "Orizzonte temporale", en: "Time horizon" },
    risk_profile: { it: "Profilo di rischio", en: "Risk profile" },
    risk_usage: { it: "Utilizzo del rischio", en: "Risk usage" },
    income_need: { it: "Esigenza di reddito", en: "Income need" },
    yield_preference: {
      it: "Preferenza di rendimento",
      en: "Yield preference",
    },
    base_currency: { it: "Valuta di riferimento", en: "Base currency" },
    invested_capital: { it: "Capitale investito", en: "Invested capital" },
    current_value: { it: "Valore corrente", en: "Current value" },
    performance_pct: {
      it: "Risultato percentuale",
      en: "Percentage performance",
    },
    performance_amount: { it: "Risultato", en: "Performance" },
    data_coverage: { it: "Copertura dati", en: "Data coverage" },
    risk_band: { it: "Fascia di rischio", en: "Risk band" },
    portfolio_volatility: {
      it: "Volatilità del portafoglio",
      en: "Portfolio volatility",
    },
    weighted_average_volatility: {
      it: "Volatilità media ponderata",
      en: "Weighted average volatility",
    },
    periodic_amount: {
      it: "Importo periodico",
      en: "Periodic amount",
    },
    frequency: { it: "Frequenza", en: "Frequency" },
    instrument: { it: "Strumento", en: "Instrument" },
    ticker: { it: "Ticker", en: "Ticker" },
    identifier: { it: "ISIN / ticker", en: "ISIN / ticker" },
    current_weight: { it: "Peso attuale", en: "Current weight" },
    proposed_weight: { it: "Peso proposto", en: "Proposed weight" },
    change: { it: "Variazione", en: "Change" },
    amount_change: { it: "Variazione indicativa", en: "Indicative change" },
    source_portfolio_id: { it: "ID portafoglio sorgente", en: "Source portfolio ID" },
    horizon: { it: "Orizzonte utilizzato", en: "Horizon used" },
    esg_preferences: { it: "Preferenze ESG", en: "ESG preferences" },
    external_wealth_considered: { it: "Patrimonio esterno considerato", en: "External wealth considered" },
    classified_equity_weight: { it: "ETF azionari classificati", en: "Classified equity ETFs" },
    structured_products_weight: { it: "Prodotti strutturati congelati", en: "Frozen structured products" },
    structured_products_economic_sensitivity: {
      it: "Sensibilità economica dei prodotti strutturati",
      en: "Structured-product economic sensitivity",
    },
    one_way_turnover: { it: "Turnover unidirezionale stimato", en: "Estimated one-way turnover" },
    estimated_amount: { it: "Controvalore indicativo", en: "Indicative amount" },
    costs_taxes_spreads_and_market_movements: {
      it: "Costi, fiscalità, spread e mercato",
      en: "Costs, taxes, spreads and market movements",
    },
    early_exit_terms: { it: "Condizioni di uscita anticipata", en: "Early exit terms" },
    reason: { it: "Motivo del congelamento", en: "Freeze reason" },
    estimated_impact_pct: { it: "Impatto stimato", en: "Estimated impact" },
    estimated_impact_range: { it: "Intervallo stimato", en: "Estimated range" },
    estimated_portfolio_impact: {
      it: "Impatto stimato sul portafoglio",
      en: "Estimated portfolio impact",
    },
    estimated_portfolio_impact_range: {
      it: "Intervallo di impatto stimato",
      en: "Estimated portfolio impact range",
    },
    equity_market_crash_impact: {
      it: "Impatto di un ribasso azionario",
      en: "Equity market crash impact",
    },
    concentration_index: {
      it: "Indice di concentrazione",
      en: "Concentration index",
    },
    portfolio_resilience_score: {
      it: "Resilienza quantitativa",
      en: "Quantitative resilience",
    },
    qualitative_resilience_score: {
      it: "Resilienza qualitativa",
      en: "Qualitative resilience",
    },
    annualized_volatility: {
      it: "Volatilità annualizzata",
      en: "Annualised volatility",
    },
    expected_shortfall_95: {
      it: "Perdita attesa nello scenario severo",
      en: "Expected shortfall (95%)",
    },
    impact_of_5pct_depreciation_largest_fx: {
      it: "Impatto di uno shock valutario del 5%",
      en: "Impact of a 5% currency shock",
    },
    execution_blocked: {
      it: "Esecuzione bloccata",
      en: "Execution blocked",
    },
    assessment_suspended_insufficient_data: {
      it: "Sospesa per dati insufficienti",
      en: "Suspended due to insufficient data",
    },
    constrained_alternative: {
      it: "Proposta alternativa vincolata",
      en: "Constrained alternative proposal",
    },
    missing_contract_terms: {
      it: "Dati contrattuali mancanti",
      en: "Missing contractual data",
    },
    issuer: { it: "Emittente", en: "Issuer" },
    maturity: { it: "Scadenza", en: "Maturity" },
    payoff: { it: "Payoff", en: "Payoff" },
    barrier: { it: "Barriera", en: "Barrier" },
    exit_conditions: { it: "Condizioni di uscita", en: "Exit conditions" },
  };
  const match = known[key];
  if (match) return match[locale];
  const readable = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .trim();
  return readable ? readable.charAt(0).toUpperCase() + readable.slice(1) : key;
}

function formatPrimitive(value: string | number | boolean, locale: UiLocale) {
  if (typeof value === "boolean")
    return value
      ? locale === "it"
        ? "Sì"
        : "Yes"
      : locale === "it"
        ? "No"
        : "No";
  if (typeof value === "number")
    return value.toLocaleString(locale === "it" ? "it-IT" : "en-GB", {
      maximumFractionDigits: 3,
    });
  const normalized = value.trim().toLowerCase();
  const knownValues: Record<string, { it: string; en: string }> = {
    growth: { it: "Crescita", en: "Growth" },
    preservation: { it: "Conservazione del capitale", en: "Capital preservation" },
    income: { it: "Reddito", en: "Income" },
    over_7_years: { it: "Oltre 7 anni", en: "Over 7 years" },
    under_3_years: { it: "Meno di 3 anni", en: "Under 3 years" },
    "3_to_7_years": { it: "Da 3 a 7 anni", en: "3 to 7 years" },
    low: { it: "Bassa", en: "Low" },
    medium: { it: "Media", en: "Medium" },
    moderate: { it: "Moderata", en: "Moderate" },
    high: { it: "Alta", en: "High" },
    not_measurable: { it: "Non misurabile", en: "Not measurable" },
    "not measurable": { it: "Non misurabile", en: "Not measurable" },
    na: { it: "Non disponibile", en: "Not available" },
    "n/a": { it: "Non disponibile", en: "Not available" },
    unavailable: { it: "Non disponibile", en: "Unavailable" },
    unknown: { it: "Non disponibile", en: "Unknown" },
    partial: { it: "Parziale", en: "Partial" },
    complete: { it: "Completa", en: "Complete" },
    review: { it: "Da rivedere", en: "Review" },
    maintenance: { it: "Monitoraggio", en: "Maintenance" },
    no_action: { it: "Nessuna azione necessaria", en: "No action required" },
    assessment_suspended_insufficient_data: {
      it: "Sospesa per dati insufficienti",
      en: "Suspended due to insufficient data",
    },
    constrained_alternative: {
      it: "Proposta alternativa vincolata",
      en: "Constrained alternative proposal",
    },
    partial_with_residual_limits: {
      it: "Parziale, con limiti residui",
      en: "Partial, with residual limits",
    },
    partial_subject_to_frozen_sleeve: {
      it: "Parziale per componente congelata",
      en: "Partial due to frozen sleeve",
    },
    not_measurable_subject_to_frozen_sleeve: {
      it: "Non misurabile per componente congelata",
      en: "Not measurable due to frozen sleeve",
    },
    not_assessed: { it: "Non valutato", en: "Not assessed" },
    missing_contract_data: { it: "Dati contrattuali mancanti", en: "Missing contractual data" },
    classification_unavailable: { it: "Classificazione non disponibile", en: "Classification unavailable" },
    classification_unverified: { it: "Classificazione non verificata", en: "Classification unverified" },
    price_currency_unavailable: { it: "Valuta di valorizzazione non disponibile", en: "Pricing currency unavailable" },
    holding_value_unavailable: { it: "Valorizzazione non disponibile", en: "Holding value unavailable" },
    max_equity_pct: {
      it: "Azionario massimo",
      en: "Maximum equity",
    },
    max_commodities_pct: {
      it: "Materie prime massime",
      en: "Maximum commodities",
    },
    min_liquidity_pct: {
      it: "Liquidità minima",
      en: "Minimum liquidity",
    },
    max_single_asset_pct: {
      it: "Peso massimo per strumento",
      en: "Maximum instrument weight",
    },
    candidate_cap_pct: {
      it: "Limite specifico dello strumento",
      en: "Instrument-specific limit",
    },
    defensive: { it: "Difensivo", en: "Defensive" },
    conservative: { it: "Prudente", en: "Conservative" },
    balanced: { it: "Bilanciato", en: "Balanced" },
    dynamic: { it: "Dinamico", en: "Dynamic" },
    aggressive: { it: "Aggressivo", en: "Aggressive" },
    accumulation: { it: "Accumulazione", en: "Accumulation" },
    distribution: { it: "Distribuzione", en: "Distribution" },
    issuer: { it: "Emittente", en: "Issuer" },
    maturity: { it: "Scadenza", en: "Maturity" },
    payoff: { it: "Struttura del payoff", en: "Payoff structure" },
    barrier: { it: "Barriera", en: "Barrier" },
    exit_conditions: { it: "Condizioni di uscita", en: "Exit conditions" },
  };
  let translated = knownValues[normalized]?.[locale] ?? value;
  if (locale === "it") {
    translated = translated
      .replace(/\basset class\b/gi, "classi di attivo")
      .replace(
        /non dispone di look-through valutario sottostante/gi,
        "non dispone dell'analisi delle valute sottostanti",
      )
      .replace(
        /il look-through valutario è incompleto/gi,
        "l'analisi delle valute sottostanti è incompleta",
      )
      .replace(
        /il look-through valutario sottostante/gi,
        "l'analisi delle valute sottostanti",
      )
      .replace(
        /il look-through valutario/gi,
        "l'analisi delle valute sottostanti",
      )
      .replace(
        /look-through valutario sottostante/gi,
        "analisi delle valute sottostanti",
      )
      .replace(/look-through valutario/gi, "analisi delle valute sottostanti");
  }
  return translated.replace(/(\d)([.,])(?=\d)/g, "$1$2\u2060");
}

export function PrintStructuredValue({
  value,
  locale,
  depth = 0,
}: {
  value: unknown;
  locale: UiLocale;
  depth?: number;
}) {
  if (!hasPrintContent(value)) return null;

  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return (
      <p className="whitespace-pre-line text-[9.5px] leading-[1.55] text-[#334155]">
        {formatPrimitive(value, locale)}
      </p>
    );
  }

  if (Array.isArray(value)) {
    const items = value.filter(hasPrintContent);
    const flatRows = items.every((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return false;
      return Object.values(item as Record<string, unknown>).every(
        (nested) =>
          nested == null ||
          typeof nested === "string" ||
          typeof nested === "number" ||
          typeof nested === "boolean",
      );
    });
    const tableKeys = flatRows
      ? Array.from(
          new Set(
            items.flatMap((item) =>
              Object.keys(item as Record<string, unknown>).filter(
                isCustomerFacingKey,
              ),
            ),
          ),
        ).filter((key) =>
          items.some((item) =>
            hasPrintContent((item as Record<string, unknown>)[key]),
          ),
        )
      : [];
    const isEditorialList = tableKeys.some((key) =>
      ["action", "rationale", "tradeoff"].includes(key),
    );
    const isHoldingsComparison = [
      "instrument",
      "identifier",
      "current_weight",
      "proposed_weight",
      "change",
      "amount_change",
    ].every((key) => tableKeys.includes(key));

    if (
      flatRows &&
      tableKeys.length > 0 &&
      (tableKeys.length <= 5 || isHoldingsComparison) &&
      !isEditorialList
    ) {
      return (
        <table
          className={`w-full table-fixed border-collapse text-left ${
            isHoldingsComparison ? "text-[7.2px]" : "text-[8.5px]"
          }`}
        >
          <thead>
            <tr className="border-y border-[#cbd5e1] bg-[#f8fafc] text-[#475569]">
              {tableKeys.map((key) => (
                <th
                  key={key}
                  className={`font-extrabold uppercase tracking-[0.08em] ${
                    isHoldingsComparison ? "break-words px-1.5 py-1.5" : "px-2.5 py-2"
                  }`}
                >
                  {humanizeKey(key, locale)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((item, index) => {
              const row = item as Record<string, unknown>;
              return (
                <tr
                  key={index}
                  className="print-avoid-break border-b border-[#e2e8f0]"
                >
                  {tableKeys.map((key) => (
                    <td
                      key={key}
                      className={`align-top text-[#334155] ${
                        isHoldingsComparison ? "break-words px-1.5 py-1.5" : "px-2.5 py-2"
                      }`}
                    >
                      {row[key] == null
                        ? "—"
                        : formatPrimitive(
                            row[key] as string | number | boolean,
                            locale,
                          )}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      );
    }

    return (
      <div className="space-y-2.5">
        {items.map((item, index) => (
          <div
            key={index}
            className={
              typeof item === "object" && item !== null
                ? "print-avoid-break border-l-[3px] border-[#00a86b] bg-[#f8fafc] px-3 py-2.5"
                : "print-avoid-break flex items-start gap-2 text-[9.5px] leading-[1.55] text-[#334155]"
            }
          >
            {typeof item !== "object" || item === null ? (
              <span className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#00a86b]" />
            ) : null}
            <div className="min-w-0 flex-1">
              <PrintStructuredValue value={item} locale={locale} depth={depth + 1} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).filter(
      ([key, nested]) => isCustomerFacingKey(key) && hasPrintContent(nested),
    );
    return (
      <div
        className={
          depth === 0
            ? "grid grid-cols-2 gap-x-6 gap-y-2"
            : "divide-y divide-[#e2e8f0]"
        }
      >
        {entries.map(([key, nested]) => (
          <div
            key={key}
            className={
              depth === 0
                ? "print-avoid-break border-t border-[#cbd5e1] py-2"
                : "print-avoid-break py-2"
            }
          >
            <div className="mb-1 text-[7.5px] font-extrabold uppercase tracking-[0.1em] text-[#64748b]">
              {humanizeKey(key, locale)}
            </div>
            <PrintStructuredValue value={nested} locale={locale} depth={depth + 1} />
          </div>
        ))}
      </div>
    );
  }

  return null;
}

function formatDate(value: string | null | undefined, locale: UiLocale) {
  const date = value ? new Date(value) : new Date();
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
  return new Intl.DateTimeFormat(locale === "it" ? "it-IT" : "en-GB", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(safeDate);
}

export default function UnmattStructuredPrintReport({
  locale,
  eyebrow,
  title,
  description,
  documentId,
  updatedAt,
  metrics = [],
  sections,
  disclaimer,
}: {
  locale: UiLocale;
  eyebrow: string;
  title: string;
  description?: string;
  documentId?: string | null;
  updatedAt?: string | null;
  metrics?: PrintReportMetric[];
  sections: PrintReportSection[];
  disclaimer?: string;
}) {
  const visibleSections = sections.filter((section) =>
    hasPrintContent(section.value),
  );

  return (
    <article className="print-report-only text-[#111827]">
      <header className="flex items-start justify-between gap-8 border-b-2 border-[#111827] pb-5">
        <div>
          <div className="text-[25px] font-black tracking-[-0.04em]">
            <span className="mr-2 text-[#00a86b]">●</span>
            unmatt
          </div>
          <div className="mt-1 text-[10px] font-bold uppercase tracking-[0.16em] text-[#64748b]">
            {locale === "it" ? "Capire, costruire, decidere" : "Understand, build, decide"}
          </div>
        </div>
        <div className="text-right text-[10px] leading-5 text-[#64748b]">
          <div>
            {locale === "it" ? "Aggiornato il" : "Updated"}{" "}
            {formatDate(updatedAt, locale)}
          </div>
          {documentId ? <div>ID {documentId}</div> : null}
        </div>
      </header>

      <section className="mt-7">
        <div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#00a86b]">
          {eyebrow}
        </div>
        <h1 className="mt-2 text-[28px] font-black tracking-[-0.035em]">{title}</h1>
        {description ? (
          <p className="mt-3 max-w-[680px] text-[11px] leading-5 text-[#475569]">
            {description}
          </p>
        ) : null}
      </section>

      {metrics.length ? (
        <section
          className={`print-avoid-break mt-6 grid gap-3 ${
            metrics.length >= 3 ? "grid-cols-3" : "grid-cols-2"
          }`}
        >
          {metrics.map((metric) => (
            <div
              key={metric.label}
              className="rounded-[8px] border border-[#d7dce5] bg-[#f8fafc] p-4"
            >
              <div className="text-[8px] font-extrabold uppercase tracking-[0.1em] text-[#64748b]">
                {metric.label}
              </div>
              <div className="mt-2 text-[16px] font-black">{metric.value}</div>
            </div>
          ))}
        </section>
      ) : null}

      <div className="mt-6 space-y-4">
        {visibleSections.map((section, index) => (
          <section key={`${section.title}-${index}`}>
            <h2 className="mb-2 border-b border-[#cbd5e1] pb-1.5 text-[14px] font-black">
              {section.title}
            </h2>
            <PrintStructuredValue value={section.value} locale={locale} />
          </section>
        ))}
      </div>

      <footer className="mt-3 border-t border-[#cbd5e1] pt-2 text-[8px] leading-3.5 text-[#64748b]">
        {disclaimer ??
          (locale === "it"
            ? "Documento informativo: non costituisce un ordine di acquisto o vendita né una raccomandazione personalizzata. Verifica dati, strumenti, costi, fiscalità e condizioni applicabili prima di operare."
            : "Informational document only. It is not a buy or sell order or a personalised recommendation. Verify data, instruments, costs, taxation and applicable conditions before trading.")}
      </footer>
    </article>
  );
}
