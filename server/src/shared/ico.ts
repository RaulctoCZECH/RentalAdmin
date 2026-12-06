/** Returns a real Czech/company IČO, hiding synthetic internal FO-... placeholders for natural persons. */
export function formatRealIco(ico?: string | null): string | undefined {
  const trimmed = ico?.trim();
  if (!trimmed || /^FO-/i.test(trimmed)) return undefined;
  return trimmed;
}
