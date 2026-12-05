/** Missing branch stock is unavailable, never a fallback to global inventory. */
export function branchQuantity(stock: ReadonlyMap<string, number>, id: string): number {
  return Math.max(0, stock.get(id) ?? 0);
}

export function primaryPOSLocation(
  locations: readonly { id: string; created_at: string }[],
  assignedLocationId: string | null,
): string {
  if (assignedLocationId) return assignedLocationId;
  return [...locations].sort((a, b) => a.created_at.localeCompare(b.created_at))[0]?.id ?? "";
}