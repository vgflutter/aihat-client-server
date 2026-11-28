"use client";

import { useCallback, useEffect, useState } from "react";
import { useUiLocale } from "@/components/i18n/UiLocaleProvider";
import { primaryBtnStyle, UI_CLS } from "@/lib/brand";
import {
  CONTEXT_FIELDS, clearContextRecovery, safePortfolioReturnTo, writeContextRecovery,
  type ContextField, type ContextRecoveryIssue, type PortfolioContextInput,
  type PortfolioContextResponse,
} from "@/lib/portfolio/context-recovery";

type Props = {
  issue: ContextRecoveryIssue;
  scope: string;
  portfolioId?: string | null;
  localInput?: PortfolioContextInput;
  onLocalSave?: (input: PortfolioContextInput) => void;
  onBeforeQuestionnaire?: () => unknown;
  onRetry: () => void;
  onCancel: () => void;
  allEquityAcknowledged?: boolean;
};

export default function PortfolioContextRecovery({
  issue, scope, portfolioId, localInput, onLocalSave, onBeforeQuestionnaire, onRetry, onCancel, allEquityAcknowledged = false,
}: Props) {
  const { copy, locale } = useUiLocale();
  const base = copy.portfolioBuilder.base;
  const it = locale === "it";
  const [context, setContext] = useState<PortfolioContextResponse | null>(null);
  const [input, setInput] = useState<PortfolioContextInput>({});
  const [fields, setFields] = useState<ContextField[]>([]);
  const [needsProfile, setNeedsProfile] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const isImport = Boolean(onLocalSave);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setSaved(false);
    setConflict(false);
    try {
      if (isImport) {
        const response = await fetch("/api/bff/investor/risk-profile", { cache: "no-store" });
        const payload = await response.json().catch(() => null);
        if (!response.ok) throw new Error(payload?.message ?? payload?.error);
        const next = localInput ?? {};
        setInput(next);
        setFields(CONTEXT_FIELDS.filter((field) => !next[field]));
        setNeedsProfile(payload?.aiReallocationProfileReady !== true);
      } else {
        const query = portfolioId ? `?portfolioId=${encodeURIComponent(portfolioId)}` : "";
        const response = await fetch(`/api/bff/portfolio/context${query}`, { cache: "no-store" });
        const payload = await response.json().catch(() => null);
        if (!response.ok) throw new Error(payload?.message ?? payload?.error);
        const next = payload as PortfolioContextResponse;
        setContext(next);
        setInput(next.portfolioInput);
        setFields(CONTEXT_FIELDS.filter((field) => next.contextStatus.missingFields.includes(field)));
        setNeedsProfile(next.contextStatus.missingFields.includes("riskProfile"));
      }
    } catch (reason) {
      setError(reason instanceof Error && reason.message ? reason.message :
        (it ? "Non è stato possibile caricare le impostazioni. Riprova." : "Could not load the settings. Please retry."));
    } finally { setLoading(false); }
  }, [isImport, it, localInput, portfolioId]);

  useEffect(() => { void load(); }, [load]);

  async function save() {
    setSaving(true);
    setError(null);
    const values = { objective: input.objective, horizonBucket: input.horizonBucket, riskUsage: input.riskUsage };
    try {
      if (onLocalSave) {
        onLocalSave(values);
      } else {
        const response = await fetch("/api/bff/portfolio/context", {
          method: "PATCH", headers: { "content-type": "application/json" },
          body: JSON.stringify({ portfolioId: context?.portfolioId, portfolioInput: values, expectedContextVersion: context?.contextVersion }),
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok) {
          if (payload?.error === "PORTFOLIO_CONTEXT_CONFLICT") {
            setConflict(true);
            throw new Error(it ? "Le impostazioni o il profilo sono cambiati. Ricarica prima di salvare." : "The settings or profile changed. Reload before saving.");
          }
          throw new Error(payload?.message ?? payload?.error);
        }
        const next = payload as PortfolioContextResponse;
        setContext(next);
        setNeedsProfile(next.contextStatus.missingFields.includes("riskProfile"));
      }
      setFields([]);
      setSaved(true);
    } catch (reason) {
      setError(reason instanceof Error && reason.message ? reason.message : (it ? "Salvataggio non riuscito." : "Could not save."));
    } finally { setSaving(false); }
  }

  function openQuestionnaire() {
    try {
      // Store unsaved import context as well as the exact pending operation.
      if (onLocalSave && fields.length === 0) onLocalSave(input);
      writeContextRecovery(scope, issue, onBeforeQuestionnaire?.());
      const returnTo = safePortfolioReturnTo(`${window.location.pathname}${window.location.search}`);
      window.location.assign(`/investor?mode=edit${returnTo ? `&returnTo=${encodeURIComponent(returnTo)}` : ""}`);
    } catch {
      setError(it ? "Non è stato possibile conservare la richiesta. Riprova senza chiudere questa pagina." : "Could not preserve your request. Please retry without closing this page.");
    }
  }

  const options = {
    objective: base.objectives,
    horizonBucket: base.horizon.options,
    riskUsage: base.riskUsage.options,
  };
  const labels = { objective: base.objectiveTitle, horizonBucket: base.horizon.label, riskUsage: base.riskUsage.label };
  const complete = CONTEXT_FIELDS.every((field) => Boolean(input[field]));

  return (
    <section role="region" aria-label={it ? "Completa i dati del portafoglio" : "Complete portfolio details"}
      data-testid="portfolio-context-recovery" className="my-5 space-y-4 rounded-[18px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)] p-5">
      <h2 className="text-xl font-extrabold text-[var(--brand-text)]">
        {fields.length || needsProfile ? (it ? "Completa i dati prima della proposta" : "Complete the details before generating") :
          (it ? "Genera una proposta aggiornata" : "Generate an updated proposal")}
      </h2>
      <p className={UI_CLS.contentText}>
        {isImport
          ? (it
            ? "Questi dati riguardano questo portafoglio e sono separati dal questionario del tuo profilo investitore. Completa le informazioni richieste prima di generare la nuova proposta."
            : "These details concern this portfolio and are separate from your investor risk questionnaire. Complete the requested information before generating the new proposal.")
          : (it ? "La proposta deve usare il tuo profilo e le impostazioni aggiornate di questo portafoglio. Il salvataggio dei dati non modifica gli investimenti." :
            "The proposal must use your current profile and this portfolio’s settings. Saving these details does not change your investments.")}
      </p>
      {loading ? <p role="status">{it ? "Caricamento impostazioni…" : "Loading settings…"}</p> : null}
      {!loading && context?.profile ? <p>{base.riskUsage.profileLabel}: <strong>{context.profile.label}</strong></p> : null}
      {!loading && !error ? fields.map((field) => (
        <label key={field} className="block space-y-2 text-sm font-semibold text-[var(--brand-text)]">
          <span>{labels[field]}</span>
          <select data-testid={`portfolio-context-${field}`} value={input[field] ?? ""}
            disabled={saving} onChange={(event) => setInput((current) => ({ ...current, [field]: event.target.value }))}
            className="block w-full rounded-lg border border-[var(--brand-line)] bg-[var(--brand-bg-card)] p-3">
            <option value="">{it ? "Seleziona una risposta" : "Select an answer"}</option>
            {Object.entries(options[field]).map(([value, option]) => <option key={value} value={value}>{option.title}</option>)}
          </select>
          {input[field] && input[field] in options[field] ?
            <span className="block font-normal text-[var(--brand-muted)]">{(options[field] as Record<string, { desc: string }>)[input[field]!].desc}</span> : null}
        </label>
      )) : null}
      {!loading && (input.riskUsage === "all_equity" || allEquityAcknowledged) ? <p className={UI_CLS.contentText}>
        {it ? "Resta attiva la scelta 100% azionario già confermata per questo portafoglio." : "The previously confirmed 100% equity choice remains active for this portfolio."}
      </p> : null}
      {saved ? <p role="status" data-testid="portfolio-context-saved">{it ? "Dati salvati. Puoi ora richiedere una nuova proposta." : "Details saved. You can now request a new proposal."}</p> : null}
      {!loading && needsProfile ? <p>{it ? "Completa il questionario del profilo investitore. Al termine tornerai qui con la richiesta conservata." : "Complete your investor profile questionnaire. Afterwards you will return here with your request preserved."}</p> : null}
      {error ? <p role="alert" className="text-[var(--brand-rose)]">{error}</p> : null}
      <div className="flex flex-wrap gap-3">
        <button type="button" disabled={saving} onClick={() => { clearContextRecovery(scope); onCancel(); }} className={UI_CLS.secondaryBtn}>
          {it ? "Annulla" : "Cancel"}
        </button>
        {error ? <button type="button" onClick={() => void load()} className={UI_CLS.secondaryBtn}>
          {conflict ? (it ? "Ricarica impostazioni" : "Reload settings") : (it ? "Riprova" : "Retry")}
        </button> : null}
        {!loading && !error && fields.length > 0 ? <button type="button" data-testid="portfolio-context-save"
          disabled={!complete || saving} onClick={() => void save()} className={UI_CLS.primaryBtn} style={primaryBtnStyle()}>
          {saving ? (it ? "Salvataggio…" : "Saving…") : (it ? "Salva i dati" : "Save details")}
        </button> : null}
        {!loading && !error && fields.length === 0 && needsProfile ? <button type="button" data-testid="portfolio-context-questionnaire"
          onClick={openQuestionnaire} className={UI_CLS.primaryBtn} style={primaryBtnStyle()}>{it ? "Completa il questionario" : "Complete questionnaire"}</button> : null}
        {!loading && !error && fields.length === 0 && !needsProfile ? <button type="button" data-testid="portfolio-context-generate"
          onClick={() => { clearContextRecovery(scope); onRetry(); }} className={UI_CLS.primaryBtn} style={primaryBtnStyle()}>
          {isImport
            ? allEquityAcknowledged
              ? (it ? "Genera e salva il portafoglio 100% azionario" : "Generate and save the 100% equity portfolio")
              : (it ? "Genera e salva il portafoglio migliorato" : "Generate and save the improved portfolio")
            : (it ? "Genera nuova proposta" : "Generate new proposal")}
        </button> : null}
      </div>
    </section>
  );
}
