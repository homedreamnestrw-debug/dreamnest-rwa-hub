import { useState, type FormEvent } from "react";
import { subDays } from "date-fns";
import { Loader2 } from "lucide-react";
import { kigaliToday } from "@/components/admin/calendar/agenda";
import { ChipButton } from "@/components/admin/stock/ChipButton";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/hooks/use-toast";
import type { BranchOption } from "@/hooks/useLocations";
import { EXPENSE_CATEGORIES, EXPENSE_METHODS, isStockPayment, saveExpense, STOCK_PAYMENT, type Expense, type ExpenseInput } from "@/lib/expenses";
import { paymentName, payBill, type Bill } from "@/lib/expenseBills";
import { uploadReceipt } from "@/lib/googleDrive";
import { methodLabel } from "@/lib/pos";
import { formatInt, formatRWF } from "@/lib/reportAggregations";
import { ReceiptField } from "./ReceiptField";

interface Props {
  /** The expense to change, or null for a new one. */
  expense: Expense | null;
  /** The regular bill a new expense pays. It then moves on to its next due day. */
  bill?: Bill | null;
  /** False until the database update has been run: "paid with" and "paid to" cannot be saved then. */
  full: boolean;
  branches: BranchOption[];
  payees: string[];
  addedBy: string | null;
  onClose: () => void;
  onSaved: (date: string) => void;
  onDelete: (e: Expense) => void;
}

