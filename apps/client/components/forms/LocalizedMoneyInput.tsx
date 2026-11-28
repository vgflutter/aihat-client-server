"use client";

import {
  useLayoutEffect,
  useMemo,
  useRef,
  type InputHTMLAttributes,
} from "react";
import { useUiLocale } from "@/components/i18n/UiLocaleProvider";
import {
  formatLocalizedMoneyInput,
  normalizeLocalizedMoneyInput,
} from "@/lib/i18n/money-input";
import type { UiLocale } from "@/lib/i18n/ui-copy";

type LocalizedMoneyInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "value" | "defaultValue" | "onChange" | "inputMode"
> & {
  value: string | number | null | undefined;
  onValueChange: (value: string) => void;
  locale?: UiLocale;
  maximumFractionDigits?: number;
};

function caretAfterDigitCount(value: string, digitCount: number) {
  if (digitCount <= 0) return 0;

  let digitsSeen = 0;
  for (let index = 0; index < value.length; index += 1) {
    if (/\d/.test(value[index])) digitsSeen += 1;
    if (digitsSeen === digitCount) return index + 1;
  }

  return value.length;
}

export default function LocalizedMoneyInput({
  value,
  onValueChange,
  locale: localeOverride,
  maximumFractionDigits = 2,
  onBlur,
  ...props
}: LocalizedMoneyInputProps) {
  const { locale } = useUiLocale();
  const activeLocale = localeOverride ?? locale;
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingCaret = useRef<
    { digitCount: number; wasAtEnd: boolean } | undefined
  >(undefined);
  const formattedValue = useMemo(
    () =>
      formatLocalizedMoneyInput(value, activeLocale, maximumFractionDigits),
    [activeLocale, maximumFractionDigits, value],
  );

  useLayoutEffect(() => {
    const caret = pendingCaret.current;
    const input = inputRef.current;
    if (!caret || !input || document.activeElement !== input) return;

    const position = caret.wasAtEnd
      ? formattedValue.length
      : caretAfterDigitCount(formattedValue, caret.digitCount);
    input.setSelectionRange(position, position);
    pendingCaret.current = undefined;
  }, [formattedValue]);

  return (
    <input
      {...props}
      ref={inputRef}
      type="text"
      inputMode="decimal"
      value={formattedValue}
      onChange={(event) => {
        const rawValue = event.currentTarget.value;
        const selectionStart = event.currentTarget.selectionStart ?? rawValue.length;
        pendingCaret.current = {
          digitCount: rawValue.slice(0, selectionStart).replace(/\D/g, "").length,
          wasAtEnd: selectionStart === rawValue.length,
        };
        onValueChange(
          normalizeLocalizedMoneyInput(
            rawValue,
            activeLocale,
            maximumFractionDigits,
          ),
        );
      }}
      onBlur={(event) => {
        if (typeof value === "string" && value.endsWith(".")) {
          onValueChange(value.slice(0, -1));
        }
        onBlur?.(event);
      }}
    />
  );
}
