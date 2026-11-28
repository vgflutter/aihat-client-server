"use client";

import {
  useUiCopy,
  useUiLocale,
} from "@/components/i18n/UiLocaleProvider";
import { BRAND } from "@/lib/brand";

export type MarketProfile = {
  symbol: string;
  price?: number;
  marketCap?: number;
  beta?: number;
  lastDividend?: number;
  range?: string;
  change?: number;
  changePercentage?: number;
  volume?: number;
  companyName?: string;
  issuerName?: string | null;
  currency?: string;
  totalAssets?: number | null;
  dividendYield?: number | null;
  earningsPerShare?: number | null;
  peRatio?: number | null;
  profitMarginPct?: number | null;
  returnOnEquityPct?: number | null;
  movingAverage50?: number | null;
  movingAverage200?: number | null;
  dividendFrequency?: string | null;
  domicile?: string | null;
  benchmarkIndex?: string | null;
  ongoingChargePct?: number | null;
  holdingsCount?: number | null;
  fundCategory?: string | null;

  cik?: string | null;
  isin?: string | null;
  cusip?: string | null;

  exchangeFullName?: string;
  exchange?: string;
  industry?: string;
  website?: string | null;
  description?: string;
  ceo?: string;

  sector?: string;
  country?: string;
  fullTimeEmployees?: number | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  zip?: string | null;

  image?: string;
  ipoDate?: string;

  isEtf?: boolean;
  isActivelyTrading?: boolean;
  isAdr?: boolean;
  isFund?: boolean;

  // (opzionale) se poi lo aggiungi lato Node con lookup su universe_assets
  distributionPolicy?: "accumulating" | "distributing" | "unknown";
};

/* ----------------- deterministic formatting (SSR-safe) ----------------- */

const isFiniteNumber = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n);

const fmtFixed = (n: unknown, digits = 2) =>
  isFiniteNumber(n) ? n.toFixed(digits) : "—";

const fmtInt = (n: unknown) =>
  isFiniteNumber(n) ? String(Math.round(n)) : "—";

const fmtPct = (n: unknown, digits = 2) =>
  isFiniteNumber(n) ? `${n.toFixed(digits)}%` : "—";

type MarketProfileCopy = ReturnType<typeof useUiCopy>["marketProfile"];

function inferDistribution(item: MarketProfile, copy: MarketProfileCopy) {
  if (item.distributionPolicy && item.distributionPolicy !== "unknown") {
    return {
      label:
        item.distributionPolicy === "accumulating"
          ? copy.accumulating
          : copy.distributing,
      inferred: false,
    };
  }

  const n = String(item.companyName || "").toUpperCase();
  // euristica semplice (non perfetta): alcune share class usano "ACC"/"DIST", o "1C"/"1D"
  if (/\bACC\b/.test(n) || /\b1C\b/.test(n))
    return { label: copy.accumulating, inferred: true };
  if (/\bDIST\b/.test(n) || /\bDIS\b/.test(n) || /\b1D\b/.test(n))
    return { label: copy.distributing, inferred: true };

  return { label: "—", inferred: false };
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div
      className="rounded-2xl border p-3"
      style={{ borderColor: BRAND.line }}
    >
      <div
        className="text-[11px] font-bold tracking-[0.14em]"
        style={{ color: BRAND.textDim }}
      >
        {k}
      </div>
      <div className="mt-1 text-sm font-semibold" style={{ color: BRAND.ink }}>
        {v}
      </div>
    </div>
  );
}

function Badge({
  children,
  tone = "neutral",
}: {
  children: React.ReactNode;
  tone?: "neutral" | "orange" | "blue";
}) {
  const style =
    tone === "orange"
      ? {
          borderColor: "rgba(255,106,19,0.20)",
          backgroundColor: "rgba(255,106,19,0.12)",
          color: BRAND.orange,
        }
      : tone === "blue"
        ? {
            borderColor: "rgba(11,93,119,0.20)",
            backgroundColor: "rgba(11,93,119,0.10)",
            color: BRAND.blue,
          }
        : {
            borderColor: BRAND.line,
            backgroundColor: BRAND.bgCard2,
            color: BRAND.textMuted,
          };

  return (
    <span
      className="inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold"
      style={style}
    >
      {children}
    </span>
  );
}

