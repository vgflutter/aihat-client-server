import { getUiCopy, type UiLocale } from "@/lib/i18n/ui-copy";
import { formatDisplayWeight } from "@/lib/portfolio/display-allocation";
import type { PortfolioExecution } from "@/types/portfolio";
import {
  hasPrintContent,
  PrintStructuredValue,
  type PrintReportSection,
} from "@/components/portfolio/UnmattStructuredPrintReport";

type PrintHolding = {
  isin: string;
  name: string;
  symbol?: string | null;
  weight: number;
  displayWeightPct?: number | null;
  amount?: number;
  category?: string;
};

type AllocationRow = {
  key: string;
  label: string;
  value: number;
};

type ProductCost = {
  annualRatePct?: unknown;
  annualAmount?: unknown;
  currency?: unknown;
  coveragePct?: unknown;
} | null;

function finiteNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function formatPercent(value: number, locale: UiLocale, digits = 1) {
  return `${value.toLocaleString(locale === "it" ? "it-IT" : "en-GB", {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  })}%`;
}

function formatMoney(value: number | undefined, currency: string, locale: UiLocale) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat(locale === "it" ? "it-IT" : "en-GB", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(value);
}

function formatDate(value: string | null | undefined, locale: UiLocale) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(locale === "it" ? "it-IT" : "en-GB", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(date);
}

