"use client";

import { UI_CLS } from "@/lib/brand";

export const MAX_PREFERENCE_TAGS = 3;

type PreferenceTagOption = {
  value: string;
  label: string;
};

type PreferenceTagInputProps = {
  value?: string[];
  onChange: (value: string[]) => void;
  options: PreferenceTagOption[];
  placeholder: string;
  removeLabel: string;
  limitLabel: string;
  disabled?: boolean;
};

export default function PreferenceTagInput({
  value = [],
  onChange,
  options,
  placeholder,
  removeLabel,
  limitLabel,
  disabled = false,
}: PreferenceTagInputProps) {
  const optionsByValue = new Map(options.map((option) => [option.value, option]));
  const tags = value
    .filter((themeId) => optionsByValue.has(themeId))
    .slice(0, MAX_PREFERENCE_TAGS);
  const atLimit = tags.length >= MAX_PREFERENCE_TAGS;
  const availableOptions = options.filter(
    (option) => !tags.includes(option.value),
  );

  function removeTag(index: number) {
    onChange(tags.filter((_, currentIndex) => currentIndex !== index));
  }

  return (
    <div className="space-y-2">
      {tags.length ? (
        <div className="flex flex-wrap gap-2" aria-live="polite">
          {tags.map((tag, index) => (
            <span
              key={`${tag}-${index}`}
              className="inline-flex items-center gap-2 rounded-full border border-[rgba(0,212,138,.3)] bg-[rgba(0,212,138,.09)] px-3 py-1.5 text-xs font-extrabold text-[var(--brand-green)]"
            >
              {optionsByValue.get(tag)?.label ?? tag}
              <button
                type="button"
                onClick={() => removeTag(index)}
                disabled={disabled}
                aria-label={`${removeLabel}: ${tag}`}
                className="text-sm leading-none text-[var(--brand-text-muted)] transition hover:text-[var(--brand-text)] disabled:cursor-not-allowed disabled:opacity-45"
              >
                ×
              </button>
            </span>
          ))}
        </div>
      ) : null}

      <select
        value=""
        disabled={disabled || atLimit || availableOptions.length === 0}
        onChange={(event) => {
          const themeId = event.target.value;
          if (!themeId || tags.includes(themeId)) return;
          onChange([...tags, themeId]);
        }}
        className={`${UI_CLS.input} min-w-0`}
      >
        <option value="">{atLimit ? limitLabel : placeholder}</option>
        {availableOptions.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <p className="text-xs font-semibold text-[var(--brand-text-dim)]">
        {tags.length}/{MAX_PREFERENCE_TAGS} · {limitLabel}
      </p>
    </div>
  );
}
