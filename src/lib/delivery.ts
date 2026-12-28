interface DeliverySettings { delivery_fee?: number | null; free_delivery_from?: number | null }

/** Same rule as place_online_order in the database, which has the last word. */
export function deliveryFeeFor(subtotal: number, settings: DeliverySettings | null | undefined): number {
  const from = settings?.free_delivery_from;
  return from != null && subtotal >= Number(from) ? 0 : Number(settings?.delivery_fee ?? 0);
}

/** How much more to buy for free delivery; null when there is nothing to gain. */
export function leftForFreeDelivery(subtotal: number, settings: DeliverySettings | null | undefined): number | null {
  const from = settings?.free_delivery_from;
  return from != null && Number(settings?.delivery_fee ?? 0) > 0 && subtotal > 0 && subtotal < Number(from) ? Number(from) - subtotal : null;
}