export function ExpenseDialog({ expense, bill = null, full, branches, payees, addedBy, onClose, onSaved, onDelete }: Props) {
  const today = kigaliToday();
  const yesterday = kigaliToday(subDays(new Date(), 1));
  const start = expense ?? bill;
  const [amount, setAmount] = useState(start?.amount ? formatInt(start.amount) : "");
  const [category, setCategory] = useState(start?.category ?? "");
  const [description, setDescription] = useState(expense?.description ?? (bill ? paymentName(bill, bill.next_due) : ""));
  const [method, setMethod] = useState(start?.payment_method ?? "");
  const [paidTo, setPaidTo] = useState(start?.paid_to ?? "");
  const [date, setDate] = useState(expense?.expense_date ?? today);
  const [otherDay, setOtherDay] = useState(!!expense && ![today, yesterday].includes(expense.expense_date));
  const [branch, setBranch] = useState(start?.location_id ?? "");
  const [receipt, setReceipt] = useState({ url: expense?.receipt_url ?? "", fileId: expense?.receipt_drive_file_id ?? null });
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  const value = Number(amount.replace(/\D/g, "")) || 0;
  const categories = [...EXPENSE_CATEGORIES, STOCK_PAYMENT];
  if (category && !categories.includes(category)) categories.push(category);
  const link = receipt.url.trim();
  const problem =
    !value ? "Write the amount"
    : !category ? "Choose what it was for"
    : full && !expense && !method ? "Choose how it was paid"
    : !date ? "Choose the day"
    : date > today ? "The day is in the future"
    : link && !/^https?:\/\//i.test(link) ? "The receipt link must start with https://"
    : null;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (problem || saving) return;
    setSaving(true);
    try {
      let saved = { url: link, fileId: receipt.fileId };
      if (file) {
        try {
          const up = await uploadReceipt(file, { expense_date: date, category, amount: value, description });
          saved = { url: up.url, fileId: up.file_id };
        } catch (e) {
          toast({ title: "Receipt not saved to Google Drive", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
          return;
        }
        // Keep the uploaded file, so a second try after a failed save does not upload it again.
        setReceipt(saved);
        setFile(null);
      }
      const input: ExpenseInput = {
        category, amount: value, description: description.trim() || null, expense_date: date,
        receipt_url: saved.url || null, receipt_drive_file_id: saved.url ? saved.fileId : null,
        location_id: branch || null, payment_method: method || null, paid_to: paidTo.trim() || null,
      };
      await (bill ? payBill(bill, input) : saveExpense(input, expense?.id ?? null, full));
      toast({ title: expense ? "Expense changed" : `${formatRWF(value)} recorded`, description: file ? "The receipt is in Google Drive." : undefined });
      onSaved(date);
    } catch (e) {
      toast({ title: "Expense not saved", description: (e as { message?: string }).message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <DialogContent className="max-h-[92dvh] w-[calc(100vw-1rem)] max-w-lg overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="text-left">{bill ? `Pay ${bill.name}` : expense ? "Change expense" : "Add expense"}</DialogTitle>
          <DialogDescription className={addedBy ? "text-left" : "sr-only"}>{addedBy ? `Added by ${addedBy}` : "Amount, reason and receipt"}</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="expense-amount">How much? (RWF)</Label>
            <Input id="expense-amount" inputMode="numeric" autoComplete="off" autoFocus={!start?.amount} placeholder="0" value={amount} maxLength={14}
              onChange={(e) => { const digits = e.target.value.replace(/\D/g, ""); setAmount(digits ? formatInt(Number(digits)) : ""); }}
              className="h-14 text-center text-2xl font-semibold tabular-nums md:text-2xl" />
          </div>
          <div role="group" aria-label="What was it for?" className="space-y-1.5">
            <p className="text-sm font-medium">What was it for?</p>
            <div className="flex flex-wrap gap-2">
              {categories.map((c) => <ChipButton key={c} on={category === c} onClick={() => setCategory(c)}>{c}</ChipButton>)}
            </div>
            <p className="text-xs text-muted-foreground">
              {isStockPayment({ category })
                ? "Goods you buy to sell. They lower the profit when they sell, not today, so nothing counts twice."
                : `Paying a supplier for goods to sell? Choose ${STOCK_PAYMENT}.`}
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="expense-what">Description</Label>
            <Input id="expense-what" value={description} maxLength={500} placeholder="For example: moto delivery to Kimironko" onChange={(e) => setDescription(e.target.value)} />
          </div>
          {full && (
            <>
              <div role="group" aria-label="Paid with" className="space-y-1.5">
                <p className="text-sm font-medium">Paid with</p>
                <div className="flex flex-wrap gap-2">
                  {EXPENSE_METHODS.map((m) => <ChipButton key={m} on={method === m} onClick={() => setMethod(m)}>{methodLabel(m)}</ChipButton>)}
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="expense-payee">Paid to</Label>
                <Input id="expense-payee" list="expense-payees" value={paidTo} maxLength={120} placeholder="Shop, person or supplier" onChange={(e) => setPaidTo(e.target.value)} />
                <datalist id="expense-payees">{payees.map((name) => <option key={name} value={name} />)}</datalist>
              </div>
            </>
          )}
          <div role="group" aria-label="When" className="space-y-1.5">
            <p className="text-sm font-medium">When</p>
            <div className="flex flex-wrap items-center gap-2">
              <ChipButton on={!otherDay && date === today} onClick={() => { setOtherDay(false); setDate(today); }}>Today</ChipButton>
              <ChipButton on={!otherDay && date === yesterday} onClick={() => { setOtherDay(false); setDate(yesterday); }}>Yesterday</ChipButton>
              <ChipButton on={otherDay} onClick={() => setOtherDay(true)}>Other day</ChipButton>
              {otherDay && <Input type="date" aria-label="Day" max={today} value={date} onChange={(e) => setDate(e.target.value)} className="h-9 w-40" />}
            </div>
          </div>
          {branches.length > 0 && (
            <div role="group" aria-label="Branch" className="space-y-1.5">
              <p className="text-sm font-medium">Branch</p>
              <div className="flex flex-wrap gap-2">
                <ChipButton on={!branch} onClick={() => setBranch("")}>All branches</ChipButton>
                {branches.map((b) => <ChipButton key={b.id} on={branch === b.id} onClick={() => setBranch(b.id)}>{b.name}</ChipButton>)}
              </div>
            </div>
          )}
          <ReceiptField file={file} onFile={setFile} url={receipt.url} onUrl={(url) => setReceipt({ url, fileId: null })} />
          <div className="flex gap-2">
            {expense && <Button type="button" variant="outline" className="h-12 text-destructive" disabled={saving} onClick={() => onDelete(expense)}>Delete</Button>}
            <Button type="submit" className="h-12 flex-1" disabled={!!problem || saving}>
              {saving ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> {file ? "Saving receipt…" : "Saving…"}</> : problem ?? "Save expense"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
