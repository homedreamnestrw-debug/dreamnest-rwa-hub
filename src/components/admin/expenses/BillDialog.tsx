import { useState, type FormEvent, type ReactNode } from "react";
import { kigaliToday, plusDays } from "@/components/admin/calendar/agenda";
import { ChipButton } from "@/components/admin/stock/ChipButton";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/hooks/use-toast";
import type { BranchOption } from "@/hooks/useLocations";
import { deleteBill, firstDue, REPEATS, saveBill, skipBill, type Bill, type Repeats } from "@/lib/expenseBills";
import { EXPENSE_CATEGORIES, EXPENSE_METHODS } from "@/lib/expenses";
import { methodLabel } from "@/lib/pos";
import { formatInt } from "@/lib/reportAggregations";

const REMINDERS: [number, string][] = [[0, "Same day"], [1, "1 day before"], [3, "3 days before"], [7, "1 week before"]];

/** Adds or changes a bill that comes back. */
export function BillDialog({ bill, branches, payees, onClose, onSaved }: {
  bill: Bill | null; branches: BranchOption[]; payees: string[]; onClose: () => void; onSaved: () => void;
}) {
  const today = kigaliToday();
  const [name, setName] = useState(bill?.name ?? "");
  const [category, setCategory] = useState(bill?.category ?? "");
  const [amount, setAmount] = useState(bill?.amount ? formatInt(bill.amount) : "");
  const [repeats, setRepeats] = useState<Repeats>(bill?.repeats ?? "monthly");
  const [due, setDue] = useState(bill?.next_due ?? "");
  const [remind, setRemind] = useState(bill?.remind_days ?? 3);
  const [method, setMethod] = useState(bill?.payment_method ?? "");
  const [paidTo, setPaidTo] = useState(bill?.paid_to ?? "");
  const [branch, setBranch] = useState(bill?.location_id ?? "");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const categories = category && !EXPENSE_CATEGORIES.includes(category) ? [...EXPENSE_CATEGORIES, category] : EXPENSE_CATEGORIES;

  const problem =
    !name.trim() ? "Write the name"
    : !category ? "Choose the category"
    : !due ? "Choose the due day"
    // An old bill that is still open may keep its day.
    : due < plusDays(today, -60) && due !== bill?.next_due ? "The due day is too long ago"
    : null;

  const run = async (work: () => Promise<void>, done: string) => {
    setBusy(true);
    try {
      await work();
      toast({ title: done });
      onSaved();
    } catch (e) {
      toast({ title: "Not saved", description: (e as { message?: string }).message, variant: "destructive" });
      setBusy(false);
    }
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (problem || busy) return;
    void run(() => saveBill({
      name: name.trim(), category, amount: Number(amount.replace(/\D/g, "")) || null, paid_to: paidTo.trim() || null,
      payment_method: method || null, location_id: branch || null, repeats, first_due: firstDue(bill, due, repeats), next_due: due, remind_days: remind,
    }, bill?.id ?? null), bill ? "Bill changed" : "Bill added, also to the Calendar");
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-h-[92dvh] w-[calc(100vw-1rem)] max-w-lg overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="text-left">{bill ? "Change regular bill" : "Add a regular bill"}</DialogTitle>
          <DialogDescription className="text-left">It becomes an expense when you press Paid. Only admins see it.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="bill-name">Name</Label>
            <Input id="bill-name" value={name} maxLength={80} autoFocus={!bill} placeholder="For example: Shop rent" onChange={(e) => setName(e.target.value)} />
          </div>
          <Choice label="Category">
            {categories.map((c) => <ChipButton key={c} on={category === c} onClick={() => setCategory(c)}>{c}</ChipButton>)}
          </Choice>
          <div className="space-y-1.5">
            <Label htmlFor="bill-amount">Amount (RWF)</Label>
            <Input id="bill-amount" inputMode="numeric" autoComplete="off" maxLength={14} value={amount} placeholder="Leave empty if it changes every time" className="tabular-nums"
              onChange={(e) => { const digits = e.target.value.replace(/\D/g, ""); setAmount(digits ? formatInt(Number(digits)) : ""); }} />
          </div>
          <Choice label="Comes back">
            {(Object.keys(REPEATS) as Repeats[]).map((r) => <ChipButton key={r} on={repeats === r} onClick={() => setRepeats(r)}>{REPEATS[r]}</ChipButton>)}
          </Choice>
          <div className="space-y-1.5">
            <Label htmlFor="bill-due">Next due day</Label>
            <Input id="bill-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} className="w-44" />
          </div>
          <Choice label="Remind me">
            {REMINDERS.map(([days, label]) => <ChipButton key={days} on={remind === days} onClick={() => setRemind(days)}>{label}</ChipButton>)}
          </Choice>
          <div className="space-y-1.5">
            <Label htmlFor="bill-payee">Paid to</Label>
            <Input id="bill-payee" list="bill-payees" value={paidTo} maxLength={120} placeholder="Shop, person or company" onChange={(e) => setPaidTo(e.target.value)} />
            <datalist id="bill-payees">{payees.map((p) => <option key={p} value={p} />)}</datalist>
          </div>
          <Choice label="Usually paid with">
            {EXPENSE_METHODS.map((m) => <ChipButton key={m} on={method === m} onClick={() => setMethod(method === m ? "" : m)}>{methodLabel(m)}</ChipButton>)}
          </Choice>
          {branches.length > 0 && (
            <Choice label="Branch">
              <ChipButton on={!branch} onClick={() => setBranch("")}>All branches</ChipButton>
              {branches.map((b) => <ChipButton key={b.id} on={branch === b.id} onClick={() => setBranch(b.id)}>{b.name}</ChipButton>)}
            </Choice>
          )}
          <Button type="submit" className="h-12 w-full" disabled={!!problem || busy}>{problem ?? "Save bill"}</Button>
          {bill && (asking ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
              Delete this bill? Expenses already paid stay.
              <span className="flex gap-2">
                <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(false)}>Keep</Button>
                <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={() => run(() => deleteBill(bill.id), "Bill deleted")}>Delete</Button>
              </span>
            </div>
          ) : (
            <div className="flex justify-between">
              <Button type="button" variant="link" className="h-auto p-0" disabled={busy} onClick={() => run(() => skipBill(bill), "Skipped until the next due day")}>Nothing to pay this time</Button>
              <Button type="button" variant="link" className="h-auto p-0 text-destructive" onClick={() => setAsking(true)}>Delete bill</Button>
            </div>
          ))}
        </form>
      </DialogContent>
    </Dialog>
  );
}

const Choice = ({ label, children }: { label: string; children: ReactNode }) => (
  <div role="group" aria-label={label} className="space-y-1.5">
    <p className="text-sm font-medium">{label}</p>
    <div className="flex flex-wrap gap-2">{children}</div>
  </div>
);
