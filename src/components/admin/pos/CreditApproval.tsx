import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { whyAsk, type CreditStanding } from "@/lib/creditLimit";
import type { DiscountRequestStatus } from "@/lib/discountLimit";
import { formatRF } from "@/lib/pos";
import { cn } from "@/lib/utils";

/** What the customer owes already, and with this sale. */
export function CreditSummary({ standing, amount }: { standing: CreditStanding; amount: number }) {
  const over = standing.max_owed !== null && standing.owed + amount > standing.max_owed;
  const row = (label: string, value: number, className?: string) => (
    <div className={cn("flex justify-between gap-3", className)}><dt>{label}</dt><dd className="tabular-nums">{formatRF(value)}</dd></div>
  );
  return (
    <dl className="space-y-1 rounded-md border bg-card px-3 py-2">
      {row("Owes now", standing.owed)}
      {row("This sale", amount)}
      {row("Would owe", standing.owed + amount, cn("font-semibold", over && "text-destructive"))}
      {standing.max_owed !== null && row("Limit", standing.max_owed, "text-xs text-muted-foreground")}
      {standing.days_late > 0 && <div className="text-xs text-destructive">{standing.days_late} {standing.days_late === 1 ? "day" : "days"} late with an earlier sale</div>}
    </dl>
  );
}

interface Props {
  standing: CreditStanding;
  amount: number;
  status: DiscountRequestStatus | null; // of the request for exactly this sale
  answeredBy: string | null;
  busy: boolean;
  onAsk: (reason: string) => void;
  onCancel: () => void;
  onRepay: () => void;
}

/** Shown above the payment buttons when the customer is late or would owe more than allowed. */
export function CreditApproval({ standing, amount, status, answeredBy, busy, onAsk, onCancel, onRepay }: Props) {
  const [reason, setReason] = useState("");
  if (status === "approved") {
    return <p role="status" className="rounded-md bg-green-100 px-3 py-2 text-sm text-green-900">{answeredBy ?? "An admin"} approved this credit. You can complete the sale.</p>;
  }
  if (status === "pending") {
    return (
      <div role="status" className="flex items-center gap-2 rounded-md bg-amber-100 px-3 py-2 text-sm text-amber-950">
        <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
        <span className="flex-1">Waiting for an admin to approve this credit.</span>
        <Button type="button" variant="ghost" size="sm" className="h-8 px-2 hover:bg-amber-200 hover:text-amber-950" disabled={busy} onClick={onCancel}>Cancel</Button>
      </div>
    );
  }
  return (
    <form className="space-y-2 rounded-md bg-amber-100 p-3 text-sm text-amber-950" onSubmit={(e) => { e.preventDefault(); onAsk(reason.trim()); }}>
      <p>
        {status === "refused" && <strong className="font-semibold">{answeredBy ?? "An admin"} said no to this credit. </strong>}
        <strong className="font-semibold">{whyAsk(standing, amount)}.</strong> {standing.owed > 0 ? "Take a payment first, or ask an admin." : "Ask an admin, or let the customer pay more now."}
      </p>
      <div className="flex gap-2">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Reason (optional)" aria-label="Reason for the credit" className="h-9 min-w-0 flex-1 bg-card text-sm text-foreground" />
        <Button type="submit" size="sm" className="h-9" disabled={busy}>{status === "refused" ? "Ask again" : "Ask an admin"}</Button>
      </div>
      {standing.owed_here > 0 && <Button type="button" variant="outline" size="sm" className="h-9 w-full bg-card text-foreground" onClick={onRepay}>Take a payment for the old debt</Button>}
      {standing.owed > standing.owed_here && <p className="text-xs">{formatRF(standing.owed - standing.owed_here)} of it is open at another branch.</p>}
    </form>
  );
}
