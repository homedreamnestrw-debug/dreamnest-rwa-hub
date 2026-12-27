import { useMutation } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

export interface CreativeAssetInput {
  asset_type: "product_card" | "announcement" | "bundle";
  product_id?: string | null;
  template_key?: string | null;
  style_variant?: string | null;
  platform_format?: string | null;
  config: Record<string, unknown>;
  caption?: string | null;
}

export function useCreativeHistory() {
  const { user } = useAuth();

  const log = useMutation({
    mutationFn: async (input: CreativeAssetInput) => {
      const payload: any = { ...input, created_by: user?.id ?? null };
      const { data, error } = await (supabase.from("creative_assets") as any)
        .insert(payload)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
  });

  return { log };
}
