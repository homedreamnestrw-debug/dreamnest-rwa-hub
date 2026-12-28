import { useQuery } from "@tanstack/react-query";
import { loadMenuCounts } from "@/lib/dayBoard";

/** How much is waiting on each admin page, by page address. Shared by the side menu and the top shortcuts. */
export function useMenuCounts() {
  const { data: counts = {}, refetch } = useQuery({ queryKey: ["admin-menu-counts"], queryFn: loadMenuCounts, refetchInterval: 60_000 });
  return { counts, refetch };
}