export default function PortfolioBrokerPrintReport({
  locale,
  portfolioId,
  baseCurrency,
  totalAmount,
  updatedAt,
  holdings,
  allocationRows,
  productCost,
  execution,
  residualCash = null,
  totalWeight = null,
  limitations = [],
  sections = [],
}: {
  locale: UiLocale;
  portfolioId?: string | null;
  baseCurrency: string;
  totalAmount?: number;
  updatedAt?: string | null;
  holdings: PrintHolding[];
  allocationRows: AllocationRow[];
  productCost: ProductCost;
  execution?: PortfolioExecution | null;
  residualCash?: { weight: number; amount: number } | null;
  totalWeight?: number | null;
  limitations?: string[];
  sections?: PrintReportSection[];
}) {
  const it = locale === "it";
  const copy = getUiCopy(locale).portfolioProposal.instruments;
  const annualRatePct = finiteNumber(productCost?.annualRatePct);
  const annualAmount = finiteNumber(productCost?.annualAmount);
  const costCoveragePct = finiteNumber(productCost?.coveragePct);
  const showProductCost =
    annualRatePct != null &&
    costCoveragePct != null &&
    costCoveragePct >= 90;
  const costCurrency =
    typeof productCost?.currency === "string" && productCost.currency.trim()
      ? productCost.currency.trim().toUpperCase()
      : baseCurrency;

  return (
    <article className="print-report-only text-[#111827]">
      <header className="flex items-start justify-between gap-8 border-b-2 border-[#111827] pb-5">
        <div>
          <div className="text-[25px] font-black tracking-[-0.04em]">
            <span className="mr-2 text-[#00a86b]">●</span>
            unmatt
          </div>
          <div className="mt-1 text-[10px] font-bold uppercase tracking-[0.16em] text-[#64748b]">
            {it ? "Capire, costruire, decidere" : "Understand, build, decide"}
          </div>
        </div>
        <div className="text-right text-[10px] leading-5 text-[#64748b]">
          <div>{it ? "Aggiornato il" : "Updated"} {formatDate(updatedAt, locale)}</div>
          {portfolioId ? <div>ID {portfolioId}</div> : null}
        </div>
      </header>

      <section className="mt-6">
        <div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#00a86b]">
          {it ? "Portafoglio ricostruito da condividere" : "Reconstructed portfolio to share"}
        </div>
        <h1 className="mt-2 text-[28px] font-black tracking-[-0.035em]">
          {it ? "Portafoglio attuale ricostruito" : "Reconstructed current portfolio"}
        </h1>
        <p className="mt-3 max-w-[680px] text-[11px] leading-5 text-[#475569]">
          {it
            ? "Ricostruzione delle posizioni presenti nel documento bancario importato. Pesi e importi sono verificati sulla stessa base contabile; la classificazione indica la categoria prevalente dello strumento e non sostituisce l'analisi delle esposizioni economiche sottostanti."
            : "Reconstruction of the positions found in the imported bank document. Weights and amounts are checked against the same accounting basis; instrument classification does not replace an analysis of the underlying economic exposures."}
        </p>
      </section>

      <section className="print-avoid-break mt-6 grid grid-cols-2 gap-4">
        <div className="rounded-[8px] border border-[#d7dce5] bg-[#f8fafc] p-4">
          <div className="text-[9px] font-extrabold uppercase tracking-[0.12em] text-[#64748b]">
            {it ? "Capitale di riferimento" : "Reference capital"}
          </div>
          <div className="mt-2 text-[19px] font-black">
            {formatMoney(totalAmount, baseCurrency, locale)}
          </div>
        </div>
        <div className="rounded-[8px] border border-[#d7dce5] bg-[#f8fafc] p-4">
          <div className="text-[9px] font-extrabold uppercase tracking-[0.12em] text-[#64748b]">
            {it ? "Valuta base" : "Base currency"}
          </div>
          <div className="mt-2 text-[19px] font-black">{baseCurrency}</div>
        </div>
      </section>

      <section className="print-avoid-break mt-6">
        <h2 className="text-[15px] font-black">
          {it ? "Classificazione per tipologia di strumento" : "Classification by instrument type"}
        </h2>
        <div className="mt-3 grid grid-cols-4 gap-2">
          {allocationRows.map((row) => (
            <div key={row.key} className="rounded-[7px] border border-[#d7dce5] p-3">
              <div className="text-[9px] font-bold text-[#64748b]">{row.label}</div>
              <div className="mt-1 text-[16px] font-black">
                {formatDisplayWeight(row.value, locale)}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-6">
        <h2 className="text-[15px] font-black">
          {it ? "Posizioni ricostruite" : "Reconstructed positions"}
        </h2>
        <table className="mt-3 w-full table-fixed border-collapse text-left text-[8.5px]">
          <thead>
            <tr className="border-y border-[#cbd5e1] bg-[#f8fafc] text-[#475569]">
              <th className="w-[34%] px-3 py-2 font-extrabold">
                {it ? "Strumento" : "Instrument"}
              </th>
              <th className="w-[18%] px-3 py-2 font-extrabold">
                {it ? "Tipologia" : "Type"}
              </th>
              <th className="w-[19%] px-3 py-2 font-extrabold">ISIN / ticker</th>
              <th className="w-[11%] px-3 py-2 text-right font-extrabold">
                {copy.weight}
              </th>
              <th className="w-[18%] px-3 py-2 text-right font-extrabold">
                {it ? "Importo" : "Amount"}
              </th>
            </tr>
          </thead>
          <tbody>
            {holdings.map((holding) => (
              <tr key={holding.isin} className="print-avoid-break border-b border-[#e5e7eb]">
                <td className="px-3 py-2 font-bold">{holding.name}</td>
                <td className="px-3 py-2 text-[#475569]">
                  {holding.category ?? "—"}
                </td>
                <td className="px-3 py-2 text-[#475569]">
                  <div>{holding.isin}</div>
                  {holding.symbol ? <div className="mt-0.5">{holding.symbol}</div> : null}
                </td>
                <td className="px-3 py-2 text-right font-bold">
                  {formatDisplayWeight(holding.displayWeightPct === undefined ? holding.weight : holding.displayWeightPct, locale)}
                </td>
                <td className="px-3 py-2 text-right font-bold">
                  {formatMoney(holding.amount, baseCurrency, locale)}
                </td>
              </tr>
            ))}
            {residualCash ? (
              <tr className="print-avoid-break border-b border-[#e5e7eb]">
                <td className="px-3 py-2 font-bold">{copy.residualCash}</td>
                <td className="px-3 py-2 text-[#475569]">{it ? "Liquidità" : "Cash"}</td>
                <td className="px-3 py-2">—</td>
                <td className="px-3 py-2 text-right font-bold">{formatDisplayWeight(residualCash.weight, locale)}</td>
                <td className="px-3 py-2 text-right font-bold">{formatMoney(residualCash.amount, baseCurrency, locale)}</td>
              </tr>
            ) : null}
          </tbody>
          {totalWeight !== null ? (
            <tfoot>
              <tr className="border-t border-[#cbd5e1] font-bold">
                <td colSpan={3} className="px-3 py-2">{copy.totalWeight}</td>
                <td className="px-3 py-2 text-right">{formatDisplayWeight(totalWeight, locale)}</td>
                <td className="px-3 py-2 text-right">{formatMoney(totalAmount, baseCurrency, locale)}</td>
              </tr>
            </tfoot>
          ) : null}
        </table>
        <div className="mt-3 rounded-[7px] border border-[#d7dce5] bg-[#f8fafc] px-3 py-2 text-[9px] text-[#475569]">
          {totalWeight === null ? copy.weightUnavailable : copy.weightHelp}
          {execution?.complete ? <div>{copy.executionNote}</div> : null}
        </div>
      </section>

      {showProductCost ? (
        <section className="print-avoid-break mt-5 rounded-[8px] border border-[#d7dce5] bg-[#f8fafc] p-4">
          <h2 className="text-[13px] font-black">
            {it ? "Costi annui stimati con copertura sufficiente" : "Estimated annual costs with sufficient coverage"}
          </h2>
          <div className="mt-2 flex gap-8 text-[11px]">
            <span>
              {it ? "Incidenza" : "Rate"}:{" "}
              <strong>{formatPercent(annualRatePct, locale, 2)}</strong>
            </span>
            {annualAmount != null ? (
              <span>
                {it ? "Stima" : "Estimate"}:{" "}
                <strong>{formatMoney(annualAmount, costCurrency, locale)}</strong>
              </span>
            ) : null}
            <span>
              {it ? "Copertura" : "Coverage"}:{" "}
              <strong>{formatPercent(costCoveragePct, locale, 0)}</strong>
            </span>
          </div>
        </section>
      ) : null}

      {sections
        .filter((section) => hasPrintContent(section.value))
        .map((section, index) => (
          <section key={`${section.title}-${index}`} className="mt-5">
            <h2 className="mb-3 border-b border-[#cbd5e1] pb-2 text-[15px] font-black">
              {section.title}
            </h2>
            <PrintStructuredValue value={section.value} locale={locale} />
          </section>
        ))}

      {limitations.length > 0 ? (
        <section className="print-avoid-break mt-5 rounded-[8px] border border-[#d7dce5] bg-[#f8fafc] p-4">
          <h2 className="text-[13px] font-black">
            {it ? "Perimetro e limiti del documento" : "Document scope and limitations"}
          </h2>
          <ul className="mt-2 space-y-1.5 text-[9.5px] leading-4 text-[#475569]">
            {limitations.map((limitation) => (
              <li key={limitation} className="flex gap-2">
                <span className="text-[#00a86b]">•</span>
                <span>{limitation}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <footer className="print-avoid-break mt-5 border-t border-[#cbd5e1] pt-3 text-[8.5px] leading-4 text-[#64748b]">
        <p>
          {it
            ? "Documento informativo, non costituisce un ordine di acquisto o vendita né una raccomandazione personalizzata. Importi e pesi sono indicativi. Prima di operare, verifica con la banca o il broker la corretta linea di quotazione, la disponibilità degli strumenti, prezzi, quantità, commissioni, fiscalità e ogni altra condizione applicabile."
            : "Informational document only. It is not a buy or sell order or a personalised recommendation. Amounts and weights are indicative. Before trading, ask your bank or broker to verify the correct listing, instrument availability, prices, quantities, fees, taxation and all other applicable conditions."}
        </p>
      </footer>
    </article>
  );
}
