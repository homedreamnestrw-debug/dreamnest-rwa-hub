import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { OpeningHours } from "@/lib/openingHours";

/** Added by later database updates, so the generated types may not have them yet, nor may the answer. */
interface Added {
  free_delivery_from?: number | null;
  opening_hours?: OpeningHours | null;
  pay_code?: string;
  pay_code_name?: string;
}

async function load() {
  const { data, error } = await supabase.rpc("get_public_business_settings");
  if (error) throw error;
  const row = data?.[0];
  return row ? (row as Omit<typeof row, keyof Added> & Added) : null;
}

/** The settings any visitor may see: delivery, VAT, pay code, opening hours. */
export const usePublicSettings = () => useQuery({ queryKey: ["business-settings-public"], queryFn: load });
