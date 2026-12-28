import { whatsAppNumber } from "@/lib/purchasing";
import { DEFAULT_SHOP_ADDRESS } from "@/lib/storeAddress";

// Shown only until the details saved in admin Settings have loaded, or when one of them is empty.
export const DEFAULT_PHONE = "+250 788 742 122";
export const DEFAULT_EMAIL = "sales@dreamnestrw.com";
const DEFAULT_WHATSAPP = "250788742122";

/** 250788742122 as +250 788 742 122. */
export const prettyNumber = (digits: string) =>
  digits.startsWith("250") ? `+${digits.replace(/^(\d{3})(\d{3})(\d{3})(\d+)$/, "$1 $2 $3 $4")}` : `+${digits}`;

export const phoneHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;

export function shopDetails(content: Record<string, string>) {
  const phone = content.contact_phone || DEFAULT_PHONE;
  const whatsapp = whatsAppNumber(content.contact_whatsapp) ?? DEFAULT_WHATSAPP;
  return {
    address: content.contact_address || DEFAULT_SHOP_ADDRESS,
    phone,
    phoneHref: phoneHref(phone),
    email: content.contact_email || DEFAULT_EMAIL,
    /** Digits only, as WhatsApp links want them. */
    whatsapp,
    whatsappPretty: prettyNumber(whatsapp),
  };
}
