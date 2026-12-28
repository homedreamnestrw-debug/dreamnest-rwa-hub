import { useRef, useState, type FormEvent } from "react";
import { subDays } from "date-fns";
import { Loader2 } from "lucide-react";
import { kigaliToday } from "@/components/admin/calendar/agenda";
import { ChipButton } from "@/components/admin/stock/ChipButton";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/hooks/use-toast";
import type { BranchOption } from "@/hooks/useLocations";
import { EXPENSE_CATEGORIES, EXPENSE_METHODS, isStockPayment, saveExpense, STOCK_PAYMENT, type Expense, type ExpenseInput } from "@/lib/expenses";
import { paymentName, payBill, type Bill } from "@/lib/expenseBills";
import { saveDrawerExpense, STAFF_CATEGORIES, STAFF_LIMIT } from "@/lib/drawerExpenses";
import { uploadReceipt } from "@/lib/googleDrive";
import { methodLabel } from "@/lib/pos";
import { keepFile } from "@/lib/keepFile";
import { readReceipt, type ReceiptDetails } from "@/lib/receiptPhoto";
import { formatInt, formatRWF } from "@/lib/reportAggregations";
import { ReceiptField } from "./ReceiptField";

interface Props {
  /** The expense to change, or null for a new one. */
  expense: Expense | null;
  /** The regular bill a new expense pays. It then moves on to its next due day. */
  bill?: Bill | null;
  /** False until the database update has been run: "paid with" and "paid to" cannot be saved then. */
  full: boolean;
  /** Cash can be marked as taken from the drawer. False until that database update has been run. */
  drawerReady?: boolean;
  /** Set where the expense is always paid with cash from the drawer of this branch: the POS and the staff start page. */
  drawer?: { locationId: string; locationName: string; staff: boolean } | null;
  branches: BranchOption[];
  payees: string[];
  addedBy: string | null;
  onClose: () => void;
  onSaved: (date: string) => void;
  onDelete: (e: Expense) => void;
}

/** The choices would otherwise open below the edge of a phone screen. */
const bringIntoView = (el: HTMLElement | null) => el?.scrollIntoView({ block: "center" });

