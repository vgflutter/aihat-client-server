"use client";

import { ArrowRight } from "@phosphor-icons/react";
import Link from "next/link";
import BrandProgressBar from "@/components/BrandProgressBar";
import { BRAND, UI_CLS } from "@/lib/brand";

export type InstrumentTableBadge = {
  label: string;
  color: string;
  background?: string;
  showDot?: boolean;
};

type InstrumentTableMetric = {
  label: string;
  value: string;
  accent?: string;
};

export type InstrumentTableRow = {
  id: string;
  name: string;
  subtitle?: string | null;
  compositionBadges: InstrumentTableBadge[];
  compositionValue?: string | null;
  needBadge?: InstrumentTableBadge | null;
  investedAmount: string;
  extraMetrics?: InstrumentTableMetric[];
  actionLabel: string;
  href?: string | null;
  onOpen?: () => void;
};

type InstrumentRowsTableProps = {
  columns: {
    name: string;
    composition: string;
    need: string;
    investedAmount: string;
  };
  rows: InstrumentTableRow[];
  emptyLabel: string;
  loadingLabel?: string;
  loading?: boolean;
  className?: string;
};

function Badge({ badge }: { badge: InstrumentTableBadge }) {
  return (
    <span
      className="inline-flex max-w-full items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-bold leading-none"
      style={{
        color: badge.color,
        backgroundColor: badge.background ?? `${badge.color}18`,
        borderColor: `${badge.color}33`,
      }}
    >
      {badge.showDot ? (
        <span
          className="h-1.5 w-1.5 shrink-0 rounded-full"
          style={{ backgroundColor: badge.color }}
          aria-hidden
        />
      ) : null}
      <span className="truncate">{badge.label}</span>
    </span>
  );
}

function MetricCell({ metric }: { metric: InstrumentTableMetric }) {
  return (
    <div className="min-w-0">
      <div
        className="truncate text-[12.5px] font-extrabold text-[var(--brand-text)]"
        style={{ color: metric.accent ?? BRAND.text }}
      >
        {metric.value}
      </div>
    </div>
  );
}

function MobileMetric({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: string;
}) {
  return (
    <div className="min-w-0 rounded-[10px] border border-[var(--brand-line)] bg-[rgba(13,15,20,.42)] px-3 py-2">
      <p className="truncate text-[9px] font-extrabold uppercase tracking-[0.12em] text-[var(--brand-text-dim)]">
        {label}
      </p>
      <p
        className="mt-1 truncate text-[13px] font-extrabold text-[var(--brand-text)]"
        style={{ color: accent ?? BRAND.text }}
      >
        {value}
      </p>
    </div>
  );
}

function ActionControl({
  row,
  className,
}: {
  row: InstrumentTableRow;
  className: string;
}) {
  const icon = (
    <span
      className="inline-flex h-8 w-8 items-center justify-center rounded-[7px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] text-[var(--brand-text-muted)] transition hover:border-[var(--brand-green)] hover:bg-[var(--brand-green)] hover:text-black"
      title={row.actionLabel}
    >
      <ArrowRight size={16} weight="bold" aria-hidden />
    </span>
  );

  if (row.onOpen) {
    return (
      <button
        type="button"
        onClick={row.onOpen}
        className={className}
        aria-label={row.actionLabel}
      >
        {icon}
      </button>
    );
  }

  if (row.href) {
    return (
      <Link href={row.href} className={className} aria-label={row.actionLabel}>
        {icon}
      </Link>
    );
  }

  return <div className={className}>{row.actionLabel ? icon : null}</div>;
}

