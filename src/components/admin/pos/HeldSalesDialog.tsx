import { useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatRF, type PosDraft } from "@/lib/pos";

export interface HeldSale {
  id: string;
  label: string;
  item_count: number;
  total: number;
  draft: PosDraft;
  created_at: string;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sales: HeldSale[];
  busy: boolean;
  onResume: (sale: HeldSale) => void;
  onDelete: (sale: HeldSale) => void;
}

export function HeldSalesDialog({ open, onOpenChange, sales, busy, onResume, onDelete }: Props) {
  const [confirming, setConfirming] = useState<string | null>(null);
  return (
    <Dialog open={open} onOpenChange={(o) => { setConfirming(null); onOpenChange(o); }}>
      <DialogContent className="max-h-[90dvh] w-[calc(100vw-1rem)] max-w-md overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="text-left">Sales on hold</DialogTitle>
          <DialogDescription className="text-left">Everyone at this branch sees them. The products stay available for other sales.</DialogDescription>
        </DialogHeader>
        {sales.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No sales on hold</p>}
        <div className="space-y-2">
          {sales.map((sale) => (
            <div key={sale.id} className="flex items-center gap-2 rounded-md border p-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{sale.label}</p>
                <p className="text-xs text-muted-foreground">
                  {sale.item_count} item{sale.item_count === 1 ? "" : "s"} · {formatRF(Number(sale.total))} · {formatDistanceToNow(new Date(sale.created_at), { addSuffix: true })}
                </p>
              </div>
              {confirming === sale.id ? (
                <Button size="sm" variant="destructive" disabled={busy} onClick={() => { setConfirming(null); onDelete(sale); }}>Delete?</Button>
              ) : (
                <Button size="icon" variant="ghost" aria-label={`Delete ${sale.label}`} disabled={busy} onClick={() => setConfirming(sale.id)}><Trash2 className="h-4 w-4" /></Button>
              )}
              <Button size="sm" disabled={busy} onClick={() => onResume(sale)}>Continue</Button>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