export function ExpenseDialog({ expense, bill = null, full, drawerReady = false, drawer = null, branches, payees, addedBy, onClose, onSaved, onDelete }: Props) {
  const today = kigaliToday();
  const yesterday = kigaliToday(subDays(new Date(), 1));
  const start = expense ?? bill;
  const [amount, setAmount] = useState(start?.amount ? formatInt(start.amount) : "");
  const [category, setCategory] = useState(start?.category ?? "");
  const [description, setDescription] = useState(expense?.description ?? (bill ? paymentName(bill, bill.next_due) : ""));
  const [method, setMethod] = useState(drawer ? "cash" : start?.payment_method ?? "");
  const [paidTo, setPaidTo] = useState(start?.paid_to ?? "");
  const [date, setDate] = useState(expense?.expense_date ?? today);
  const [otherDay, setOtherDay] = useState(!!expense && ![today, yesterday].includes(expense.expense_date));
  const [branch, setBranch] = useState(start?.location_id ?? "");
  const [fromDrawer, setFromDrawer] = useState(expense?.from_drawer ?? false);
  const dayChosen = useRef(!!expense);
  const [reading, setReading] = useState<"busy" | "failed" | ReceiptDetails | null>(null);
  const photo = useRef<File | null>(null);
  // Why the receipt could not be uploaded. The form stays filled in.
  const [driveProblem, setDriveProblem] = useState<string | null>(null);
  const [receipt, setReceipt] = useState({ url: expense?.receipt_url ?? "", fileId: expense?.receipt_drive_file_id ?? null });
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  const value = Number(amount.replace(/\D/g, "")) || 0;
  const categories = drawer?.staff ? [...STAFF_CATEGORIES] : [...EXPENSE_CATEGORIES, STOCK_PAYMENT];
  if (category && !categories.includes(category)) categories.push(category);
  const canUseDrawer = method === "cash" && !!branch;
  const link = receipt.url.trim();
  const problem =
    !value ? "Write the amount"
    : drawer?.staff && value > STAFF_LIMIT ? `Above ${formatInt(STAFF_LIMIT)}: ask an admin`
    : !category ? "Choose what it was for"
    : full && !expense && !method ? "Choose how it was paid"
    : !date ? "Choose the day"
    : date > today ? "The day is in the future"
    : link && !/^https?:\/\//i.test(link) ? "The receipt link must start with https://"
    : null;

  const pickFile = async (picked: File | null) => {
    setFile(picked);
    setDriveProblem(null);
    photo.current = picked;
    setReading(null);
    if (!picked?.type.startsWith("image/")) return;
    setReading("busy");
    try {
      const found = await readReceipt(picked, today, categories);
      if (photo.current !== picked) return;
      // Whatever the person already typed stays.
      setAmount((now) => now || (found.amount ? formatInt(found.amount) : ""));
      setPaidTo((now) => now || (found.shop ?? ""));
      setDescription((now) => now || (found.what ?? ""));
      setCategory((now) => now || (found.category ?? ""));
      if (found.date && !dayChosen.current && !drawer) {
        setDate(found.date);
        setOtherDay(![today, yesterday].includes(found.date));
      }
      setReading(found);
    } catch (e) {
      console.error("Could not read the receipt", e);
      if (photo.current === picked) setReading("failed");
    }
  };
  const readNote = () => {
    if (!reading) return null;
    if (reading === "busy") return "Reading the receipt…";
    if (reading === "failed" || (!reading.amount && !reading.shop)) return "The photo could not be read. Fill in the rest yourself.";
    if (!reading.amount) return "The amount was not clear. Please type it, and check the rest.";
    return value === reading.amount ? "Filled in from the photo. Please check it." : `The receipt seems to say ${formatRWF(reading.amount)}. Please check the amount.`;
  };
  const chooseDay = (day: string) => { dayChosen.current = true; setDate(day); };

  const save = async (withReceipt = true) => {
    if (problem || saving) return;
    setSaving(true);
    setDriveProblem(null);
    try {
      let saved = { url: link, fileId: receipt.fileId };
      if (file && withReceipt) {
        try {
          const up = await uploadReceipt(file, { expense_date: date, category, amount: value, description });
          saved = { url: up.url, fileId: up.file_id };
        } catch (e) {
          setDriveProblem(e instanceof Error ? e.message : String(e));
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
        ...(drawer ? { location_id: drawer.locationId } : drawerReady && { from_drawer: canUseDrawer && fromDrawer }),
      };
      await (drawer ? saveDrawerExpense(input, expense?.id ?? null) : bill ? payBill(bill, input) : saveExpense(input, expense?.id ?? null, full));
      toast({ title: expense ? "Expense changed" : `${formatRWF(value)} recorded`, description: !file ? undefined : withReceipt ? "The receipt is in Google Drive." : "The receipt was not saved. You can add it later." });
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
          <DialogTitle className="text-left">{bill ? `Pay ${bill.name}` : drawer ? "Cash expense" : expense ? "Change expense" : "Add expense"}</DialogTitle>
          <DialogDescription className={drawer || addedBy ? "text-left" : "sr-only"}>
            {drawer ? `Paid from the drawer, ${drawer.locationName}. It comes off the cash when you close the day.` : addedBy ? `Added by ${addedBy}` : "Amount, reason and receipt"}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event: FormEvent) => { event.preventDefault(); void save(); }} className="space-y-4">
          <ReceiptField file={file} onFile={pickFile} url={receipt.url} onUrl={(url) => setReceipt({ url, fileId: null })} note={readNote()} admin={!drawer?.staff} />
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
            {!drawer?.staff && <p className="text-xs text-muted-foreground">
              {isStockPayment({ category })
                ? "Goods you buy to sell. They lower the profit when they sell, not today, so nothing counts twice."
                : `Paying a supplier for goods to sell? Choose ${STOCK_PAYMENT}.`}
            </p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="expense-what">Description</Label>
            <Input id="expense-what" value={description} maxLength={500} placeholder="For example: moto delivery to Kimironko" onChange={(e) => setDescription(e.target.value)} />
          </div>
          {full && (
            <>
              {!drawer && <div role="group" aria-label="Paid with" className="space-y-1.5">
                <p className="text-sm font-medium">Paid with</p>
                <div className="flex flex-wrap gap-2">
                  {EXPENSE_METHODS.map((m) => <ChipButton key={m} on={method === m} onClick={() => setMethod(m)}>{methodLabel(m)}</ChipButton>)}
                </div>
              </div>}
              <div className="space-y-1.5">
                <Label htmlFor="expense-payee">Paid to</Label>
                <Input id="expense-payee" list="expense-payees" value={paidTo} maxLength={120} placeholder="Shop, person or supplier" onChange={(e) => setPaidTo(e.target.value)} />
                <datalist id="expense-payees">{payees.map((name) => <option key={name} value={name} />)}</datalist>
              </div>
            </>
          )}
          {!drawer && <div role="group" aria-label="When" className="space-y-1.5">
            <p className="text-sm font-medium">When</p>
            <div className="flex flex-wrap items-center gap-2">
              <ChipButton on={!otherDay && date === today} onClick={() => { setOtherDay(false); chooseDay(today); }}>Today</ChipButton>
              <ChipButton on={!otherDay && date === yesterday} onClick={() => { setOtherDay(false); chooseDay(yesterday); }}>Yesterday</ChipButton>
              <ChipButton on={otherDay} onClick={() => setOtherDay(true)}>Other day</ChipButton>
              {otherDay && <Input type="date" aria-label="Day" max={today} value={date} onChange={(e) => chooseDay(e.target.value)} className="h-9 w-40" />}
            </div>
          </div>}
          {!drawer && branches.length > 0 && (
            <div role="group" aria-label="Branch" className="space-y-1.5">
              <p className="text-sm font-medium">Branch</p>
              <div className="flex flex-wrap gap-2">
                <ChipButton on={!branch} onClick={() => setBranch("")}>All branches</ChipButton>
                {branches.map((b) => <ChipButton key={b.id} on={branch === b.id} onClick={() => setBranch(b.id)}>{b.name}</ChipButton>)}
              </div>
            </div>
          )}
          {!drawer && drawerReady && canUseDrawer && (expense?.closing_id
            ? <p className="text-xs text-muted-foreground">This cash was already counted when the day was closed. Changing it here does not change that closing.</p>
            : (
              <label className="flex items-start gap-2 text-sm">
                <Checkbox checked={fromDrawer} onCheckedChange={(on) => setFromDrawer(on === true)} className="mt-0.5" />
                <span>Taken from the drawer of this branch<span className="block text-xs text-muted-foreground">The next "Close the day" takes it off the cash.</span></span>
              </label>
            ))}
          {driveProblem && file && (
            <div ref={bringIntoView} role="alert" className="space-y-2 rounded-md border border-destructive/50 bg-destructive/5 p-3 text-sm">
              <p><b>Nothing is saved yet: the receipt did not reach Google Drive.</b> {driveProblem}</p>
              <p className="text-muted-foreground">
                {drawer?.staff ? "Ask an admin to connect Google Drive again." : <><a href="/admin/settings?tab=finance" target="_blank" rel="noreferrer" className="underline">Open the Google Drive settings</a> in a new tab, then come back and press Save expense.</>}
                {" "}Or keep the photo on this device and add it later.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => void keepFile(file)}>Keep the photo</Button>
                <Button type="button" variant="outline" size="sm" disabled={!!problem || saving} onClick={() => void save(false)}>Save without the receipt</Button>
              </div>
            </div>
          )}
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
