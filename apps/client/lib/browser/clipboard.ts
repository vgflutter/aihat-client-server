type ClipboardWriter = {
  writeText: (value: string) => Promise<void>;
};

export async function copyPlainTextToClipboard(
  value: string,
  writer?: ClipboardWriter,
) {
  const text = value.trim();
  if (!text) return false;

  const clipboard =
    writer ??
    (typeof navigator !== "undefined" ? navigator.clipboard : undefined);
  if (!clipboard?.writeText) return false;

  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
