import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Printer } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { OrderDetailDialog } from "@/components/admin/OrderDetailDialog";
import { supabase } from "@/integrations/supabase/client";
import { formatRF, kigaliDayStart, methodLabel, paymentsLabel, type SalePayment } from "@/lib/pos";

interface TodaySale {
  id: string;
  order_number: number;
  total: number;
  status: string;
  payment_status: string;
  payment_method: string | null;
  created_at: string;
  guest_name: string | null;
  payments: SalePayment[];
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locationId: string;
  locationName: string;
  onReceipt: (orderId: string) => void;
}

const kigaliTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Kigali" });

export function TodaySalesDialog({ open, onOpenChange, locationId, locationName, onReceipt }: Props) {
  const queryClient = useQueryClient();
  const [detailId, setDetailId] = useState<string | null>(null);
  const { data: sales = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["pos-today-sales", locationId],
    enabled: open && !!locationId,
    queryFn: async (): Promise<TodaySale[]> => {
      const { data, error } = await (supabase.from as any)("orders")
        .select("id, order_number, total, status, payment_status, payment_method, created_at, guest_name, pos_sale_payments(payment_method, amount, reference), credit_payments(payment_method, amount)")
        .eq("location_id", locationId)
        .eq("channel", "in_store")
        .gte("created_at", kigaliDayStart().toISOString())
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []).map((o: any) => ({
        ...o,
        payments: [...(o.pos_sale_payments ?? []), ...(o.credit_payments ?? [])]
          .map((p: any) => ({ method: p.payment_method, amount: Number(p.amount), reference: p.reference })),
      }));
    },
  });

  const valid = sales.filter((s) => s.status !== "cancelled");
  const byMethod = new Map<string, number>();
  valid.forEach((s) => s.payments.forEach((p) => byMethod.set(p.method, (byMethod.get(p.method) ?? 0) + p.amount)));

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90dvh] w-[calc(100vw-1rem)] max-w-xl overflow-y-auto p-4 [&>*]:min-w-0 sm:p-6">
          <DialogHeader>
            <DialogTitle className="text-left">Today's sales</DialogTitle>
            <DialogDescription className="text-left">{locationName}. Tap a sale to see its details or cancel it.</DialogDescription>
          </DialogHeader>
          {isLoading ? <Loader2 className="mx-auto my-8 h-5 w-5 animate-spin" /> : isError ? (
            <div className="py-6 text-center text-sm"><p>Could not load today's sales.</p><Button variant="outline" size="sm" className="mt-2" onClick={() => refetch()}>Try again</Button></div>
          ) : (
            <>
              <div className="rounded-md bg-muted/50 p-3">
                <p className="text-xs text-muted-foreground">{valid.length} sale{valid.length === 1 ? "" : "s"}</p>
                <p className="text-xl font-semibold tabular-nums">{formatRF(valid.reduce((sum, s) => sum + Number(s.total), 0))}</p>
                <p className="mt-1 flex flex-wrap gap-x-4 text-xs text-muted-foreground">
                  {[...byMethod].map(([m, amount]) => <span key={m}>{methodLabel(m)} <span className="tabular-nums text-foreground">{formatRF(amount)}</span></span>)}
                </p>
              </div>
              {sales.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No sales yet today</p>}
              <div className="divide-y">
                {sales.map((s) => (
                  <div key={s.id} className="flex items-center gap-2 py-2">
                    <button type="button" className="min-w-0 flex-1 rounded text-left hover:bg-muted/50" onClick={() => setDetailId(s.id)}>
                      <span className="flex flex-wrap items-center gap-x-2 text-sm font-medium">
                        #{s.order_number}<span className="font-normal text-muted-foreground">{kigaliTime(s.created_at)}</span>
                        {s.status === "cancelled" && <Badge variant="destructive" className="px-1 py-0 text-[10px]">Cancelled</Badge>}
                        {s.status !== "cancelled" && s.payment_status !== "paid" && <Badge variant="secondary" className="px-1 py-0 text-[10px]">Credit</Badge>}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {[s.guest_name, s.payments.length ? paymentsLabel(s.payments) : methodLabel(s.payment_method)].filter(Boolean).join(" · ")}
                      </span>
                    </button>
                    <span className={`text-sm font-medium tabular-nums ${s.status === "cancelled" ? "text-muted-foreground line-through" : ""}`}>{formatRF(Number(s.total))}</span>
                    <Button size="icon" variant="ghost" aria-label={`Receipt for sale ${s.order_number}`} onClick={() => onReceipt(s.id)}><Printer className="h-4 w-4" /></Button>
                  </div>
                ))}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
      <OrderDetailDialog orderId={detailId} open={!!detailId} onOpenChange={(o) => { if (!o) setDetailId(null); }} onOrderChanged={() => void queryClient.invalidateQueries()} />
    </>
  );
}
