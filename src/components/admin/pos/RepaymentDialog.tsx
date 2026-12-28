import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { CreditPaymentDialog } from "@/components/admin/credit/CreditPaymentDialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { debtors, dueDay, listed, loadCredit, type Debtor } from "@/lib/credit";
import { formatInt } from "@/lib/reportAggregations";
import { cn } from "@/lib/utils";

const SHOWN = 30;

/** Takes money for earlier credit sales of this branch, so the cash belongs in this drawer. With `customer` it opens that customer at once. */
export function RepaymentDialog({ locationId, locationName, customer, onClose, onSaved }: {
  locationId: string; locationName: string; customer: string | null; onClose: () => void; onSaved: () => void;
}) {
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<Debtor | null>(null);
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: ["pos-repayments", locationId], staleTime: 0, gcTime: 0, retry: 1, refetchOnWindowFocus: false,
    queryFn: async () => {
      const { sales, accounts } = await loadCredit(locationId);
      return debtors(sales, accounts, new Date());
    },
  });
  const rows = useMemo(() => listed(data ?? [], "owing", search), [data, search]);
  const paying = picked ?? data?.find((d) => d.key === customer) ?? null;
  if (paying) return <CreditPaymentDialog debtor={paying} onClose={onClose} onSaved={onSaved} />;

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="flex max-h-[90dvh] w-[calc(100vw-1rem)] max-w-md flex-col p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle>Who is paying?</DialogTitle>
          <DialogDescription>Customers with an open credit sale at {locationName}</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search customers" placeholder="Name, phone or sale number" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10" />
        </div>
        {isError ? (
          <div role="alert" className="space-y-2 py-6 text-center text-sm">
            <p>The open sales could not be loaded.</p>
            <Button size="sm" variant="outline" disabled={isFetching} onClick={() => void refetch()}>Try again</Button>
          </div>
        ) : !data ? <p className="py-8 text-center text-sm text-muted-foreground">Loading…</p>
          : rows.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">{search ? "No customer fits this search." : "Nobody owes money at this branch."}</p> : (
            <ul className="min-h-0 overflow-y-auto rounded-lg border">
              {rows.slice(0, SHOWN).map((d) => (
                <li key={d.key} className="border-b last:border-0">
                  <button type="button" className="flex w-full items-center justify-between gap-3 px-3 py-3 text-left text-sm hover:bg-muted" onClick={() => setPicked(d)}>
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{d.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">{d.phone ?? d.email ?? "No phone number"}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block font-semibold tabular-nums">{formatInt(d.owed)}</span>
                      <span className={cn("block text-xs", d.late > 0 ? "text-destructive" : "text-muted-foreground")}>
                        {d.late > 0 ? `${d.late} ${d.late === 1 ? "day" : "days"} late` : `Pay by ${dueDay(d.due!)}`}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        {rows.length > SHOWN && <p className="text-xs text-muted-foreground">{rows.length - SHOWN} more. Search to find them.</p>}
      </DialogContent>
    </Dialog>
  );
}
