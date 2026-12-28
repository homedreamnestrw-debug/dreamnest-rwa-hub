import { usePublicSettings } from "@/hooks/usePublicSettings";
import { payDetails } from "@/lib/payment";

/** Undefined while loading or when it could not be read: an old pay code must never be shown as the current one. */
export function usePayDetails() {
  const { data, isError } = usePublicSettings();
  return { pay: data && !isError ? payDetails(data) : undefined, failed: isError || data === null };
}
