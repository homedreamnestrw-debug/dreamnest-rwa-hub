import { supabase } from "@/integrations/supabase/client";

export const SITE_URL = "https://dreamnestrw.com";

export type WhatsAppRequestKind = "product" | "cart" | "wishlist";

export interface WhatsAppLine {
  product_id: string;
  variant_id?: string | null;
  name: string;
  variant_name?: string | null;
  quantity: number;
  unit_price: number;
  /** Highest price when no option is chosen yet; the message then says "from". */
  max_price?: number;
  slug?: string | null;
}

const REF_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Short reference the shop can quote back, e.g. DN-K7Q2MX. */
export function makeOrderRef(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return "DN-" + Array.from(bytes, (b) => REF_ALPHABET[b % REF_ALPHABET.length]).join("");
}

export const formatRwf = (n: number) => `Rwf ${Math.round(n).toLocaleString("en-US")}`;

export const productUrl = (slug: string) => `${SITE_URL}/product/${slug}`;

export function buildOrderMessage(lines: WhatsAppLine[], ref: string, kind: WhatsAppRequestKind): string {
  const intro = kind === "wishlist" ? "Hello DreamNest! I'm interested in these pieces:" : "Hello DreamNest! I'd like to order:";
  const isFrom = (l: WhatsAppLine) => l.max_price != null && l.max_price > l.unit_price;
  const body = lines.map((l) => {
    const label = l.variant_name ? `${l.name} (${l.variant_name})` : l.name;
    return `• ${label} ×${l.quantity} — ${isFrom(l) ? "from " : ""}${formatRwf(l.unit_price * l.quantity)}`;
  });
  const subtotal = lines.reduce((s, l) => s + l.unit_price * l.quantity, 0);
  const parts = [intro, "", ...body, "", `Subtotal: ${lines.some(isFrom) ? "from " : ""}${formatRwf(subtotal)}`, "Delivery: please confirm", `Ref: ${ref}`];
  if (lines.length === 1 && lines[0].slug) parts.push("", productUrl(lines[0].slug));
  return parts.join("\n");
}

/** `number` is the shop's WhatsApp, from useShopDetails(). */
export const whatsappChatUrl = (number: string, text: string) =>
  `https://wa.me/${number}?text=${encodeURIComponent(text)}`;

/** Share to any WhatsApp contact (no fixed number). */
export const whatsappShareUrl = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;

/**
 * Prepare a WhatsApp order: returns the chat URL right away (so the link can open
 * without popup blockers) and saves the request for the Admin list in the background.
 */
export function startWhatsAppOrder(number: string, lines: WhatsAppLine[], kind: WhatsAppRequestKind): string {
  const ref = makeOrderRef();
  const url = whatsappChatUrl(number, buildOrderMessage(lines, ref, kind));
  (supabase.rpc as any)("log_whatsapp_order_request", {
    p_ref: ref,
    p_kind: kind,
    p_items: lines.map((l) => ({ product_id: l.product_id, variant_id: l.variant_id ?? null, quantity: l.quantity })),
  }).then(({ error }: { error: unknown }) => {
    if (error) console.warn("WhatsApp request not saved", error);
  });
  return url;
}

/**
 * Share a link through the phone's share sheet (WhatsApp, Instagram DM, Status...).
 * Falls back to WhatsApp on computers. Returns how it was shared.
 */
export async function shareLink(opts: { title: string; text: string; url: string }): Promise<"shared" | "whatsapp" | "cancelled"> {
  if (typeof navigator !== "undefined" && navigator.share) {
    try {
      await navigator.share(opts);
      return "shared";
    } catch (e: any) {
      if (e?.name === "AbortError") return "cancelled";
    }
  }
  window.open(whatsappShareUrl(`${opts.text}\n${opts.url}`), "_blank", "noopener,noreferrer");
  return "whatsapp";
}
