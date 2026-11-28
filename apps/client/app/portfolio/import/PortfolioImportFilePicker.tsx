import { BRAND } from "@/lib/brand";

export const MAX_PORTFOLIO_SCREENSHOTS = 5;
export const MAX_PORTFOLIO_IMPORT_BYTES = 8 * 1024 * 1024;

const ACCEPTED_PORTFOLIO_FILES =
  ".csv,.tsv,.txt,.pdf,.png,.jpg,.jpeg";

type SelectionErrors = {
  tooManyScreenshots: string;
  mixedFiles: string;
  filesTooLarge: string;
};

function isScreenshot(file: File) {
  const mimeType = file.type.trim().toLowerCase();
  const fileName = file.name.trim().toLowerCase();
  return (
    mimeType === "image/png" ||
    mimeType === "image/jpeg" ||
    fileName.endsWith(".png") ||
    fileName.endsWith(".jpg") ||
    fileName.endsWith(".jpeg")
  );
}

export function portfolioImportSelectionError(
  files: File[],
  errors: SelectionErrors,
) {
  if (files.length > MAX_PORTFOLIO_SCREENSHOTS) {
    return errors.tooManyScreenshots;
  }
  if (files.length > 1 && !files.every(isScreenshot)) {
    return errors.mixedFiles;
  }
  if (
    files.reduce((total, file) => total + file.size, 0) >
    MAX_PORTFOLIO_IMPORT_BYTES
  ) {
    return errors.filesTooLarge;
  }
  return null;
}

export default function PortfolioImportFilePicker({
  disabled,
  files,
  label,
  hint,
  selectedLabel,
  removeLabel,
  onSelect,
  onRemove,
}: {
  disabled: boolean;
  files: File[];
  label: string;
  hint: string;
  selectedLabel: string;
  removeLabel: string;
  onSelect: (files: File[]) => void;
  onRemove: (index: number) => void;
}) {
  return (
    <div
      className="rounded-[18px] border bg-[var(--brand-bg-card)] p-4"
      style={{ borderColor: BRAND.line }}
    >
      <label className="block">
        <span className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--brand-text-dim)]">
          {label}
        </span>
        <input
          type="file"
          accept={ACCEPTED_PORTFOLIO_FILES}
          multiple
          disabled={disabled}
          onChange={(event) => {
            onSelect(Array.from(event.target.files ?? []));
            event.currentTarget.value = "";
          }}
          className="mt-3 w-full rounded-[12px] border bg-[var(--brand-bg)] px-4 py-2 text-sm text-[var(--brand-text-muted)] file:mr-3 file:rounded-[10px] file:border-0 file:bg-[var(--brand-bg-card)] file:px-3 file:py-2 file:text-sm file:font-semibold file:text-[var(--brand-text-muted)] disabled:cursor-not-allowed"
          style={{ borderColor: BRAND.line }}
        />
      </label>

      <p className="mt-3 text-xs leading-5 text-[var(--brand-text-dim)]">
        {hint}
      </p>

      {files.length > 0 ? (
        <div className="mt-3 space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--brand-text-dim)]">
            {selectedLabel} ({files.length})
          </p>
          {files.map((file, index) => (
            <div
              key={`${file.name}-${file.size}-${file.lastModified}-${index}`}
              className="flex items-center justify-between gap-3 rounded-[10px] border px-3 py-2"
              style={{ borderColor: BRAND.line }}
            >
              <span className="min-w-0 truncate text-sm text-[var(--brand-text-muted)]">
                {file.name}
              </span>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onRemove(index)}
                className="shrink-0 text-xs font-semibold text-[var(--brand-rose)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {removeLabel}
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
