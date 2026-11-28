"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChatCircleDots, X } from "@phosphor-icons/react";
import { BRAND, UI_CLS } from "@/lib/brand";
import { useUiCopy } from "@/components/i18n/UiLocaleProvider";

type ChatMessage = {
  role: "assistant" | "user";
  text: string;
  suggestAcademy?: boolean;
};

function cleanText(input: string) {
  return input.replace(/\s+/g, " ").trim().slice(0, 180);
}

function trimHistory(messages: ChatMessage[]) {
  if (messages.length <= 9) return messages;
  return [messages[0], ...messages.slice(messages.length - 8)];
}

export default function ProposalAssistantCard({
  portfolioId,
}: {
  portfolioId: string | null;
}) {
  const copy = useUiCopy().portfolioProposal.assistant;
  const storageKey = `portfolio-chat:${portfolioId ?? "current"}`;
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    { role: "assistant", text: copy.initial },
  ]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [storageReady, setStorageReady] = useState(false);
  const messagesRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) {
        setStorageReady(true);
        return;
      }
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        setStorageReady(true);
        return;
      }

      const restored = parsed
        .map((item) => {
          const role =
            item?.role === "assistant"
              ? "assistant"
              : item?.role === "user"
                ? "user"
                : null;
          const text =
            typeof item?.text === "string" ? item.text.trim().slice(0, 1800) : "";
          if (!role || !text) return null;
          return {
            role,
            text,
            suggestAcademy: role === "assistant" ? !!item?.suggestAcademy : false,
          } as ChatMessage;
        })
        .filter(Boolean) as ChatMessage[];

      if (restored.length) setMessages(trimHistory(restored));
    } catch {
      // no-op
    } finally {
      setStorageReady(true);
    }
  }, [storageKey]);

  useEffect(() => {
    if (!storageReady) return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(trimHistory(messages)));
    } catch {
      // no-op
    }
  }, [messages, storageKey, storageReady]);

  useEffect(() => {
    if (!open) return;
    const el = messagesRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, loading, open]);

  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", closeOnEscape);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  const canSend = useMemo(
    () => cleanText(draft).length > 0 && !loading,
    [draft, loading],
  );

  const placeholder = useMemo(
    () => copy.placeholder,
    [copy.placeholder],
  );

  async function sendQuestion(raw: string) {
    const question = cleanText(raw);
    if (!question || loading) return;

    const nextUserMessage: ChatMessage = { role: "user", text: question };
    const historyForServer = trimHistory(messages).slice(-8);

    setMessages((prev) => trimHistory([...prev, nextUserMessage]));
    setDraft("");
    setLoading(true);

    try {
      const r = await fetch("/api/bff/portfolio/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(portfolioId && portfolioId !== "current" ? { portfolioId } : {}),
          question,
          history: historyForServer,
        }),
      });

      const data = await r.json().catch(() => null);
      const answer =
        data && typeof data.answer === "string" && data.answer.trim()
          ? data.answer.trim()
          : null;
      const errorMessage =
        data && typeof data.error === "string" && data.error.trim()
          ? data.error.trim()
          : null;
      const suggestAcademy = !!(data && data.suggestAcademy === true);

      setMessages((prev) =>
        trimHistory([
          ...prev,
          {
            role: "assistant",
            text:
              answer ||
              errorMessage ||
              copy.fallback,
            suggestAcademy,
          },
        ]),
      );
    } catch {
      setMessages((prev) =>
        trimHistory([
          ...prev,
          {
            role: "assistant",
            text: copy.network,
          },
        ]),
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      {open ? (
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label={copy.close}
          className="fixed inset-0 z-40 cursor-default bg-[rgba(4,6,10,.72)] backdrop-blur-[2px]"
        />
      ) : null}

      <div className="fixed bottom-4 right-4 z-50 sm:bottom-6 sm:right-6">
        {open ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="portfolio-assistant-title"
            className="w-[calc(100vw-2rem)] max-w-[390px] overflow-hidden rounded-[18px] border shadow-[0_28px_90px_rgba(0,0,0,0.60)]"
          style={{ borderColor: BRAND.line, backgroundColor: BRAND.bgCard }}>
          <div className="flex items-start justify-between gap-3 border-b px-4 py-4"
            style={{ borderColor: BRAND.line, backgroundColor: BRAND.bgCard2 }}>
            <div>
              <div id="portfolio-assistant-title" className={UI_CLS.cardTitle}>
                {copy.title}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[var(--brand-text-muted)]">
                {copy.subtitle}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border transition"
              style={{
                borderColor: BRAND.line,
                backgroundColor: BRAND.bgCard,
                color: BRAND.textMuted,
              }}
              aria-label={copy.close}
            >
              <X size={16} />
            </button>
          </div>

          <div className="px-4 py-3">
            <div className="flex flex-wrap gap-2">
              {copy.quickQuestions.slice(0, 3).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => sendQuestion(item)}
                  disabled={loading}
                  className="rounded-full border px-3 py-1.5 text-[11px] font-semibold transition disabled:opacity-60"
                  style={{
                    borderColor: BRAND.line,
                    backgroundColor: BRAND.bgCard2,
                    color: BRAND.textMuted,
                  }}
                >
                  {item}
                </button>
              ))}
            </div>

            <div
              ref={messagesRef}
              className="mt-3 max-h-[260px] space-y-3 overflow-y-auto pr-1"
            >
              {messages.map((message, index) => (
                <div
                  key={`${message.role}-${index}`}
                  className={[
                    "max-w-[92%] rounded-[14px] border px-3.5 py-3 text-sm leading-relaxed",
                    message.role === "assistant"
                      ? ""
                      : "ml-auto",
                  ].join(" ")}
                  style={
                    message.role === "assistant"
                      ? {
                          borderColor: BRAND.line,
                          backgroundColor: BRAND.bgCard2,
                          color: BRAND.text,
                        }
                      : {
                          borderColor: "rgba(79,142,247,.24)",
                          backgroundColor: BRAND.blue,
                          color: "#fff",
                        }
                  }
                >
                  <div className="mb-1 text-[10px] font-extrabold uppercase tracking-[0.16em] text-[var(--brand-text-dim)]">
                    {message.role === "assistant"
                      ? copy.assistantLabel
                      : copy.userLabel}
                  </div>
                  <p className="whitespace-pre-line">{message.text}</p>

                </div>
              ))}

              {loading ? (
                <div
                  className="max-w-[92%] rounded-[14px] border px-3.5 py-3 text-sm"
                  style={{
                    borderColor: BRAND.line,
                    backgroundColor: BRAND.bgCard2,
                    color: BRAND.textMuted,
                  }}
                >
                  {copy.loading}
                </div>
              ) : null}
            </div>

            <div className="mt-3">
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                rows={3}
                maxLength={180}
                placeholder={placeholder}
                className="w-full resize-none rounded-[14px] border px-4 py-3 text-sm outline-none transition focus:ring-4"
                style={{
                  borderColor: BRAND.line,
                  backgroundColor: BRAND.bgCard2,
                  color: BRAND.text,
                }}
              />
              <div className="mt-2 flex items-center justify-between gap-3">
                <div className="text-[11px] leading-relaxed text-[var(--brand-text-dim)]">
                  {copy.hint}
                </div>
                <button
                  type="button"
                  onClick={() => sendQuestion(draft)}
                  disabled={!canSend}
                  className={[
                    "inline-flex shrink-0 items-center justify-center rounded-[10px] px-3 py-2 text-xs font-semibold transition",
                    canSend
                      ? ""
                      : "cursor-not-allowed border text-[var(--brand-text-dim)]",
                  ].join(" ")}
                  style={
                    canSend
                      ? {
                          backgroundColor: BRAND.green,
                          color: "#071224",
                        }
                      : {
                          borderColor: BRAND.line,
                          backgroundColor: BRAND.bgCard,
                          color: BRAND.textDim,
                        }
                  }
                >
                  {copy.ask}
                </button>
              </div>
            </div>


          </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="ml-auto inline-flex items-center gap-2 rounded-full px-4 py-3 text-sm font-semibold shadow-[0_18px_50px_rgba(0,0,0,0.28)] transition"
            style={{ backgroundColor: BRAND.green, color: "#071224" }}
          >
            <ChatCircleDots size={18} weight="fill" />
            {copy.collapsed}
          </button>
        )}
      </div>
    </>
  );
}