export default function InstrumentRowsTable({
  columns,
  rows,
  emptyLabel,
  loadingLabel,
  loading = false,
  className = "",
}: InstrumentRowsTableProps) {
  const hasExtraMetrics = rows.some((row) => (row.extraMetrics ?? []).length > 0);
  const tableMinWidth = hasExtraMetrics ? "min-w-[1080px]" : "min-w-[720px]";
  const headerCellClassName =
    "px-3 pb-2 text-left text-[9px] font-extrabold uppercase tracking-[0.14em] text-[var(--brand-text-dim)]";
  const bodyCellClassName =
    "border-b border-[var(--brand-line)] px-3 py-3 align-middle";
  const actionBodyCellClassName =
    "border-b border-[var(--brand-line)] px-2 py-3 align-middle";
  const actionCellClassName = "flex items-center justify-center";
  const metricLabels = rows[0]?.extraMetrics ?? [];
  const colWidths = hasExtraMetrics
    ? ["21%", "12%", "9%", "12%", "12%", "12%", "14%", "8%"]
    : ["31%", "18%", "14%", "25%", "12%"];

  return (
    <div className={className}>
      <div className="space-y-3 md:hidden">
        {loading ? (
          <div className={`space-y-3 rounded-[14px] border border-[var(--brand-line)] bg-[rgba(19,22,30,.52)] px-4 py-4 ${UI_CLS.cardBodyTight}`}>
            <div>{loadingLabel ?? emptyLabel}</div>
            <BrandProgressBar
              size="sm"
              label={loadingLabel ?? emptyLabel}
            />
          </div>
        ) : null}

        {!loading && rows.length === 0 ? (
          <div className={`rounded-[14px] border border-[var(--brand-line)] bg-[rgba(19,22,30,.52)] px-4 py-4 ${UI_CLS.cardBodyTight}`}>
            {emptyLabel}
          </div>
        ) : null}

        {!loading
          ? rows.map((row) => (
            <div
              key={row.id}
              className="rounded-[14px] border border-[var(--brand-line)] bg-[rgba(19,22,30,.62)] p-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate text-[14px] font-extrabold leading-tight text-[var(--brand-text)]">
                    {row.name}
                  </div>
                  {row.subtitle ? (
                    <div className="mt-1 truncate text-[11px] font-semibold text-[var(--brand-text-muted)]">
                      {row.subtitle}
                    </div>
                  ) : null}
                </div>
                <ActionControl
                  row={row}
                  className="flex shrink-0 justify-end"
                />
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                {row.compositionBadges.map((badge) => (
                  <Badge key={badge.label} badge={badge} />
                ))}
                {row.compositionValue ? (
                  <span className="text-[12px] font-extrabold leading-none text-[var(--brand-text-muted)]">
                    {row.compositionValue}
                  </span>
                ) : null}
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2">
                <MobileMetric
                  label={columns.need}
                  value={row.needBadge?.label ?? "—"}
                />
                <MobileMetric
                  label={columns.investedAmount}
                  value={row.investedAmount}
                />
                {(row.extraMetrics ?? []).map((metric) => (
                  <MobileMetric
                    key={metric.label}
                    label={metric.label}
                    value={metric.value}
                    accent={metric.accent}
                  />
                ))}
              </div>
            </div>
          ))
          : null}
      </div>

      <div className="hidden overflow-x-auto overscroll-x-contain pb-1 md:block">
        <div className={`${tableMinWidth} w-full`}>
          <table className="w-full table-fixed border-separate border-spacing-0">
            <colgroup>
              {colWidths.map((width, index) => (
                <col key={index} style={{ width }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                <th scope="col" className={headerCellClassName}>
                  {columns.name}
                </th>
                <th scope="col" className={headerCellClassName}>
                  {columns.composition}
                </th>
                <th scope="col" className={headerCellClassName}>
                  {columns.need}
                </th>
                <th scope="col" className={headerCellClassName}>
                  {columns.investedAmount}
                </th>
                {hasExtraMetrics ? (
                  <>
                    <th scope="col" className={headerCellClassName}>
                      {metricLabels[0]?.label ?? ""}
                    </th>
                    <th scope="col" className={headerCellClassName}>
                      {metricLabels[1]?.label ?? ""}
                    </th>
                    <th scope="col" className={headerCellClassName}>
                      {metricLabels[2]?.label ?? ""}
                    </th>
                  </>
                ) : null}
                <th scope="col" className={headerCellClassName}>
                  <span className="sr-only">Azioni</span>
                </th>
              </tr>
            </thead>
          </table>

          <div className="overflow-hidden rounded-[14px] border border-[var(--brand-line)] bg-[rgba(19,22,30,.52)]">
            <table className="w-full table-fixed border-separate border-spacing-0">
              <colgroup>
                {colWidths.map((width, index) => (
                  <col key={index} style={{ width }} />
                ))}
              </colgroup>
              <tbody>
                {loading ? (
                  <tr>
                    <td
                      colSpan={hasExtraMetrics ? 8 : 5}
                      className={`space-y-3 px-4 py-4 ${UI_CLS.cardBodyTight}`}
                    >
                      <div>{loadingLabel ?? emptyLabel}</div>
                      <BrandProgressBar
                        size="sm"
                        label={loadingLabel ?? emptyLabel}
                      />
                    </td>
                  </tr>
                ) : null}

                {!loading && rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={hasExtraMetrics ? 8 : 5}
                      className={`px-4 py-4 ${UI_CLS.cardBodyTight}`}
                    >
                      {emptyLabel}
                    </td>
                  </tr>
                ) : null}

                {!loading
                  ? rows.map((row) => (
                    <tr
                      key={row.id}
                      className="transition hover:bg-[var(--brand-bg-card2)] last:[&>td]:border-b-0"
                    >
                      <td className={`${bodyCellClassName} min-w-0 pr-5`}>
                        <div className="truncate text-[13px] font-extrabold leading-tight text-[var(--brand-text)]">
                          {row.name}
                        </div>
                        {row.subtitle ? (
                          <div className="mt-1 truncate text-[11px] font-semibold text-[var(--brand-text-muted)]">
                            {row.subtitle}
                          </div>
                        ) : null}
                      </td>

                      <td className={bodyCellClassName}>
                        <div className="flex min-w-0 flex-col items-start gap-1.5">
                          <div className="flex max-w-full flex-wrap items-center gap-1.5">
                            {row.compositionBadges.map((badge) => (
                              <Badge key={badge.label} badge={badge} />
                            ))}
                          </div>
                          {row.compositionValue ? (
                            <div className="text-[12px] font-extrabold leading-none text-[var(--brand-text-muted)]">
                              {row.compositionValue}
                            </div>
                          ) : null}
                        </div>
                      </td>

                      <td className={bodyCellClassName}>
                        {row.needBadge ? (
                          <span className="block truncate text-[12.5px] font-extrabold text-[var(--brand-text)]">
                            {row.needBadge.label}
                          </span>
                        ) : null}
                      </td>

                      <td className={bodyCellClassName}>
                        <MetricCell
                          metric={{
                            label: columns.investedAmount,
                            value: row.investedAmount,
                          }}
                        />
                      </td>

                      {hasExtraMetrics ? [0, 1, 2].map((metricIndex) => {
                        const metric = row.extraMetrics?.[metricIndex];

                        return (
                          <td key={metricIndex} className={bodyCellClassName}>
                            {metric ? <MetricCell metric={metric} /> : null}
                          </td>
                        );
                      }) : null}

                      <td className={actionBodyCellClassName}>
                        <ActionControl
                          row={row}
                          className={actionCellClassName}
                        />
                      </td>
                    </tr>
                  ))
                  : null}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
