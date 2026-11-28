import Link from "next/link";
import { UI_CLS } from "@/lib/brand";

export default function PortfolioLimitReachedNotice({
  count,
  limit,
  premiumRequired,
  locale,
}: {
  count: number;
  limit: number;
  premiumRequired: boolean;
  locale: "it" | "en";
}) {
  const standardCopy =
    locale === "en"
      ? {
          eyebrow: "Portfolio limit",
          title: "You already have the maximum number of portfolios",
          body: `You can keep up to ${limit} portfolios at the same time. Delete one before creating or importing another one.`,
          current: `${count}/${limit} portfolios used`,
          primary: "Back to portfolio",
          secondary: "Go to dashboard",
        }
      : {
          eyebrow: "Limite portafogli",
          title: "Hai già il numero massimo di portafogli",
          body: `Puoi mantenere al massimo ${limit} portafogli contemporaneamente. Elimina un portafoglio prima di crearne o importarne un altro.`,
          current: `${count}/${limit} portafogli usati`,
          primary: "Torna al portafoglio",
          secondary: "Vai alla Dashboard",
        };
  const premiumCopy =
    locale === "en"
      ? {
          eyebrow: "Your next strategy",
          title: "A second portfolio is available with Premium",
          body: "Your first portfolio remains free. Premium lets you separate goals and strategies, compare them and monitor everything from the same dashboard.",
          current: "1 free portfolio active",
          primary: "Discover Premium",
          secondary: "Back to my portfolio",
        }
      : {
          eyebrow: "La tua prossima strategia",
          title: "Il secondo portafoglio è incluso in Premium",
          body: "Il primo portafoglio resta gratuito. Con Premium puoi separare obiettivi e strategie, confrontarli e monitorare tutto dalla stessa dashboard.",
          current: "1 portafoglio gratuito attivo",
          primary: "Scopri Premium",
          secondary: "Torna al mio portafoglio",
        };
  const copy = premiumRequired ? premiumCopy : standardCopy;

  return (
    <section className="mx-auto max-w-2xl overflow-hidden rounded-[18px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)] shadow-[0_18px_48px_rgba(0,0,0,.34)]">
      {premiumRequired ? (
        <div className="h-1 bg-gradient-to-r from-[var(--brand-blue)] via-[var(--brand-green)] to-[var(--brand-purple)]" />
      ) : null}
      <div className="p-6 sm:p-8">
        <p className={UI_CLS.cardEyebrow}>{copy.eyebrow}</p>
        <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[var(--brand-text)] sm:text-3xl">
          {copy.title}
        </h1>
        <p className={`mt-3 ${UI_CLS.contentTextLarge}`}>{copy.body}</p>
        <div className="mt-5 inline-flex rounded-[8px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] px-3 py-2 text-sm font-bold text-[var(--brand-text)]">
          {copy.current}
        </div>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href={premiumRequired ? "/account" : "/portfolio/proposal"}
            className="inline-flex rounded-[8px] bg-[var(--brand-green)] px-5 py-2.5 text-sm font-bold text-[#071224] transition hover:translate-y-[-1px]"
          >
            {copy.primary}
          </Link>
          <Link
            href={premiumRequired ? "/portfolio/proposal" : "/dashboard"}
            className={UI_CLS.secondaryBtn}
          >
            {copy.secondary}
          </Link>
        </div>
      </div>
    </section>
  );
}
