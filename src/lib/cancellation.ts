export type CancellationStockOrder = {
  channel?: string | null;
  payment_approved?: boolean | null;
  stock_reverted?: boolean | null;
};

/** POS sales deduct on creation; online sales deduct only after payment approval. */
export function stockWasDeducted(order?: CancellationStockOrder | null): boolean {
  return !!order && (order.channel === "in_store" || order.payment_approved === true);
}

/** A cancellation may restore stock once, and only when a deduction actually happened. */
export function canRestoreStock(order?: CancellationStockOrder | null): boolean {
  return stockWasDeducted(order) && order?.stock_reverted !== true;
}

export function shouldRestoreStock(order: CancellationStockOrder | null | undefined, requested: boolean): boolean {
  return requested && canRestoreStock(order);
}

export function cancellationReasonError(reason: string): string | null {
  const length = reason.trim().length;
  if (length < 3) return "Enter a cancellation reason (at least 3 characters).";
  if (length > 500) return "Keep the cancellation reason under 500 characters.";
  return null;
}
