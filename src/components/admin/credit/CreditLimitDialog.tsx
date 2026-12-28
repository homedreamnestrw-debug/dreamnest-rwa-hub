import { useState } from "react";
import { ChipButton } from "@/components/admin/stock/ChipButton";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EVERYONE, saveLimit, type Limits } from "@/lib/creditLimit";
import { toAmount } from "@/lib/pos";
import { formatInt } from "@/lib/reportAggregations";

/** Sets how much one customer, or every customer without an own limit, may owe. */
export function CreditLimitDialog({ customer, limits, onClose, onSaved }: {
  customer: { key: string; name: string | null }; limits: Limits; onClose: () => void; onSaved: () => void;
}) {
  const usual = customer.key === EVERYONE;
  const own = limits.get(customer.key);
  const [none, setNone] = useState(own === undefined);
  const [amount, setAmount] = useState(own === undefined ? "" : String(own));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const everyone = limits.get(EVERYONE);

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      await saveLimit(customer.key, customer.name, none ? null : toAmount(amount));
      onSaved();
    } catch (e) {
      setError((e as { message?: string }).message || "Please check the connection and try again.");
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <DialogContent className="max-w-md">
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <DialogHeader>
            <DialogTitle>{usual ? "Usual credit limit" : `Credit limit for ${customer.name}`}</DialogTitle>
            <DialogDescription>
              {usual ? "The most a customer may owe, unless you gave them their own limit." : "The most this customer may owe, at all branches together."} Above it, or when the customer is late, staff have to ask an admin.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-2">
            <ChipButton on={none} onClick={() => setNone(true)}>
              {usual ? "No limit" : `The usual limit (${everyone === undefined ? "none" : formatInt(everyone)})`}
            </ChipButton>
            <ChipButton on={!none} onClick={() => setNone(false)}>{usual ? "Set a limit" : "An own limit"}</ChipButton>
          </div>
          {!none && (
            <div className="space-y-2">
              <Label htmlFor="credit-limit">Limit (RWF)</Label>
              <Input id="credit-limit" inputMode="numeric" autoFocus value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} className="text-lg font-semibold tabular-nums" />
              <p className="text-xs text-muted-foreground">With 0, staff ask an admin for every sale on credit.</p>
            </div>
          )}
          {error && <p role="alert" className="rounded-md border border-destructive/50 bg-destructive/5 p-3 text-sm">Not saved. {error}</p>}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Close</Button>
            <Button type="submit" disabled={saving || (!none && amount === "")}>{saving ? "Saving…" : "Save"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
