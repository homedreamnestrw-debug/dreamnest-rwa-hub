import { useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { BranchFilter } from "@/components/admin/BranchFilter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import { useDebounced } from "@/hooks/useDebounced";
import { supabase } from "@/integrations/supabase/client";
import { loadStaffNames } from "@/lib/staffNames";
import type { StockMove } from "@/lib/stock";
import { ChipButton } from "./ChipButton";
import { MoveRow } from "./MoveRow";

type Row = StockMove & { products: { name: string } | null; product_variants: { variant_name: string } | null; stock_locations: { name: string } | null };
const PAGE = 50;
const KINDS = [["all", "All"], ["sale", "Sales"], ["restock", "Deliveries"], ["adjustment", "Corrections"], ["return", "Returns"], ["transfer", "Moves"]] as const;

export function StockHistory() {
  const { isBranchLocked, assignedLocationId } = useAuth();
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>("all");
  const [branch, setBranch] = useState(isBranchLocked && assignedLocationId ? assignedLocationId : "all");
  const [typed, setTyped] = useState("");
  const search = useDebounced(typed.trim(), 300);
  const { data: names = {} } = useQuery({ queryKey: ["staff-names"], queryFn: loadStaffNames, staleTime: 5 * 60_000 });

  const { data, isLoading, error, hasNextPage, fetchNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ["stock-history", kind, branch, search],
    initialPageParam: 0,
    refetchOnMount: "always",
    queryFn: async ({ pageParam }) => {
      let query = supabase.from("stock_movements")
        .select(`*, products${search ? "!inner" : ""}(name), product_variants(variant_name), stock_locations(name)`)
        .order("created_at", { ascending: false }).order("id").range(pageParam, pageParam + PAGE - 1);
      if (kind !== "all") query = query.eq("movement_type", kind);
      if (branch !== "all") query = query.eq("location_id", branch);
      if (search) query = query.ilike("products.name", `%${search.replace(/[%_\\]/g, "\\$&")}%`);
      const { data, error } = await query;
      if (error) throw error;
      return data as unknown as Row[];
    },
    getNextPageParam: (last, pages) => (last.length === PAGE ? pages.length * PAGE : undefined),
  });
  // A line written between two pages can come twice.
  const rows = [...new Map((data?.pages.flat() ?? []).map((r) => [r.id, r])).values()];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-56">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Product" placeholder="Search a product" value={typed} onChange={(e) => setTyped(e.target.value)} className="pl-10" />
        </div>
        <BranchFilter value={branch} onChange={setBranch} />
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
        {KINDS.map(([key, label]) => <ChipButton key={key} on={kind === key} onClick={() => setKind(key)}>{label}</ChipButton>)}
      </div>
      {isLoading ? <p className="py-12 text-center text-muted-foreground">Loading history...</p>
        : error ? <p className="py-12 text-center text-muted-foreground">The history could not be loaded.</p>
        : !rows.length ? <p className="rounded-lg border bg-card py-12 text-center text-muted-foreground">No stock changes here.</p>
        : (
          <ul className="divide-y rounded-lg border bg-card px-3 sm:px-4">
            {rows.map((m) => (
              <MoveRow key={m.id} move={m} where={m.stock_locations?.name} person={m.performed_by ? names[m.performed_by] ?? "Staff" : null}
                item={[m.products?.name ?? "Deleted product", m.product_variants?.variant_name].filter(Boolean).join(", ")} />
            ))}
          </ul>
        )}
      {hasNextPage && <Button variant="outline" className="w-full" disabled={isFetchingNextPage} onClick={() => fetchNextPage()}>{isFetchingNextPage ? "Loading..." : "Show older changes"}</Button>}
    </div>
  );
}
