"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowUpRight,
  Plus,
  CheckCircle,
  WarningCircle,
  Globe,
  Plugs,
  DownloadSimple,
  UploadSimple,
  ArrowRight,
  ShieldCheck,
} from "@phosphor-icons/react";
type State = {
  version: string;
  projectId: string;
  projects: { _id: string; name: string }[];
  settings: { llmConfigured: boolean; eodhdConfigured: boolean; model: string };
  universe: {
    name: string;
    version: string;
    count: number;
    hash: string;
  } | null;
};
type Holding = { isin: string; name?: string; weight: number };
type Portfolio = {
  id: string;
  portfolioInput?: { amount?: number; baseCurrency?: string };
  portfolioResult?: {
    holdings?: Holding[];
    asset_allocation?: Record<string, number>;
    summary_en?: string;
  };
  updatedAt?: string;
};
type Universe = {
  name: string;
  version: string;
  assets: {
    isin: string;
    _id: string;
    l: string;
    k: string;
    quoteCurrency?: string;
  }[];
};
async function api(path: string, body?: unknown) {
  const r = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok)
    throw Error(data.error || data.message || "Operazione non riuscita.");
  return data;
}
function download(value: unknown, name: string) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const money = (n: number, c = "EUR") =>
  new Intl.NumberFormat("it-CH", {
    style: "currency",
    currency: c,
    maximumFractionDigits: 0,
  }).format(n);
