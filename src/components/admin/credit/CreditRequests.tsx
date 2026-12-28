import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, formatDistanceToNow, parseISO } from "date-fns";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useLocations } from "@/hooks/useLocations";
import { decideCredit, loadWaitingCredit, whyAsk } from "@/lib/creditLimit";
import { formatRF } from "@/lib/pos";

/** Sales on credit to customers who are late or over their limit, waiting for an admin. Shows nothing when there are none. */
export function CreditRequests() {
  const queryClient = useQueryClient();
  const { data: locations = [] } = useLocations();
  // The seller and the customer are waiting at the counter.
  const { data: waiting = [] } = useQuery({ queryKey: ["credit-requests"], queryFn: loadWaitingCredit, retry: false, refetchInterval: 10_000 });
  const decide = useMutation({
    mutationFn: ({ id, approve }: { id: string; approve: boolean }) => decideCredit(id, approve),
    onSuccess: (_d, { approve }) => toast.success(approve ? "Credit approved. The seller can finish the sale." : "Credit refused"),
    onError: (e: Error) => toast.error(e.message),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["credit-requests"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-menu-counts"] });
    },
  });
  if (waiting.length === 0) return null;

  return (
    <section aria-labelledby="credit-requests" className="space-y-3">
      <h2 id="credit-requests" className="text-lg font-semibold">Credit sales waiting for you</h2>
      <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-2">
        {waiting.map((r) => (
          <li key={r.id} className="flex flex-col gap-3 rounded-xl border bg-card p-4">
            <div>
              <p className="break-words font-semibold">{r.customer_name}</p>
              <p className="text-xs text-muted-foreground">
                {r.requested_name} asks · {locations.find((l) => l.id === r.location_id)?.name} · {formatDistanceToNow(new Date(r.created_at), { addSuffix: true })}
              </p>
            </div>
            <div className="text-sm">
              <p className="flex justify-between"><span className="text-muted-foreground">Owes now</span><span className="tabular-nums">{formatRF(r.owed_before)}</span></p>
              <p className="flex justify-between"><span className="text-muted-foreground">This sale, to pay later</span><span className="tabular-nums">{formatRF(r.amount)}</span></p>
              <p className="flex justify-between font-semibold"><span>Would owe</span><span className="tabular-nums">{formatRF(r.owed_before + r.amount)}</span></p>
              <p className="flex justify-between"><span className="text-muted-foreground">Limit</span><span className="tabular-nums">{r.max_owed === null ? "None" : formatRF(r.max_owed)}</span></p>
              <p className="flex justify-between"><span className="text-muted-foreground">Pays by</span><span>{format(parseISO(r.due), "d MMM yyyy")}</span></p>
              <p className="mt-2 text-destructive">{whyAsk({ owed: r.owed_before, days_late: r.days_late, max_owed: r.max_owed }, r.amount)}</p>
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
