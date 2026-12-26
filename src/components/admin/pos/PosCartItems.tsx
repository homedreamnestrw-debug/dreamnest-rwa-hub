import { useState } from "react";
import { Edit2, Minus, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { cartKey, formatRF, type CartItem } from "@/lib/pos";

export type CartView = "list" | "columns";

interface Props {
  cart: CartItem[];
  view: CartView;
  onQuantity: (key: string, delta: number) => void;
  onPrice: (key: string, price: number) => void;
  onRemove: (key: string) => void;
}

export function PosCartItems({ cart, view, onQuantity, onPrice, onRemove }: Props) {
  const [editing, setEditing] = useState<{ key: string; value: string } | null>(null);
  const columns = view === "columns";

  const commit = () => {
    if (editing && editing.value !== "") onPrice(editing.key, Number(editing.value));
    setEditing(null);
  };

  return (
    <div className={columns ? "grid grid-cols-2 gap-1.5" : "divide-y"} data-testid={`cart-${view}`}>
      {cart.map((item) => {
        const key = cartKey(item.product_id, item.variant_id);
        const short = item.variant_label && item.name.endsWith(` — ${item.variant_label}`)
          ? item.name.slice(0, -(item.variant_label.length + 3)) : item.name;
        const unavailable = item.quantity > item.stock;

        const price = editing?.key === key ? (
          <Input
            type="number"
            inputMode="numeric"
            aria-label={`Unit price of ${item.name}`}
            value={editing.value}
            onChange={(e) => setEditing({ key, value: e.target.value })}
            className="h-7 w-24 px-2 text-xs"
            min={0}
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
            onKeyDown={(e) => { if (e.key === "Enter") commit(); if (e.key === "Escape") setEditing(null); }}
            onBlur={commit}
          />
        ) : (
          <button
            type="button"
            className="flex max-w-full flex-wrap items-center gap-x-1 text-xs tabular-nums text-muted-foreground hover:text-foreground"
            onClick={() => setEditing({ key, value: String(item.selling_price) })}
          >
            <Edit2 className="h-3 w-3 shrink-0" />
            <span>{item.selling_price.toLocaleString("en-US")} each</span>
            {item.selling_price < item.price && <span className="text-[10px] line-through">{item.price.toLocaleString("en-US")}</span>}
            {item.selling_price > item.price && <span className="text-[10px]">+{(item.selling_price - item.price).toLocaleString("en-US")}</span>}
          </button>
        );

        const stepper = (
          <div className="flex shrink-0 items-center rounded-md border bg-card">
            <Button type="button" variant="ghost" size="icon" className="h-8 w-7" aria-label={`One less ${item.name}`} onClick={() => onQuantity(key, -1)}><Minus className="h-3 w-3" /></Button>
            <span className="min-w-5 text-center text-sm font-semibold tabular-nums">{item.quantity}</span>
            <Button type="button" variant="ghost" size="icon" className="h-8 w-7" aria-label={`One more ${item.name}`} onClick={() => onQuantity(key, 1)}><Plus className="h-3 w-3" /></Button>
          </div>
        );
        const remove = (
          <Button type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive" aria-label={`Remove ${item.name}`} onClick={() => onRemove(key)}><X className="h-3.5 w-3.5" /></Button>
        );
        const amount = <span className="text-right text-sm font-semibold tabular-nums">{(item.selling_price * item.quantity).toLocaleString("en-US")}</span>;
        const warning = unavailable && <p className="text-[11px] text-destructive">Only {item.stock} at this branch</p>;

        return columns ? (
          <div key={key} className={cn("flex min-w-0 flex-col rounded-md border bg-muted/30 p-2", unavailable && "border-destructive")}>
            <div className="flex items-start gap-1">
              <div className="min-w-0 flex-1" title={item.name}>
                <p className="truncate text-xs font-medium">{short}</p>
                {item.variant_label && <p className="truncate text-[11px] text-muted-foreground">{item.variant_label}</p>}
              </div>
              <div className="-mr-1 -mt-1">{remove}</div>
            </div>
            {price}
            {warning}
            <div className="mt-auto flex items-center justify-between pt-1.5 gap-1">{stepper}{amount}</div>
          </div>
        ) : (
          <div key={key} className="flex items-center gap-2 py-2">
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 text-sm font-medium leading-snug">{short}</p>
              {item.variant_label && <p className="truncate text-xs text-muted-foreground">{item.variant_label}</p>}
              {price}
              {warning}
            </div>
            {stepper}
            <div className="w-16 shrink-0 text-right" title={formatRF(item.selling_price * item.quantity)}>{amount}</div>
            {remove}
          </div>
        );
      })}
    </div>
  );
}