export default function LocalWorkspace({
  section,
}: {
  section:
    | "dashboard"
    | "progetti"
    | "importazioni"
    | "universo"
    | "archivio"
    | "confronto";
}) {
  const [state, setState] = useState<State | null>(null),
    [portfolios, setPortfolios] = useState<Portfolio[]>([]),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const [keys, setKeys] = useState({
      openaiKey: "",
      eodhdKey: "",
      model: "gpt-5-mini",
    }),
    [projectName, setProjectName] = useState(""),
    [universe, setUniverse] = useState<Universe | null>(null),
    [preview, setPreview] = useState<Universe | null>(null),
    [search, setSearch] = useState(""),
    [password, setPassword] = useState(""),
    [backup, setBackup] = useState<unknown>(null),
    [left, setLeft] = useState(""),
    [right, setRight] = useState(""),
    [revision, setRevision] = useState<{
      result?: { holdings?: Holding[] };
    } | null>(null);
  const refresh = useCallback(async () => {
    const s = await api("/api/local/state");
    setState(s);
    setKeys((k) => ({ ...k, model: s.settings.model }));
    const p = await api("/api/bff/portfolio");
    setPortfolios(p.portfolioList || []);
    if (section === "universo") setUniverse(await api("/api/local/universe"));
  }, [section]);
  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(() => {
        if (active) return refresh();
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [refresh]);
  async function action(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Operazione non riuscita.");
    } finally {
      setBusy(false);
    }
  }
  async function chooseProject(id: string) {
    await api("/api/local/projects/select", { id });
    sessionStorage.clear();
    for (const key of Object.keys(localStorage))
      if (/portfolio|wizard|import-review/.test(key))
        localStorage.removeItem(key);
    window.location.assign("/dashboard");
  }
  const project = state?.projects.find((p) => p._id === state.projectId);
  const p1 = portfolios.find((p) => p.id === left),
    p2 = portfolios.find((p) => p.id === right);
  const holdings1 = p1?.portfolioResult?.holdings || [],
    holdings2 =
      (right === "revision"
        ? revision?.result?.holdings
        : p2?.portfolioResult?.holdings) || [];
  const rows = [
    ...new Set([...holdings1, ...holdings2].map((h) => h.isin)),
  ].map((isin) => ({
    isin,
    name:
      holdings1.find((h) => h.isin === isin)?.name ||
      holdings2.find((h) => h.isin === isin)?.name ||
      isin,
    a: holdings1.find((h) => h.isin === isin)?.weight || 0,
    b: holdings2.find((h) => h.isin === isin)?.weight || 0,
  }));
  return (
    <div className="local-stack">
      {error && (
        <div role="alert" className="local-alert error">
          <WarningCircle size={22} />
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="local-alert">
          <CheckCircle size={22} />
          {notice}
        </div>
      )}
      {!state && !error && (
        <div className="local-card" role="status">
          Apertura dell’archivio locale…
        </div>
      )}
      {section === "dashboard" && state && (
        <>
          <section className="local-hero">
            <div>
              <span className="local-eyebrow">PROGETTO · {project?.name}</span>
              <h2>
                Le tue scelte.
                <br />
                <em>Una visione più chiara.</em>
              </h2>
              <p>
                Costruisci portafogli concreti, esplora alternative e segui le
                tue decisioni nel tempo. Nel tuo spazio, con i tuoi dati.
              </p>
              <div className="local-actions">
                <Link
                  className="local-button primary"
                  href="/portfolio/create?mode=new"
                >
                  Crea un portafoglio <ArrowUpRight size={20} />
                </Link>
                <Link className="local-button" href="/portfolio/import">
                  Importa il tuo portafoglio
                </Link>
              </div>
            </div>
            <div className="local-orbit" aria-hidden="true">
              <div className="local-orbit-inner">
                <span>UNMATT</span>
                <strong>
                  Il tuo punto
                  <br />
                  di equilibrio.
                </strong>
                <i>ANALIZZA · CONFRONTA · EVOLVI</i>
              </div>
            </div>
          </section>
          <div className="local-metrics">
            <article>
              <span>Portafogli nel progetto</span>
              <strong>{String(portfolios.length).padStart(2, "0")}</strong>
              <small>Salvati nel tuo archivio</small>
            </article>
            <article>
              <span>Universo investibile</span>
              <strong>{state.universe?.count || 0}</strong>
              <small>Strumenti · {state.universe?.version}</small>
            </article>
            <article>
              <span>Connessioni configurate</span>
              <strong>
                {Number(state.settings.llmConfigured) +
                  Number(state.settings.eodhdConfigured)}
                <small> / 2</small>
              </strong>
              <small>LLM e dati finanziari</small>
            </article>
          </div>
          {(!state.settings.llmConfigured ||
            !state.settings.eodhdConfigured) && (
            <section className="local-card local-setup">
              <Plugs size={30} />
              <div>
                <h3>Completa il tuo spazio di lavoro</h3>
                <p>
                  Collega le tue API per generare proposte e aggiornare prezzi,
                  cambi e analisi.
                </p>
              </div>
              <Link className="local-button" href="/importazioni">
                Configura le API <ArrowRight />
              </Link>
            </section>
          )}
          <div className="local-section-title">
            <h3>I tuoi portafogli</h3>
            <Link href="/portfolio">
              Apri lo spazio portafogli <ArrowUpRight />
            </Link>
          </div>
          {!portfolios.length ? (
            <div className="local-empty">
              <div className="local-symbol">↗</div>
              <h3>Il primo passo è una buona domanda.</h3>
              <p>
                Completa il profilo investitore, poi scegli se partire da una
                nuova proposta o dalle tue posizioni attuali.
              </p>
              <Link href="/investor" className="local-button">
                Definisci il profilo <ArrowRight />
              </Link>
            </div>
          ) : (
            <div className="local-grid">
              {portfolios.map((p, i) => (
                <Link
                  className="local-card local-portfolio"
                  key={p.id}
                  href={`/portfolio/proposal?portfolioId=${p.id}`}
                >
                  <span className="local-eyebrow">PORTAFOGLIO {i + 1}</span>
                  <h3>
                    {money(
                      p.portfolioInput?.amount || 0,
                      p.portfolioInput?.baseCurrency,
                    )}
                  </h3>
                  <p>
                    {p.portfolioResult?.holdings?.length || 0} strumenti ·{" "}
                    {p.portfolioInput?.baseCurrency}
                  </p>
                  <div className="local-bars">
                    {Object.entries(
                      p.portfolioResult?.asset_allocation || {},
                    ).map(([k, v], i) => (
                      <span
                        key={k}
                        style={{
                          width: `${v}%`,
                          background: [
                            "#00c997",
                            "#749bff",
                            "#e2bc7c",
                            "#647283",
                          ][i],
                        }}
                        title={`${k}: ${v}%`}
                      />
                    ))}
                  </div>
                  <span className="local-link">
                    Esplora il portafoglio <ArrowUpRight size={18} />
                  </span>
                </Link>
              ))}
            </div>
          )}
        </>
      )}
      {section === "progetti" && state && (
        <>
          <div className="local-intro">
            <span className="local-eyebrow">CONTESTI SEPARATI</span>
            <h2>Uno spazio per ogni obiettivo.</h2>
            <p>
              Ogni progetto conserva un proprio profilo investitore, universo e
              portafogli. Puoi usarlo per te o per analisi distinte, sullo
              stesso computer.
            </p>
          </div>
          <form
            className="local-card local-form-row"
            onSubmit={(e) => {
              e.preventDefault();
              action(async () => {
                const p = await api("/api/local/projects", {
                  name: projectName,
                });
                await chooseProject(p.id);
              });
            }}
          >
            <label>
              Nome del progetto
              <input
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="Es. Investimenti personali"
                maxLength={100}
                required
              />
            </label>
            <button className="local-button primary" disabled={busy}>
              <Plus size={18} />
              Crea progetto
            </button>
          </form>
          <div className="local-grid">
            {state.projects.map((p) => (
              <article key={p._id} className="local-card">
                <span className="local-eyebrow">
                  {p._id === state.projectId
                    ? "PROGETTO ATTIVO"
                    : "PROGETTO LOCALE"}
                </span>
                <h3>{p.name}</h3>
                <button
                  className="local-button"
                  disabled={busy || p._id === state.projectId}
                  onClick={() => action(() => chooseProject(p._id))}
                >
                  Apri progetto <ArrowRight />
                </button>
              </article>
            ))}
          </div>
          <p className="local-footnote">
            L’archivio appartiene a un singolo operatore. Collaborazione
            simultanea e permessi aziendali richiedono un’installazione dedicata
            futura.
          </p>
        </>
      )}
      {section === "importazioni" && state && (
        <>
          <div className="local-intro">
            <span className="local-eyebrow">LE TUE CONNESSIONI</span>
            <h2>
              Collega gli strumenti.
              <br />
              Mantieni il controllo.
            </h2>
            <p>
              Le API sono personali e valgono per i progetti di questa
              installazione. Le chiavi vengono conservate cifrate sul computer e
              sono escluse dai backup dei portafogli.
            </p>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              action(async () => {
                await api("/api/local/settings", keys);
                setKeys((k) => ({ ...k, openaiKey: "", eodhdKey: "" }));
                await refresh();
                setNotice("Configurazione salvata sul tuo computer.");
              });
            }}
          >
            <div className="local-grid">
              <section className="local-card">
                <div className="local-card-heading">
                  <div className="local-symbol">AI</div>
                  <span
                    className={
                      state.settings.llmConfigured
                        ? "local-pill good"
                        : "local-pill"
                    }
                  >
                    {state.settings.llmConfigured
                      ? "Configurata"
                      : "Da configurare"}
                  </span>
                </div>
                <h3>Modello linguistico</h3>
                <p>
                  OpenAI genera e spiega le proposte entro i controlli di
                  Unmatt. Obiettivi, capitale, vincoli e strumenti necessari
                  vengono inviati al fornitore.
                </p>
                <label>
                  Chiave API OpenAI
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={keys.openaiKey}
                    onChange={(e) =>
                      setKeys({ ...keys, openaiKey: e.target.value })
                    }
                    placeholder={
                      state.settings.llmConfigured
                        ? "Chiave salvata · inserisci per sostituire"
                        : "Inserisci la tua chiave API"
                    }
                  />
                </label>
                <label>
                  Modello
                  <input
                    value={keys.model}
                    onChange={(e) =>
                      setKeys({ ...keys, model: e.target.value })
                    }
                    required
                    pattern="[a-zA-Z0-9._:\-]+"
                  />
                </label>
                <div className="local-actions">
                  <button
                    type="button"
                    className="local-button"
                    disabled={busy || !state.settings.llmConfigured}
                    onClick={() =>
                      action(async () => {
                        const r = await api("/api/local/settings/verify", {
                          provider: "llm",
                        });
                        setNotice(r.message);
                      })
                    }
                  >
                    Verifica connessione
                  </button>
                  {state.settings.llmConfigured && (
                    <button
                      type="button"
                      className="local-text-button"
                      disabled={busy}
                      onClick={() =>
                        action(async () => {
                          await api("/api/local/settings", { openaiKey: null });
                          await refresh();
                          setNotice("Chiave OpenAI rimossa.");
                        })
                      }
                    >
                      Rimuovi chiave
                    </button>
                  )}
                </div>
                <a
                  className="local-link"
                  href="https://platform.openai.com/api-keys"
                  target="_blank"
                  rel="noreferrer"
                >
                  Apri OpenAI Platform <ArrowUpRight size={16} />
                </a>
              </section>
              <section className="local-card">
                <div className="local-card-heading">
                  <Globe size={32} />
                  <span
                    className={
                      state.settings.eodhdConfigured
                        ? "local-pill good"
                        : "local-pill"
                    }
                  >
                    {state.settings.eodhdConfigured
                      ? "Configurata"
                      : "Da configurare"}
                  </span>
                </div>
                <h3>Dati finanziari EODHD</h3>
                <p>
                  Prezzi, cambi, serie storiche e composizione degli strumenti.
                  EODHD riceve gli identificativi richiesti; la disponibilità
                  dipende dal tuo piano.
                </p>
                <label>
                  Token API EODHD
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={keys.eodhdKey}
                    onChange={(e) =>
                      setKeys({ ...keys, eodhdKey: e.target.value })
                    }
                    placeholder={
                      state.settings.eodhdConfigured
                        ? "Token salvato · inserisci per sostituire"
                        : "Inserisci il tuo token"
                    }
                  />
                </label>
                <div className="local-data-note">
                  <ShieldCheck size={22} />
                  <span>
                    Portafogli e profili restano nell’archivio locale. I dati
                    necessari alle elaborazioni raggiungono i fornitori
                    configurati.
                  </span>
                </div>
                <div className="local-actions">
                  <button
                    type="button"
                    className="local-button"
                    disabled={busy || !state.settings.eodhdConfigured}
                    onClick={() =>
                      action(async () => {
                        const r = await api("/api/local/settings/verify", {
                          provider: "eodhd",
                        });
                        setNotice(r.message);
                      })
                    }
                  >
                    Verifica connessione
                  </button>
                  {state.settings.eodhdConfigured && (
                    <button
                      type="button"
                      className="local-text-button"
                      disabled={busy}
                      onClick={() =>
                        action(async () => {
                          await api("/api/local/settings", { eodhdKey: null });
                          await refresh();
                          setNotice("Token EODHD rimosso.");
                        })
                      }
                    >
                      Rimuovi token
                    </button>
                  )}
                </div>
                <a
                  className="local-link"
                  href="https://eodhd.com/cp/settings"
                  target="_blank"
                  rel="noreferrer"
                >
                  Apri EODHD <ArrowUpRight size={16} />
                </a>
              </section>
            </div>
            <div className="local-save-row">
              <p>
                Lascia vuoto un campo per conservare la chiave salvata. I
                fornitori addebitano i consumi al tuo account.
              </p>
              <button className="local-button primary" disabled={busy}>
                {busy ? "Salvataggio…" : "Salva configurazione"}
              </button>
            </div>
          </form>
          <section className="local-card local-setup">
            <UploadSimple size={30} />
            <div>
              <h3>Hai già un portafoglio?</h3>
              <p>
                Importa posizioni da file CSV, PDF o inserisci direttamente gli
                ISIN.
              </p>
            </div>
            <Link className="local-button" href="/portfolio/import">
              Importa posizioni <ArrowRight />
            </Link>
          </section>
        </>
      )}
      {section === "universo" && state && (
        <>
          <div className="local-intro">
            <span className="local-eyebrow">STRUMENTI E REGOLE</span>
            <h2>
              Un universo da cui partire.
              <br />
              Il tuo, da portare con te.
            </h2>
            <p>
              La selezione globale iniziale mantiene categorie e classificazioni
              di Unmatt. Esporta o importa un pacchetto creato altrove. Il
              gestore completo arriverà nella fase due.
            </p>
          </div>
          <section className="local-card">
            <div className="local-section-title">
              <div>
                <h3>{state.universe?.name}</h3>
                <p>
                  Versione {state.universe?.version} · {state.universe?.count}{" "}
                  strumenti
                </p>
              </div>
              <div className="local-actions">
                <button
                  className="local-button"
                  disabled={busy || !state.settings.eodhdConfigured}
                  onClick={() =>
                    action(async () => {
                      const result = await api(
                        "/api/local/universe/refresh-data",
                        {},
                      );
                      setNotice(
                        `Metadati aggiornati: ${result.updated}. Senza dati disponibili: ${result.unavailable}.`,
                      );
                    })
                  }
                >
                  {busy ? "Aggiornamento…" : "Aggiorna dati EODHD"}
                </button>
                <button
                  className="local-button"
                  disabled={busy}
                  onClick={() =>
                    action(async () =>
                      download(
                        await api("/api/local/universe"),
                        "universo.unmatt-universe.json",
                      ),
                    )
                  }
                >
                  <DownloadSimple size={18} />
                  Esporta
                </button>
                <label className="local-button">
                  <UploadSimple size={18} />
                  Importa un universo
                  <input
                    type="file"
                    accept=".json"
                    className="local-hidden-input"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file)
                        action(async () => {
                          if (file.size > 10 * 1024 * 1024)
                            throw Error("Il file supera 10 MB.");
                          setPreview(JSON.parse(await file.text()));
                        });
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>
            </div>
            {preview && (
              <div className="local-preview">
                <h4>Importare “{String(preview.name || "Universo")}”?</h4>
                <p>
                  {preview.assets?.length || 0} strumenti · versione{" "}
                  {String(preview.version || "")} · sostituisce l’universo del
                  progetto attivo. Le proposte salvate mantengono la propria
                  provenienza.
                </p>
                <div className="local-actions">
                  <button
                    disabled={busy}
                    className="local-button primary"
                    onClick={() =>
                      action(async () => {
                        await api("/api/local/universe", preview);
                        setPreview(null);
                        await refresh();
                        setNotice("Universo importato e verificato.");
                      })
                    }
                  >
                    Conferma importazione
                  </button>
                  <button
                    className="local-button"
                    onClick={() => setPreview(null)}
                  >
                    Annulla
                  </button>
                </div>
              </div>
            )}
            <label>
              Cerca uno strumento
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Nome, ISIN, tipologia o valuta"
              />
            </label>
            <div className="local-table-wrap">
              <table className="local-table">
                <thead>
                  <tr>
                    <th>Strumento</th>
                    <th>ISIN</th>
                    <th>Tipologia</th>
                    <th>Valuta</th>
                  </tr>
                </thead>
                <tbody>
                  {(universe?.assets || [])
                    .filter((a) =>
                      `${a.l} ${a.isin} ${a.k} ${a.quoteCurrency}`
                        .toLowerCase()
                        .includes(search.toLowerCase()),
                    )
                    .map((a) => (
                      <tr key={a.isin || a._id}>
                        <td>{a.l}</td>
                        <td className="local-mono">{a.isin || a._id}</td>
                        <td>{a.k}</td>
                        <td>{a.quoteCurrency || "—"}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </section>
          <p className="local-footnote">
            Il motore verifica profilo, rischio, capitale, valuta e fattibilità.
            Prezzi e composizioni vengono recuperati con le tue API.
          </p>
        </>
      )}
      {section === "archivio" && (
        <>
          <div className="local-intro">
            <span className="local-eyebrow">IL TUO ARCHIVIO</span>
            <h2>
              Conserva le decisioni.
              <br />
              Portale con te.
            </h2>
            <p>
              Il backup contiene tutti i progetti, profili, portafogli,
              revisioni e universi. È cifrato con la passphrase che scegli. Le
              credenziali API restano escluse.
            </p>
          </div>
          <section className="local-card">
            <label>
              Passphrase del backup
              <input
                type="password"
                value={password}
                autoComplete="new-password"
                onChange={(e) => setPassword(e.target.value)}
                minLength={12}
                placeholder="Almeno 12 caratteri"
              />
            </label>
            <p>
              Conserva la passphrase in un luogo sicuro: serve anche sul
              computer su cui ripristinerai l’archivio.
            </p>
            <div className="local-actions">
              <button
                className="local-button primary"
                disabled={busy || password.length < 12}
                onClick={() =>
                  action(async () => {
                    download(
                      await api("/api/local/backup", { password }),
                      `unmatt-backup-${new Date()
                        .toISOString()
                        .slice(0, 10)}.json`,
                    );
                    setNotice("Backup cifrato esportato.");
                  })
                }
              >
                <DownloadSimple size={18} />
                Esporta backup cifrato
              </button>
              <label className="local-button">
                <UploadSimple size={18} />
                Scegli un backup
                <input
                  type="file"
                  accept=".json"
                  className="local-hidden-input"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file)
                      action(async () => {
                        if (file.size > 60 * 1024 * 1024)
                          throw Error("Il backup supera 60 MB.");
                        setBackup(JSON.parse(await file.text()));
                      });
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
            {!!backup && (
              <div className="local-preview">
                <h4>Ripristina l’archivio selezionato</h4>
                <p>
                  Il ripristino sostituisce tutti i progetti. Prima verrà
                  conservata una copia cifrata dell’archivio attuale. Inserisci
                  la passphrase del backup scelto.
                </p>
                <button
                  className="local-button"
                  disabled={busy || password.length < 12}
                  onClick={() =>
                    action(async () => {
                      await api("/api/local/restore", { backup, password });
                      sessionStorage.clear();
                      window.location.assign("/dashboard");
                    })
                  }
                >
                  Conferma ripristino
                </button>
              </div>
            )}
          </section>
          <section className="local-card">
            <h3>Aggiornamenti</h3>
            <p>
              Nell’app desktop usa il menu Unmatt → Cerca aggiornamenti.
              L’aggiornamento conserva l’archivio; crea comunque un backup prima
              di cambiare versione.
            </p>
          </section>
        </>
      )}
      {section === "confronto" && (
        <>
          <div className="local-intro">
            <span className="local-eyebrow">ALTERNATIVE E REVISIONI</span>
            <h2>
              Metti le scelte
              <br />
              una accanto all’altra.
            </h2>
            <p>
              Confronta due portafogli del progetto o una proposta con la
              revisione precedente, conservata quando applichi una modifica.
            </p>
          </div>
          <section className="local-card">
            <div className="local-grid">
              <label>
                Prima proposta
                <select
                  value={left}
                  onChange={(e) => {
                    setLeft(e.target.value);
                    setRevision(null);
                    setRight("");
                    if (e.target.value)
                      action(async () => {
                        const r = await api(
                          `/api/local/revisions?portfolioId=${e.target.value}`,
                        );
                        setRevision(r.revisions?.[0] || null);
                      });
                  }}
                >
                  <option value="">Scegli un portafoglio</option>
                  {portfolios.map((p, i) => (
                    <option key={p.id} value={p.id}>
                      Portafoglio {i + 1} ·{" "}
                      {money(
                        p.portfolioInput?.amount || 0,
                        p.portfolioInput?.baseCurrency,
                      )}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Seconda proposta
                <select
                  value={right}
                  onChange={(e) => setRight(e.target.value)}
                >
                  <option value="">Scegli un’alternativa</option>
                  {revision && (
                    <option value="revision">
                      Revisione precedente del portafoglio
                    </option>
                  )}
                  {portfolios
                    .filter((p) => p.id !== left)
                    .map((p, i) => (
                      <option key={p.id} value={p.id}>
                        Alternativa {i + 1} ·{" "}
                        {money(
                          p.portfolioInput?.amount || 0,
                          p.portfolioInput?.baseCurrency,
                        )}
                      </option>
                    ))}
                </select>
              </label>
            </div>
            {left && right ? (
              <div className="local-table-wrap">
                <table className="local-table">
                  <thead>
                    <tr>
                      <th>Strumento</th>
                      <th>Prima proposta</th>
                      <th>Seconda proposta</th>
                      <th>Differenza</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.isin}>
                        <td>
                          {r.name}
                          <small className="local-block">{r.isin}</small>
                        </td>
                        <td>{r.a.toFixed(2)}%</td>
                        <td>{r.b.toFixed(2)}%</td>
                        <td className={r.b - r.a > 0 ? "local-positive" : ""}>
                          {r.b - r.a > 0 ? "+" : ""}
                          {(r.b - r.a).toFixed(2)} punti
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="local-empty">
                <p>Seleziona due proposte per confrontare strumenti e pesi.</p>
                <Link href="/portfolio/create?mode=new" className="local-link">
                  Crea un’alternativa <ArrowUpRight size={18} />
                </Link>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
