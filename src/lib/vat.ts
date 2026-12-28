export const DEFAULT_VAT = 18;

/** The VAT rate from Settings, as a percentage. 0 is a real answer (no VAT), not a missing one. */
export function vatPercent(settings: { vat_percentage?: number | string | null } | null | undefined): number {
  const rate = settings?.vat_percentage;
  if (rate === null || rate === undefined || rate === "") return DEFAULT_VAT;
  return Number.isFinite(Number(rate)) ? Number(rate) : DEFAULT_VAT;
}
