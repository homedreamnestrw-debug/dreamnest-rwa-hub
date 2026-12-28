import { useMemo } from "react";
import { useWebsiteContent } from "@/hooks/useWebsiteContent";
import { shopDetails } from "@/lib/shopDetails";

/** The shop's address, phone, email and WhatsApp, as last saved in admin Settings. */
export function useShopDetails() {
  const { content } = useWebsiteContent();
  return useMemo(() => shopDetails(content), [content]);
}
