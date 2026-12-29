import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Package } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { loadPickProducts, type DocItem } from "@/lib/documents";
import { formatInt } from "@/lib/reportAggregations";

/** Adds a product of the catalogue, each size or colour with its own price. */
export function ProductPicker({ onPick, label = "Add from catalogue" }: { label?: string; onPick: (item: Omit<DocItem, "total">) => void }) {
  const [open, setOpen] = useState(false);
  const products = useQuery({ queryKey: ["document-products"], queryFn: loadPickProducts, staleTime: 60_000 });
  const options = (products.data ?? []).flatMap((p) => {
    const kinds = p.product_variants.filter((v) => v.is_active);
    return kinds.length
      ? kinds.map((v) => ({ key: v.id, name: `${p.name}, ${v.variant_name}`, price: Number(v.price_override ?? p.price), product_id: p.id, variant_id: v.id as string | null, sku: p.sku }))
      : [{ key: p.id, name: p.name, price: Number(p.price), product_id: p.id, variant_id: null, sku: p.sku }];
  });
  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild><Button type="button" variant="outline" size="sm"><Package className="mr-1.5 h-4 w-4" /> {label}</Button></PopoverTrigger>
      <PopoverContent align="start" className="w-[min(22rem,calc(100vw-3rem))] p-0">
        <Command>
          <CommandInput placeholder="Search products" />
          <CommandList>
            <CommandEmpty>{products.isError ? "The products could not be loaded." : products.data ? "No product fits. You can type it as a new product." : "Loading…"}</CommandEmpty>
            <CommandGroup>
              {options.map((o) => (
                <CommandItem key={o.key} value={`${o.name} ${o.sku ?? ""} ${o.key}`}
                  onSelect={() => { onPick({ description: o.name, quantity: 1, unit_price: o.price, product_id: o.product_id, variant_id: o.variant_id }); setOpen(false); }}>
                  <span className="min-w-0 flex-1">{o.name}</span><span className="ml-3 tabular-nums text-muted-foreground">{formatInt(o.price)}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
