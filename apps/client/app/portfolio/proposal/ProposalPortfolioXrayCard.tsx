"use client";

import { useEffect, useState } from "react";
import ProposalChartTooltip from "./ProposalChartTooltip";
import PortfolioDataSourcesNote from "@/components/portfolio/PortfolioDataSourcesNote";
import {
  fetchPortfolioXray,
  type PortfolioXrayResponse,
} from "@/services/portfolioService";
import { useUiCopy, useUiLocale } from "@/components/i18n/UiLocaleProvider";

function pct(value?: number | null) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return `${value.toFixed(1)}%`;
}

export default function ProposalPortfolioXrayCard({
  portfolioId,
}: {
  portfolioId?: string | null;
}) {
  const analysisCopy = useUiCopy().portfolioProposal.analysis;
  const copy = analysisCopy.xray;
  const { locale } = useUiLocale();
  const [data, setData] = useState<PortfolioXrayResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;

    async function load() {
      setLoading(true);
      setData(null);
      setError(null);
      try {
        const response = await fetchPortfolioXray({
          portfolioId,
        });
        if (alive) setData(response);
      } catch {
        if (alive) setError(copy.fallbackError);
      } finally {
        if (alive) setLoading(false);
      }
    }

    void load();
    return () => {
      alive = false;
    };
  }, [copy.fallbackError, portfolioId]);

  const companies = Array.isArray(data?.companyExposures)
    ? data.companyExposures.slice(0, 10)
    : [];
  const overlaps = Array.isArray(data?.overlaps) ? data.overlaps.slice(0, 5) : [];
  const calculatedAt = data?.computedAt
    ? new Intl.DateTimeFormat(locale === "it" ? "it-IT" : "en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }).format(new Date(data.computedAt))
    : null;

  return (
    <section className="w-full min-w-0 max-w-full rounded-[14px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)] p-3 shadow-[0_2px_8px_rgba(0,0,0,.28)] sm:p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-2">
          <div className="min-w-0">
            <div className="break-words text-lg font-semibold text-[var(--brand-text)]">
              {copy.title}
            </div>
            <p className="mt-1 text-sm font-medium text-[var(--brand-text-muted)]">
              {copy.subtitle}
            </p>
          </div>
          <ProposalChartTooltip text={copy.tooltip} />
        </div>
        {loading ? (
          <span className="text-xs font-semibold text-[var(--brand-text-muted)]">
            {analysisCopy.common.updating}
          </span>
        ) : null}
      </div>

      {error ? (
        <div className="mt-4 rounded-xl border border-[rgba(248,113,113,.28)] bg-[rgba(248,113,113,.10)] p-3 text-sm text-[#f87171]">
          {error}
        </div>
      ) : null}

      <PortfolioDataSourcesNote sources={data?.dataSources} />

      {data ? (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
            <div className="rounded-xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-4">
              <div className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--brand-text-dim)]">
                {copy.coverage}
              </div>
              <div className="mt-2 text-3xl font-extrabold text-[var(--brand-text)]">
                {pct(data.coveragePct)}
              </div>
              <p className="mt-2 max-w-2xl text-xs leading-5 text-[var(--brand-text-muted)]">
                {copy.coverageNote}
              </p>
            </div>
            <div className="rounded-xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-4 text-xs text-[var(--brand-text-muted)] sm:min-w-[180px]">
              <div>
                {copy.etfsAnalyzed}: {data.analyzedEtfs.length} ·{" "}
                {copy.directStocks}: {data.directEquitiesCount}
              </div>
              {calculatedAt ? (
                <div className="mt-2">
                  {copy.calculated} {calculatedAt}
                </div>
              ) : null}
            </div>
          </div>

          {data.coveragePct < 99.5 ? (
            <div className="mt-3 rounded-xl border border-[rgba(251,191,36,.22)] bg-[rgba(251,191,36,.08)] p-3 text-xs leading-5 text-[var(--brand-text-muted)]">
              {copy.partialData}
            </div>
          ) : null}

          {companies.length ? (
            <>
              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-4">
                  <div className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--brand-text-dim)]">
                    {copy.top5}
                  </div>
                  <div className="mt-2 text-2xl font-extrabold text-[var(--brand-text)]">
                    {pct(data.concentration.top5Pct)}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-4">
                  <div className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--brand-text-dim)]">
                    {copy.top10}
                  </div>
                  <div className="mt-2 text-2xl font-extrabold text-[var(--brand-text)]">
                    {pct(data.concentration.top10Pct)}
                  </div>
                </div>
              </div>

              <div className="mt-6">
                <h3 className="text-sm font-extrabold text-[var(--brand-text)]">
                  {copy.companies}
                </h3>
                <div className="mt-3 space-y-2 md:hidden">
                  {companies.map((company) => (
                    <div
                      key={`${company.name}-${company.symbol ?? ""}`}
                      className="rounded-xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-bold text-[var(--brand-text)]">
                            {company.name}
                          </div>
                          <div className="mt-1 text-xs text-[var(--brand-text-dim)]">
                            {company.symbol ?? "—"}
                          </div>
                        </div>
                        <div className="text-base font-extrabold text-[var(--brand-green)]">
                          {pct(company.totalPct)}
                        </div>
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-[var(--brand-text-muted)]">
                        <span>
                          {copy.direct}: {pct(company.directPct)}
                        </span>
                        <span>
                          {copy.throughEtfs}: {pct(company.viaEtfPct)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-3 hidden overflow-hidden rounded-xl border border-[var(--brand-line)] md:block">
                  <table className="w-full table-fixed border-collapse text-left">
                    <thead className="bg-[var(--brand-bg-card2)] text-xs uppercase tracking-[0.1em] text-[var(--brand-text-dim)]">
                      <tr>
                        <th className="w-[46%] px-4 py-3">{copy.company}</th>
                        <th className="px-3 py-3 text-right">{copy.direct}</th>
                        <th className="px-3 py-3 text-right">
                          {copy.throughEtfs}
                        </th>
                        <th className="px-4 py-3 text-right">{copy.total}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {companies.map((company) => (
                        <tr
                          key={`${company.name}-${company.symbol ?? ""}`}
                          className="border-t border-[var(--brand-line)] text-sm"
                        >
                          <td className="px-4 py-3">
                            <div className="truncate font-bold text-[var(--brand-text)]">
                              {company.name}
                            </div>
                            <div className="mt-0.5 text-xs text-[var(--brand-text-dim)]">
                              {company.symbol ?? "—"}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right text-[var(--brand-text-muted)]">
                            {pct(company.directPct)}
                          </td>
                          <td className="px-3 py-3 text-right text-[var(--brand-text-muted)]">
                            {pct(company.viaEtfPct)}
                          </td>
                          <td className="px-4 py-3 text-right font-extrabold text-[var(--brand-green)]">
                            {pct(company.totalPct)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="mt-6">
                <h3 className="text-sm font-extrabold text-[var(--brand-text)]">
                  {copy.overlap}
                </h3>
                {overlaps.length ? (
                  <div className="mt-3 grid gap-3 lg:grid-cols-2">
                    {overlaps.map((overlap) => (
                      <div
                        key={`${overlap.leftSymbol}-${overlap.rightSymbol}`}
                        className="rounded-xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-4"
                      >
                        <div className="text-sm font-bold text-[var(--brand-text)]">
                          {overlap.leftName} / {overlap.rightName}
                        </div>
                        <div className="mt-3 flex items-end justify-between gap-3">
                          <div className="text-xs leading-5 text-[var(--brand-text-muted)]">
                            {overlap.sharedCompanies} {copy.sharedCompanies}
                          </div>
                          <div className="text-xl font-extrabold text-[var(--brand-blue)]">
                            {pct(overlap.overlapPct)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 rounded-xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-4 text-sm text-[var(--brand-text-muted)]">
                    {copy.noOverlap}
                  </p>
                )}
              </div>
            </>
          ) : (
            <p className="mt-4 rounded-xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-4 text-sm leading-6 text-[var(--brand-text-muted)]">
              {copy.noCompanies}
            </p>
          )}
        </>
      ) : loading ? (
        <div className="mt-4 h-28 animate-pulse rounded-xl bg-[var(--brand-bg-card2)]" />
      ) : null}
    </section>
  );
}
