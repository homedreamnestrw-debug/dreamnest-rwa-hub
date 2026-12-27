import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { DiscountRequestStatus } from "@/lib/discountLimit";

interface Props {
  percent: number;
  limit: number;
  status: DiscountRequestStatus | null; // of the request for exactly this sale
  answeredBy: string | null;
  busy: boolean;
  onAsk: (reason: string) => void;
  onCancel: () => void;
}

/** Shown above the payment buttons when a sale goes below what this seller may give. */
export function DiscountApproval({ percent, limit, status, answeredBy, busy, onAsk, onCancel }: Props) {
  const [reason, setReason] = useState("");
  if (status === "approved") {
    return <p role="status" className="rounded-md bg-green-100 px-3 py-2 text-sm text-green-900">{answeredBy ?? "An admin"} approved this discount. You can complete the sale.</p>;
  }
  if (status === "pending") {
    return (
      <div role="status" className="flex items-center gap-2 rounded-md bg-amber-100 px-3 py-2 text-sm text-amber-950">
        <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
        <span className="flex-1">Waiting for an admin to approve this discount.</span>
        <Button type="button" variant="ghost" size="sm" className="h-8 px-2 hover:bg-amber-200 hover:text-amber-950" disabled={busy} onClick={onCancel}>Cancel</Button>
      </div>
    );
  }
  return (
    <form className="space-y-2 rounded-md bg-amber-100 p-3 text-sm text-amber-950" onSubmit={(e) => { e.preventDefault(); onAsk(reason.trim()); }}>
      <p>
        {status === "refused" && <strong className="font-semibold">{answeredBy ?? "An admin"} said no to this discount. </strong>}
        This sale is {percent}% below the normal price. {limit > 0 ? `You can give up to ${limit}%.` : "You cannot give discounts."}
      </p>
      <div className="flex gap-2">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Reason (optional)" aria-label="Reason for the discount" className="h-9 min-w-0 flex-1 bg-card text-sm text-foreground" />
        <Button type="submit" size="sm" className="h-9" disabled={busy}>{status === "refused" ? "Ask again" : "Ask an admin"}</Button>
      </div>
    </form>
  );
}
