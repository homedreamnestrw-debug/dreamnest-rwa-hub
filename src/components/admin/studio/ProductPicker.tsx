import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { Search, Package } from "lucide-react";
import { useStudioProducts, type StudioProduct } from "@/hooks/useStudioProducts";
import { posterPricing } from "./templates/posterPrice";

interface ProductPickerProps {
  selectedId?: string | null;
  onSelect: (p: StudioProduct) => void;
}

export function ProductPicker({ selectedId, onSelect }: ProductPickerProps) {
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState<string>("all");

  const { data: categories = [] } = useQuery({
    queryKey: ["studio-cats"],
    queryFn: async () => {
      const { data } = await supabase
        .from("categories")
        .select("id, name")
        .order("name");
      return data ?? [];
    },
  });

  const { data: products = [], isLoading, isError } = useStudioProducts();

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryId !== "all" && p.categoryId !== categoryId) return false;
      if (!q) return true;
      return (
        p.name?.toLowerCase().includes(q) ||
        p.sku?.toLowerCase().includes(q)
      );
    });
  }, [products, search, categoryId]);

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search products…"
          className="pl-8"
        />
      </div>
      <Select value={categoryId} onValueChange={setCategoryId}>
        <SelectTrigger>
          <SelectValue placeholder="All categories" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All categories</SelectItem>
          {categories.map((c: any) => (
            <SelectItem key={c.id} value={c.id}>
              {c.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <div className="max-h-[min(560px,60dvh)] overflow-y-auto overscroll-contain rounded-md border">
        <div className="grid grid-cols-2 gap-2 p-2 sm:grid-cols-3">
          {isLoading && (
            <div className="col-span-full py-8 text-center text-sm text-muted-foreground">
              Loading…
            </div>
          )}
          {isError && (
            <div className="col-span-full py-8 text-center text-sm text-destructive">
              Products could not be loaded. Check the connection and refresh the page.
            </div>
          )}
          {!isLoading && !isError && filtered.length === 0 && (
            <div className="col-span-full py-8 text-center text-sm text-muted-foreground">
              No products
            </div>
          )}
          {filtered.map((p) => {
            const img = p.imageUrl;
            const isSel = selectedId === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelect(p)}
                className={cn(
                  "block self-start overflow-hidden rounded-md border text-left transition-colors hover:border-primary",
                  isSel && "border-primary ring-2 ring-primary/40",
                )}
              >
                {/* The photo is taken out of the layout: Safari would stretch the card to its full height. */}
                <div className="relative aspect-square w-full bg-muted">
                  {img ? (
                    <img
                      loading="lazy"
                      src={img}
                      alt={p.name}
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                  ) : (
                    <div className="absolute inset-0 flex items-center justify-center text-muted-foreground">
                      <Package className="h-6 w-6" />
                    </div>
                  )}
                </div>
                <div className="p-2">
                  <div className="line-clamp-1 text-xs font-medium">
                    {p.name}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {posterPricing(p.prices ?? []).caption || "No price yet"}
                  </div>
                  <div className={cn("text-xs", p.stock ? "text-muted-foreground" : "font-medium text-destructive")}>
                    {p.stock ? `${p.stock} in stock` : "Out of stock"}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
