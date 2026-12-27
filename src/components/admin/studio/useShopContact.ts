import { useMemo } from "react";
import { useWebsiteContent } from "@/hooks/useWebsiteContent";
import { posterAddress } from "./templates/luxuryFrameLayout";
import { DEFAULT_OVERLAYS, type OverlayToggles } from "./templates/productCardRenderers";

export interface ShopContact {
  address: string;
  phone: string;
}

/** The shop's address and phone from admin Settings, as posters write them. */
export function useShopContact(): ShopContact {
  const { contact_address, contact_phone } = useWebsiteContent().content;
  return useMemo(
    () => ({
      address: contact_address ? posterAddress(contact_address) : DEFAULT_OVERLAYS.addressText,
      phone: contact_phone || DEFAULT_OVERLAYS.phoneText || "",
    }),
    [contact_address, contact_phone],
  );
}

/** Puts them on a poster, unless the user has already typed others in the Studio. */
export function withShopContact(o: OverlayToggles, { address, phone }: ShopContact): OverlayToggles {
  const addressText = o.addressText === DEFAULT_OVERLAYS.addressText ? address : o.addressText;
  const phoneText = o.phoneText === DEFAULT_OVERLAYS.phoneText ? phone : o.phoneText;
  return addressText === o.addressText && phoneText === o.phoneText ? o : { ...o, addressText, phoneText };
}
