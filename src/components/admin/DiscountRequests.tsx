import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useLocations } from "@/hooks/useLocations";
import { decideDiscount, loadWaitingRequests, percentBelow } from "@/lib/discountLimit";
import { formatRF } from "@/lib/pos";

/** Discounts above a seller's limit, waiting for an admin. Shows nothing when there are none. */
export function DiscountRequests() {
  const queryClient = useQueryClient();
  const { data: locations = [] } = useLocations();
  // The seller and the customer are waiting at the counter.
  const { data: waiting = [] } = useQuery({ queryKey: ["discount-requests"], queryFn: loadWaitingRequests, retry: false, refetchInterval: 10_000 });
  const decide = useMutation({
    mutationFn: ({ id, approve }: { id: string; approve: boolean }) => decideDiscount(id, approve),
    onSuccess: (_d, { approve }) => toast.success(approve ? "Discount approved. The seller can finish the sale." : "Discount refused"),
    onError: (e: Error) => toast.error(e.message),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["discount-requests"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-menu-counts"] });
    },
  });
  if (waiting.length === 0) return null;

  return (
    <section aria-labelledby="discount-requests" className="space-y-3">
      <h2 id="discount-requests" className="text-lg font-semibold">Discounts waiting for you</h2>
      <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-2">
        {waiting.map((r) => (
          <li key={r.id} className="flex flex-col gap-3 rounded-xl border bg-card p-4">
            <div>
              <p className="font-semibold">{r.requested_name}</p>
              <p className="text-xs text-muted-foreground">
                {locations.find((l) => l.id === r.location_id)?.name} · {formatDistanceToNow(new Date(r.created_at), { addSuffix: true })}
              </p>
            </div>
            <ul className="text-sm">
              {r.items.map((i) => (
                <li key={`${i.product_id}:${i.variant_id ?? ""}`} className="flex justify-between gap-3">
                  <span className="min-w-0">{i.quantity} × {i.name}</span>
                  <span className="shrink-0 tabular-nums">{formatRF(i.price * i.quantity)}</span>
                </li>
              ))}
            </ul>
            <div className="border-t pt-3 text-sm">
              <p className="flex justify-between"><span className="text-muted-foreground">Normal price</span><span className="tabular-nums">{formatRF(r.normal_total)}</span></p>
              <p className="flex justify-between font-semibold"><span>Asks to sell for</span><span className="tabular-nums">{formatRF(r.net_total)}</span></p>
              <p className="flex justify-between text-destructive"><span>Discount</span><span className="tabular-nums">{percentBelow(r.normal_total, r.net_total)}%, {formatRF(r.normal_total - r.net_total)}</span></p>
            </div>
            {r.reason && <p className="break-words rounded-md bg-muted px-3 py-2 text-sm">{r.reason}</p>}
            <div className="mt-auto flex gap-2">
              <Button className="flex-1" disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, approve: true })}>Approve</Button>
              <Button variant="outline" className="flex-1" disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, approve: false })}>Refuse</Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
