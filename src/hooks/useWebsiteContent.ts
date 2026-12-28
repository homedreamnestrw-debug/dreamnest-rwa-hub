import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const CACHE_KEY = "dn-website-content";

function readCache(): Record<string, string> | undefined {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : undefined;
  } catch {
    return undefined;
  }
}

export function useWebsiteContent() {
  const { data, isLoading } = useQuery({
    queryKey: ["website-content"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_public_website_content");
      if (error) throw error;
      const map: Record<string, string> = {};
      // A text cleared in Settings goes back to the built-in wording instead of leaving a gap.
      for (const row of data ?? []) {
        if (row.content_value?.trim()) map[row.content_key] = row.content_value;
      }
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(map));
      } catch {
        /* storage full or blocked: ignore */
      }
      return map;
    },
    // Last saved texts show instantly on repeat visits (no flash of the
    // built-in wording), then refresh in the background.
    initialData: readCache,
    initialDataUpdatedAt: 0,
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });

  return { content: data ?? {}, isLoading };
}