export default function MarketProfileCard({
  item,
  showRaw = true,
  title,
}: {
  item: MarketProfile;
  showRaw?: boolean;
  title?: string;
}) {
  const copy = useUiCopy().marketProfile;
  const { locale } = useUiLocale();
  const name = item.companyName || item.symbol;
  const isEtf = item.isEtf === true;
  const formatWhole = (value: unknown) =>
    isFiniteNumber(value)
      ? new Intl.NumberFormat(locale === "it" ? "it-IT" : "en-US", {
          maximumFractionDigits: 0,
        }).format(value)
      : "—";
  const formatFundAssets = (value: unknown) => {
    const formatted = formatWhole(value);
    return formatted === "—" || !item.currency
      ? formatted
      : `${item.currency} ${formatted}`;
  };

  const subLine = [
    item.exchangeFullName || item.exchange,
    item.currency,
    item.country ? `${copy.country} ${item.country}` : null,
  ]
    .filter(Boolean)
    .join(" • ");

  const changeTone =
    (item.change ?? 0) > 0
      ? "#047857"
      : (item.change ?? 0) < 0
        ? "#be123c"
        : BRAND.textMuted;

  const dist = inferDistribution(item, copy);

  const addressLine = [item.address, item.city, item.state, item.zip]
    .filter(Boolean)
    .join(", ");

  return (
    <section
      className="rounded-[34px] border p-6"
      style={{
        borderColor: BRAND.line,
        background:
          "linear-gradient(180deg, rgba(19,22,30,0.98) 0%, rgba(26,30,42,0.96) 100%)",
        boxShadow: "0 18px 48px rgba(0,0,0,.34)",
      }}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="text-sm font-extrabold" style={{ color: BRAND.ink }}>
            {title ?? copy.title}
          </div>

          <div className="mt-3 flex items-start gap-4">
            {item.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={item.image}
                alt=""
                className="h-12 w-12 rounded-2xl border object-contain"
                style={{
                  borderColor: BRAND.line,
                  backgroundColor: BRAND.bgCard2,
                }}
                loading="lazy"
              />
            ) : null}

            <div className="min-w-0">
              <div
                className="truncate text-lg font-extrabold"
                style={{ color: BRAND.ink }}
                title={name}
              >
                {name}
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Badge tone="blue">{item.symbol}</Badge>
                {item.isin ? <Badge>{item.isin}</Badge> : null}
                {item.isEtf ? <Badge tone="orange">ETF</Badge> : null}
                {dist.label !== "—" ? (
                  <Badge>
                    {dist.label}
                    {dist.inferred ? ` (${copy.inferred})` : ""}
                  </Badge>
                ) : null}
              </div>

              {subLine ? (
                <div
                  className="mt-2 text-sm"
                  style={{ color: BRAND.textMuted }}
                >
                  {subLine}
                </div>
              ) : null}
              {item.website ? (
                <div
                  className="mt-1 truncate text-xs"
                  style={{ color: BRAND.textDim }}
                >
                  {item.website}
                </div>
              ) : null}
            </div>
          </div>
        </div>

        <div
          className="shrink-0 rounded-3xl border px-4 py-3"
          style={{
            borderColor: BRAND.line,
            background:
              "linear-gradient(135deg, rgba(255,106,19,0.10), rgba(11,93,119,0.08))",
          }}
        >
          <div
            className="text-[11px] font-bold tracking-[0.14em]"
            style={{ color: BRAND.textDim }}
          >
            {copy.price}
          </div>

          <div
            className="mt-1 text-base font-extrabold"
            style={{ color: BRAND.ink }}
          >
            {fmtFixed(item.price, 2)}
            {item.currency ? (
              <span
                className="ml-1 text-xs font-bold"
                style={{ color: BRAND.textMuted }}
              >
                {item.currency}
              </span>
            ) : null}
          </div>

          <div
            className="mt-1 text-xs font-semibold"
            style={{ color: changeTone }}
          >
            {fmtFixed(item.change, 2)} ({fmtPct(item.changePercentage, 2)})
          </div>
        </div>
      </div>

      <div
        className="mt-6 rounded-3xl border p-5"
        style={{
          borderColor: BRAND.line,
          background:
            "linear-gradient(180deg, rgba(26,30,42,0.96), rgba(19,22,30,0.98))",
        }}
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat k={copy.range} v={item.range ?? "—"} />
          <Stat k={copy.beta} v={fmtFixed(item.beta, 3)} />
          {isEtf ? (
            <>
              <Stat
                k={copy.fundAssets}
                v={formatFundAssets(item.totalAssets)}
              />
              <Stat
                k={copy.distributionYield}
                v={fmtPct(item.dividendYield, 2)}
              />
              <Stat k={copy.volume} v={formatWhole(item.volume)} />
              <Stat
                k={copy.holdingsCount}
                v={formatWhole(item.holdingsCount)}
              />
              <Stat
                k={copy.ongoingCharge}
                v={fmtPct(item.ongoingChargePct, 2)}
              />
              <Stat k={copy.launchDate} v={item.ipoDate ?? "—"} />
            </>
          ) : (
            <>
              <Stat k={copy.marketCap} v={fmtInt(item.marketCap)} />
              <Stat
                k={copy.lastDividend}
                v={fmtFixed(item.lastDividend, 4)}
              />
              <Stat k={copy.dividendYield} v={fmtPct(item.dividendYield, 2)} />
              <Stat k={copy.peRatio} v={fmtFixed(item.peRatio, 2)} />
              <Stat
                k={copy.earningsPerShare}
                v={fmtFixed(item.earningsPerShare, 2)}
              />
              <Stat
                k={copy.profitMargin}
                v={fmtPct(item.profitMarginPct, 2)}
              />
              <Stat
                k={copy.returnOnEquity}
                v={fmtPct(item.returnOnEquityPct, 2)}
              />
              <Stat
                k={copy.movingAverage50}
                v={fmtFixed(item.movingAverage50, 2)}
              />
              <Stat
                k={copy.movingAverage200}
                v={fmtFixed(item.movingAverage200, 2)}
              />
              <Stat k={copy.volume} v={fmtInt(item.volume)} />
              <Stat k={copy.sector} v={item.sector ?? "—"} />
              <Stat k={copy.industry} v={item.industry ?? "—"} />
            </>
          )}
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div
            className="rounded-2xl border p-4"
            style={{
              borderColor: BRAND.line,
              backgroundColor: BRAND.bgCard2,
            }}
          >
            <div
              className="text-[11px] font-bold tracking-[0.14em]"
              style={{ color: BRAND.textDim }}
            >
              {copy.identifiers}
            </div>
            <div
              className="mt-2 space-y-1 text-sm"
              style={{ color: BRAND.textMuted }}
            >
              <div>
                <span className="font-semibold" style={{ color: BRAND.ink }}>
                  ISIN:
                </span>{" "}
                {item.isin ?? "—"}
              </div>
              {!isEtf ? (
                <>
                  <div>
                    <span
                      className="font-semibold"
                      style={{ color: BRAND.ink }}
                    >
                      CUSIP:
                    </span>{" "}
                    {item.cusip ?? "—"}
                  </div>
                  <div>
                    <span
                      className="font-semibold"
                      style={{ color: BRAND.ink }}
                    >
                      CIK:
                    </span>{" "}
                    {item.cik ?? "—"}
                  </div>
                </>
              ) : null}
              <div>
                <span className="font-semibold" style={{ color: BRAND.ink }}>
                  {copy.exchange}
                </span>{" "}
                {item.exchangeFullName || item.exchange || "—"}
              </div>
              {isEtf ? (
                <div>
                  <span className="font-semibold" style={{ color: BRAND.ink }}>
                    {copy.domicile}:
                  </span>{" "}
                  {item.domicile ?? "—"}
                </div>
              ) : null}
            </div>
          </div>

          <div
            className="rounded-2xl border p-4"
            style={{
              borderColor: BRAND.line,
              backgroundColor: BRAND.bgCard2,
            }}
          >
            <div
              className="text-[11px] font-bold tracking-[0.14em]"
              style={{ color: BRAND.textDim }}
            >
              {copy.facts}
            </div>
            <div
              className="mt-2 space-y-1 text-sm"
              style={{ color: BRAND.textMuted }}
            >
              {isEtf ? (
                <>
                  <div>
                    <span
                      className="font-semibold"
                      style={{ color: BRAND.ink }}
                    >
                      {copy.issuer}:
                    </span>{" "}
                    {item.issuerName ?? "—"}
                  </div>
                  <div>
                    <span
                      className="font-semibold"
                      style={{ color: BRAND.ink }}
                    >
                      {copy.benchmark}:
                    </span>{" "}
                    {item.benchmarkIndex ?? "—"}
                  </div>
                  <div>
                    <span
                      className="font-semibold"
                      style={{ color: BRAND.ink }}
                    >
                      {copy.distributionFrequency}:
                    </span>{" "}
                    {item.dividendFrequency ?? "—"}
                  </div>
                  <div>
                    <span
                      className="font-semibold"
                      style={{ color: BRAND.ink }}
                    >
                      {copy.fundCategory}:
                    </span>{" "}
                    {item.fundCategory ?? "—"}
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <span
                      className="font-semibold"
                      style={{ color: BRAND.ink }}
                    >
                      IPO:
                    </span>{" "}
                    {item.ipoDate ?? "—"}
                  </div>
                  <div>
                    <span
                      className="font-semibold"
                      style={{ color: BRAND.ink }}
                    >
                      {copy.employees}
                    </span>{" "}
                    {item.fullTimeEmployees ?? "—"}
                  </div>
                  <div>
                    <span
                      className="font-semibold"
                      style={{ color: BRAND.ink }}
                    >
                      {copy.trading}
                    </span>{" "}
                    {item.isActivelyTrading === undefined
                      ? "—"
                      : item.isActivelyTrading
                        ? copy.yes
                        : copy.no}
                  </div>
                  <div>
                    <span
                      className="font-semibold"
                      style={{ color: BRAND.ink }}
                    >
                      {copy.adrFund}
                    </span>{" "}
                    {(item.isAdr ? "ADR" : copy.noAdr) +
                      " • " +
                      (item.isFund ? copy.fund : copy.noFund)}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {!isEtf ? (
            <div
              className="rounded-2xl border p-4"
              style={{
                borderColor: BRAND.line,
                backgroundColor: BRAND.bgCard2,
              }}
            >
              <div
                className="text-[11px] font-bold tracking-[0.14em]"
                style={{ color: BRAND.textDim }}
              >
                {copy.locationContact}
              </div>
              <div
                className="mt-2 space-y-1 text-sm"
                style={{ color: BRAND.textMuted }}
              >
                <div>
                  <span
                    className="font-semibold"
                    style={{ color: BRAND.ink }}
                  >
                    {copy.address}
                  </span>{" "}
                  {addressLine || "—"}
                </div>
                <div>
                  <span
                    className="font-semibold"
                    style={{ color: BRAND.ink }}
                  >
                    {copy.phone}
                  </span>{" "}
                  {item.phone ?? "—"}
                </div>
                <div>
                  <span
                    className="font-semibold"
                    style={{ color: BRAND.ink }}
                  >
                    {copy.website}
                  </span>{" "}
                  {item.website ?? "—"}
                </div>
              </div>
            </div>
          ) : item.website ? (
            <div
              className="rounded-2xl border p-4"
              style={{
                borderColor: BRAND.line,
                backgroundColor: BRAND.bgCard2,
              }}
            >
              <div
                className="text-[11px] font-bold tracking-[0.14em]"
                style={{ color: BRAND.textDim }}
              >
                {copy.website}
              </div>
              <div className="mt-2 text-sm" style={{ color: BRAND.textMuted }}>
                {item.website}
              </div>
            </div>
          ) : null}

          {item.description ? (
            <div
              className="rounded-2xl border p-4"
              style={{
                borderColor: BRAND.line,
                backgroundColor: BRAND.bgCard2,
              }}
            >
              <div
                className="text-[11px] font-bold tracking-[0.14em]"
                style={{ color: BRAND.textDim }}
              >
                {copy.description}
              </div>
              <div className="mt-2 text-sm" style={{ color: BRAND.textMuted }}>
                {item.description}
              </div>
            </div>
          ) : null}
        </div>

        {showRaw ? (
          <details className="group mt-4">
            <summary
              className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold [&::-webkit-details-marker]:hidden"
              style={{ color: BRAND.blue }}
            >
              <span>{copy.rawJson}</span>
              <span
                className="inline-flex h-9 w-9 items-center justify-center rounded-2xl border transition group-open:rotate-180"
                style={{
                  borderColor: BRAND.line,
                  backgroundColor: BRAND.bgCard2,
                  color: BRAND.textMuted,
                }}
                aria-hidden
              >
                <svg
                  viewBox="0 0 20 20"
                  className="h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M5 8l5 5 5-5" />
                </svg>
              </span>
            </summary>
            <pre
              className="mt-3 overflow-auto rounded-2xl border p-4 text-xs"
              style={{
                borderColor: BRAND.line,
                backgroundColor: BRAND.bgCard2,
                color: BRAND.textMuted,
              }}
            >
              {JSON.stringify(item, null, 2)}
            </pre>
          </details>
        ) : null}
      </div>
    </section>
  );
}
