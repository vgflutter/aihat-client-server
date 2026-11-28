"use client";

import { useEffect, useRef, type ReactNode } from "react";

type ConfirmModalProps = {
  open: boolean;
  title: string;
  body?: ReactNode;
  eyebrow?: string;
  cancelLabel: string;
  confirmLabel: string;
  busy?: boolean;
  tone?: "primary" | "danger";
  onCancel: () => void;
  onConfirm: () => void;
};

export default function ConfirmModal({
  open,
  title,
  body,
  eyebrow,
  cancelLabel,
  confirmLabel,
  busy = false,
  tone = "primary",
  onCancel,
  onConfirm,
}: ConfirmModalProps) {
  const cancelButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    cancelButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [busy, onCancel, open]);

  if (!open) return null;

  const confirmClass =
    tone === "danger"
      ? "border border-[rgba(248,113,113,.34)] bg-[rgba(248,113,113,.14)] text-[var(--brand-rose)] hover:bg-[rgba(248,113,113,.22)]"
      : "border border-[var(--brand-green)] bg-[var(--brand-green)] text-[#071224] hover:bg-[#00bf7c]";

  return (
    <div className="fixed inset-0 z-[160] flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="unmatt-confirm-title"
        className="w-full max-w-[520px] rounded-[14px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-6 shadow-[0_28px_100px_rgba(0,0,0,.62)]"
      >
        {eyebrow ? (
          <div className="text-[10px] font-extrabold uppercase tracking-[.14em] text-[var(--brand-text-dim)]">
            {eyebrow}
          </div>
        ) : null}
        <h2
          id="unmatt-confirm-title"
          className={`${eyebrow ? "mt-4" : ""} text-[26px] font-extrabold leading-tight tracking-[-0.03em] text-[var(--brand-text)]`}
        >
          {title}
        </h2>
        {body ? (
          <div className="mt-5 text-[13.5px] font-semibold leading-7 text-[var(--brand-text-muted)]">
            {body}
          </div>
        ) : null}

        <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-[var(--brand-line)] pt-5">
          <button
            ref={cancelButtonRef}
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="inline-flex min-w-[130px] items-center justify-center rounded-[8px] border border-[var(--brand-line-strong)] bg-transparent px-5 py-2.5 text-[13px] font-extrabold text-[var(--brand-text-muted)] hover:bg-[var(--brand-bg-card)] hover:text-[var(--brand-text)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`inline-flex min-w-[130px] items-center justify-center rounded-[8px] px-5 py-2.5 text-[13px] font-extrabold transition disabled:cursor-not-allowed disabled:opacity-50 ${confirmClass}`}
          >
            {confirmLabel}
          </button>
        </div>
      </section>
    </div>
  );
}
