"use client";

import {
  createContext,
  startTransition,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import {
  UI_LOCALE_COOKIE,
  UI_LOCALE_STORAGE_KEY,
  getUiCopy,
  normalizeUiLocale,
  type UiLocale,
} from "@/lib/i18n/ui-copy";

type UiLocaleContextValue = {
  locale: UiLocale;
  copy: ReturnType<typeof getUiCopy>;
  setLocale: (locale: UiLocale, options?: { persistRemote?: boolean }) => void;
};

type AccountMePayload = {
  user?: {
    preferences?: {
      uiLocale?: string | null;
      contentLocale?: string | null;
    } | null;
  } | null;
};

const UiLocaleContext = createContext<UiLocaleContextValue | null>(null);

function readCookie(name: string) {
  if (typeof document === "undefined") return null;
  const entry = document.cookie
    .split("; ")
    .find((item) => item.startsWith(`${name}=`));
  return entry ? decodeURIComponent(entry.slice(name.length + 1)) : null;
}

function writeLocaleCookie(locale: UiLocale) {
  if (typeof document === "undefined") return;
  document.cookie = `${UI_LOCALE_COOKIE}=${encodeURIComponent(
    locale,
  )}; path=/; max-age=31536000; samesite=lax`;
}

function persistLocalUiLocale(locale: UiLocale) {
  writeLocaleCookie(locale);
  window.localStorage.setItem(UI_LOCALE_STORAGE_KEY, locale);
  document.documentElement.lang = locale;
}

async function loadRemoteUiLocale(): Promise<UiLocale | null> {
  const response = await fetch("/api/bff/account/me", {
    cache: "no-store",
  }).catch(() => null);

  if (!response?.ok) return null;

  const data = (await response
    .json()
    .catch(() => null)) as AccountMePayload | null;
  const remoteLocale =
    data?.user?.preferences?.uiLocale ??
    data?.user?.preferences?.contentLocale ??
    null;

  return remoteLocale ? normalizeUiLocale(remoteLocale) : null;
}

async function saveRemoteUiLocale(locale: UiLocale) {
  await fetch("/api/bff/account/me", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      uiLocale: locale,
      contentLocale: locale,
      localeSource: "manual",
    }),
  }).catch(() => null);
}

export function UiLocaleProvider({
  initialLocale,
  syncRemoteLocale = true,
  children,
}: {
  initialLocale: UiLocale;
  syncRemoteLocale?: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  const [locale, setLocaleState] = useState<UiLocale>(initialLocale);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      const stored =
        readCookie(UI_LOCALE_COOKIE) ??
        window.localStorage.getItem(UI_LOCALE_STORAGE_KEY) ??
        initialLocale;
      const next = normalizeUiLocale(stored);
      if (cancelled) return;

      setLocaleState(next);
      persistLocalUiLocale(next);

      if (!syncRemoteLocale) return;

      const remoteLocale = await loadRemoteUiLocale();
      if (cancelled || !remoteLocale || remoteLocale === next) return;

      setLocaleState(remoteLocale);
      persistLocalUiLocale(remoteLocale);
      startTransition(() => router.refresh());
    })();

    return () => {
      cancelled = true;
    };
  }, [initialLocale, router, syncRemoteLocale]);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const value = useMemo<UiLocaleContextValue>(
    () => ({
      locale,
      copy: getUiCopy(locale),
      setLocale(nextLocale, options = { persistRemote: true }) {
        const next = normalizeUiLocale(nextLocale);
        setLocaleState(next);
        persistLocalUiLocale(next);
        if (syncRemoteLocale && options.persistRemote !== false) {
          void saveRemoteUiLocale(next);
        }
        if (locale !== next) {
          startTransition(() => router.refresh());
        }
      },
    }),
    [locale, router, syncRemoteLocale],
  );

  return (
    <UiLocaleContext.Provider value={value}>
      {children}
    </UiLocaleContext.Provider>
  );
}

export function useUiLocale() {
  const value = useContext(UiLocaleContext);
  if (!value) {
    throw new Error("useUiLocale must be used inside UiLocaleProvider");
  }
  return value;
}

export function useUiCopy() {
  return useUiLocale().copy;
}
