import { useState } from "react";
import { Ask } from "@/components/admin/orders/Ask";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "@/hooks/use-toast";
import { handOver, type GoodsLeft } from "@/lib/documentSale";

/** Sold goods that the customer gets now. Only now they leave the stock. */
export function HandOverDialog({ order, goods, onClose, onSaved }: { order: { id: string; order_number: number }; goods: GoodsLeft[]; onClose: () => void; onSaved: () => void }) {
  const { isAdmin, isStockManager } = useAuth();
  const [typed, setTyped] = useState<Record<string, string>>(Object.fromEntries(goods.map((g) => [g.id, String(g.to_give)])));
  const [arrived, setArrived] = useState(false);
  const now = Object.fromEntries(goods.map((g) => [g.id, Number(typed[g.id] || 0)]));
  const tooMany = goods.some((g) => now[g.id] > g.to_give);
  return (
    <Ask title={`Hand over, sale #${order.order_number}`} detail="Write how many the customer gets now. They leave the stock when you save." button="Hand over" onClose={onClose}
      disabled={tooMany || !goods.some((g) => now[g.id])}
      onSave={async () => {
        const left = await handOver(order.id, goods, now, arrived);
        toast({ title: "Handed over", description: left ? `${left} ${left === 1 ? "piece is" : "pieces are"} still to hand over on sale #${order.order_number}.` : `Sale #${order.order_number} is complete.` });
        onSaved();
      }}>
      <ul className="grid gap-2">
        {goods.map((g) => (
          <li key={g.id} className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
            <div className="min-w-0"><p className="break-words font-medium">{g.name}</p><p className="text-xs text-muted-foreground">{g.to_give} still to hand over</p></div>
            <Input aria-label={`Now, ${g.name}`} inputMode="numeric" value={typed[g.id]} aria-invalid={now[g.id] > g.to_give} onChange={(e) => setTyped({ ...typed, [g.id]: e.target.value.replace(/\D/g, "") })} className="w-20 shrink-0 text-center tabular-nums" />
          </li>
        ))}
      </ul>
      {(isAdmin || isStockManager) && (
        <label className="flex items-start gap-2 text-sm"><Checkbox className="mt-0.5" checked={arrived} onCheckedChange={(on) => setArrived(on === true)} /> Some of these just came in and are not in the stock yet. Add them first.</label>
      )}
    </Ask>
  );
}
