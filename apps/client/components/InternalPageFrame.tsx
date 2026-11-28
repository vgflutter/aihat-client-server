"use client";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import {
  SquaresFour,
  Briefcase,
  UserCircle,
  ArrowsLeftRight,
  Plugs,
  Globe,
  Archive,
  ShieldCheck,
} from "@phosphor-icons/react";
import UnmattLogo from "./UnmattLogo";
type ActiveKey =
  | "dashboard"
  | "investor"
  | "portfolio"
  | "account"
  | "academy"
  | "expert"
  | "macro"
  | "ideas"
  | "brokers"
  | "progetti"
  | "importazioni"
  | "universo"
  | "archivio"
  | "confronto";
const items = [
  ["dashboard", "/dashboard", "Panoramica", SquaresFour],
  ["progetti", "/progetti", "Progetti", Briefcase],
  ["investor", "/investor", "Profilo investitore", UserCircle],
  ["portfolio", "/portfolio", "Portafogli", Briefcase],
  ["confronto", "/confronto", "Confronta", ArrowsLeftRight],
  ["importazioni", "/importazioni", "Importazioni e API", Plugs],
  ["universo", "/universo", "Universo investibile", Globe],
  ["archivio", "/archivio", "Archivio e backup", Archive],
] as const;
export default function InternalPageFrame({
  active,
  children,
  padded = true,
  contentClassName,
  headerTitle,
  headerSubtitle,
  headerActions,
  mobileHeaderActions,
}: {
  active: ActiveKey;
  children: ReactNode;
  portfolioLocked?: boolean;
  background?: string;
  padded?: boolean;
  contentClassName?: string;
  headerTitle?: string;
  headerSubtitle?: string;
  headerActions?: ReactNode;
  mobileHeaderContext?: ReactNode;
  mobileHeaderActions?: ReactNode;
  mobileMenuActions?: ReactNode;
}) {
  const [projects, setProjects] = useState<{ _id: string; name: string }[]>([]),
    [selected, setSelected] = useState("personal"),
    [error, setError] = useState("");
  useEffect(() => {
    fetch("/api/local/state")
      .then((r) => r.json())
      .then((s) => {
        setProjects(s.projects || []);
        setSelected(s.projectId);
      })
      .catch(() => setError("Archivio non disponibile."));
  }, []);
  async function select(id: string) {
    try {
      const r = await fetch("/api/local/projects/select", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (!r.ok) throw Error();
      sessionStorage.clear();
      for (const key of Object.keys(localStorage))
        if (/portfolio|wizard|import-review/.test(key))
          localStorage.removeItem(key);
      window.location.assign("/dashboard");
    } catch {
      setError("Cambio progetto non riuscito.");
    }
  }
  return (
    <div className="local-app">
      <aside className="local-sidebar print-hide">
        <Link href="/dashboard" className="local-logo">
          <UnmattLogo />
          <span>PERSONAL WORKSPACE</span>
        </Link>
        <div className="local-project">
          <label htmlFor="current-project">Progetto attivo</label>
          <select
            id="current-project"
            value={selected}
            onChange={(e) => select(e.target.value)}
          >
            {projects.map((p) => (
              <option key={p._id} value={p._id}>
                {p.name}
              </option>
            ))}
          </select>
          {error && <small role="alert">{error}</small>}
        </div>
        <nav aria-label="Navigazione principale">
          {items.map(([key, href, label, Icon]) => (
            <Link
              key={key}
              href={href}
              className={active === key ? "active" : ""}
            >
              <Icon size={20} weight={active === key ? "fill" : "regular"} />
              {label}
            </Link>
          ))}
        </nav>
        <div className="local-private">
          <ShieldCheck size={22} />
          <div>
            <strong>Sul tuo computer</strong>
            <span>Archivio locale · API personali</span>
          </div>
        </div>
      </aside>
      <main className="local-main print-main">
        <header className="local-topbar print-hide">
          <div>
            <span className="local-eyebrow">
              IL TUO LABORATORIO DI PORTAFOGLIO
            </span>
            <h1>
              {headerTitle ||
                items.find((x) => x[0] === active)?.[2] ||
                "Unmatt"}
            </h1>
            {headerSubtitle && <p>{headerSubtitle}</p>}
          </div>
          <div>{mobileHeaderActions || headerActions}</div>
        </header>
        <div
          className={
            contentClassName ||
            (padded ? "local-content" : "local-content local-content-wide")
          }
        >
          {children}
        </div>
      </main>
    </div>
  );
}
