import { useState, type FormEvent } from "react";
import { kigaliToday } from "@/components/admin/calendar/agenda";
import { ReceiptField } from "@/components/admin/expenses/ReceiptField";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/hooks/use-toast";
import { deleteExpenses, EXPENSE_METHODS, STOCK_PAYMENT } from "@/lib/expenses";
import { uploadReceipt } from "@/lib/googleDrive";
import { formatRwfPrice } from "@/lib/money";
import { methodLabel } from "@/lib/pos";
import { CURRENCIES, currencyName, formatRate, PARTS, rateOf, saveCost, useRefreshShipments, type Currency, type Shipment, type ShipmentCost, type ShipmentPart } from "@/lib/shipments";
import { ChipButton } from "../ChipButton";
import { DecimalBox } from "../DecimalBox";

/** A payment to the supplier or an expense of the shipment. */
export function CostDialog({ shipment, cost, part: startPart, what: startWhat, payees, onClose }: {
  shipment: Shipment; cost: ShipmentCost | null; part: ShipmentPart; /** Filled in for a new one. */ what?: string; payees: string[]; onClose: () => void;
}) {
  const refresh = useRefreshShipments();
  const today = kigaliToday();
  const [part, setPart] = useState<ShipmentPart>(cost?.shipment_part ?? startPart);
  const [what, setWhat] = useState(cost?.description ?? startWhat ?? "");
  const [currency, setCurrency] = useState<Currency>(cost?.currency ?? (startPart === "landed" ? "RWF" : startPart === "supplier" ? "CNY" : "USD"));
  const [foreignAmount, setForeignAmount] = useState<number | null>(cost?.foreign_amount ?? null);
  const [rwf, setRwf] = useState<number | null>(cost && (cost.currency === "RWF" || cost.own_rate) ? cost.amount : null);
  const [ownRate, setOwnRate] = useState(!!cost?.own_rate);
  const [method, setMethod] = useState(cost?.payment_method ?? "");
  const [paidTo, setPaidTo] = useState(cost?.paid_to ?? "");
  const [day, setDay] = useState(cost?.expense_date ?? today);
  const [receipt, setReceipt] = useState({ url: cost?.receipt_url ?? "", fileId: cost?.receipt_drive_file_id ?? null });
  const [file, setFile] = useState<File | null>(null);
  const [driveProblem, setDriveProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const foreign = currency !== "RWF";
  const rate = rateOf(shipment, currency);
  // Without a rate on the shipment, the RWF paid has to be typed.
  const typing = !foreign || ownRate || !rate;
  const amount = Math.round(typing ? rwf ?? 0 : (foreignAmount ?? 0) * rate!);
  const link = receipt.url.trim();
  const examples = PARTS.find((p) => p.key === part)!.examples;
  const problem = foreign && !foreignAmount ? `Write the amount in ${currencyName(currency)}`
    : !amount ? "Write the amount in RWF"
    : !what.trim() ? "Write what it was for"
    : !method ? "Choose how it was paid"
    : !day || day > today ? "Check the day"
    : link && !/^https?:\/\//i.test(link) ? "The receipt link must start with https://"
    : null;

  const save = async (withReceipt = true) => {
    if (problem || saving) return;
    setSaving(true);
    setDriveProblem(null);
    try {
      let saved = { url: link, fileId: receipt.fileId };
      if (file && withReceipt) {
        try {
          const up = await uploadReceipt(file, { expense_date: day, category: STOCK_PAYMENT, amount, description: `${shipment.shipment_number} ${what.trim()}` });
          saved = { url: up.url, fileId: up.file_id };
        } catch (e) {
          setDriveProblem(e instanceof Error ? e.message : String(e));
          return;
        }
        // A second try after a failed save does not upload it again.
        setReceipt(saved);
        setFile(null);
      }
      const error = await saveCost({
        shipment_id: shipment.id, shipment_part: part, currency, foreign_amount: foreign ? foreignAmount : null, own_rate: foreign ? typing : null, amount,
        description: what.trim(), expense_date: day, payment_method: method, paid_to: paidTo.trim() || null,
        receipt_url: saved.url || null, receipt_drive_file_id: saved.url ? saved.fileId : null,
      }, cost?.id ?? null);
      if (error) return void toast({ title: "Not saved", description: error, variant: "destructive" });
      await refresh();
      toast({ title: cost ? "Changed" : `${formatRwfPrice(amount)} recorded`, description: "It is in Expenses too, as a stock payment." });
      onClose();
    } finally {
      setSaving(false);
    }
  };
  const remove = async () => {
    if (!cost || !window.confirm(`Delete ${cost.description ?? "this expense"}, ${formatRwfPrice(cost.amount)}? It also leaves Expenses.`)) return;
    setSaving(true);
    try {
      await deleteExpenses([cost.id]);
      await refresh();
      onClose();
    } catch (e) {
      toast({ title: "Not deleted", description: (e as Error).message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-h-[92dvh] max-w-lg grid-cols-1 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{cost ? "Change" : part === "supplier" ? "Pay the supplier" : "Add an expense"}</DialogTitle>
          <DialogDescription>{shipment.shipment_number}. It is saved in Expenses as a stock payment.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); void save(); }}>
          <div role="group" aria-label="Which part" className="flex flex-wrap gap-2">
            {PARTS.map((p) => <ChipButton key={p.key} on={p.key === part} onClick={() => setPart(p.key)}>{p.label}</ChipButton>)}
          </div>
          <div className="space-y-2">
            <Label htmlFor="cost-what">What for?</Label>
            <Input id="cost-what" className="h-11" maxLength={500} value={what} onChange={(e) => setWhat(e.target.value)} />
            {!what && <div className="flex flex-wrap gap-2">{examples.map((x) => <ChipButton key={x} on={false} onClick={() => setWhat(x)}>{x}</ChipButton>)}</div>}
          </div>
          <div className="space-y-2">
            <p className="text-sm font-medium">{part === "supplier" ? "What the supplier gets" : "Amount"}</p>
            <div className="flex flex-wrap items-center gap-2">
              {CURRENCIES.map((c) => <ChipButton key={c} on={c === currency} onClick={() => { setCurrency(c); setOwnRate(false); }}>{currencyName(c)}</ChipButton>)}
              {foreign
                ? <DecimalBox label={`Amount in ${currencyName(currency)}`} className="w-40 flex-1" value={foreignAmount} onChange={setForeignAmount} />
                : <DecimalBox label="Amount in RWF" className="w-40 flex-1" value={rwf} onChange={setRwf} />}
            </div>
          </div>
          {foreign && (
            <div className="space-y-2 rounded-lg bg-muted px-3 py-2.5 text-sm">
              {typing ? (
                <>
                  <label className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">What you paid in RWF</span><DecimalBox className="w-40 bg-background" value={rwf} onChange={setRwf} /></label>
                  <p className="text-muted-foreground">
                    {foreignAmount && rwf ? `Your rate: 1 ${currencyName(currency)} = Rwf ${formatRate(rwf / foreignAmount)}, fees included.` : "For example what your contact asked you to send."}
                  </p>
                  {rate && <button type="button" className="font-medium underline underline-offset-4" onClick={() => setOwnRate(false)}>Use the shipment's rate, {formatRate(rate)}</button>}
                </>
              ) : (
                <>
                  <p className="flex justify-between gap-2"><span>In RWF, at {formatRate(rate!)}</span><b className="tabular-nums">{formatRwfPrice(amount)}</b></p>
                  <button type="button" className="font-medium underline underline-offset-4" onClick={() => { setRwf(amount || null); setOwnRate(true); }}>I paid another amount in RWF</button>
                </>
              )}
            </div>
          )}
          <div className="space-y-2" role="group" aria-label="Paid with">
            <p className="text-sm font-medium">Paid with</p>
            <div className="flex flex-wrap gap-2">{EXPENSE_METHODS.map((m) => <ChipButton key={m} on={m === method} onClick={() => setMethod(m)}>{methodLabel(m)}</ChipButton>)}</div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="cost-to">Paid to</Label>
              <Input id="cost-to" className="h-11" list="cost-payees" maxLength={120} placeholder="Supplier, contact or cargo" value={paidTo} onChange={(e) => setPaidTo(e.target.value)} />
              <datalist id="cost-payees">{payees.map((n) => <option key={n} value={n} />)}</datalist>
            </div>
            <div className="space-y-2">
              <Label htmlFor="cost-day">Day</Label>
              <Input id="cost-day" type="date" className="h-11" max={today} value={day} onChange={(e) => setDay(e.target.value)} />
            </div>
          </div>
          <ReceiptField file={file} onFile={(f) => { setFile(f); setDriveProblem(null); }} url={receipt.url} onUrl={(url) => setReceipt({ url, fileId: null })} />
          {driveProblem && (
            <div role="alert" className="space-y-2 rounded-lg bg-amber-100 px-3 py-2.5 text-sm text-amber-950">
              <p>The receipt could not be saved to Google Drive: {driveProblem}</p>
              <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => save(false)}>Save without the receipt</Button>
            </div>
          )}
          <Button type="submit" className="h-11 w-full" disabled={saving || !!problem}>{saving ? "Saving..." : problem ?? (cost ? "Save" : `Record ${formatRwfPrice(amount)}`)}</Button>
          {cost && <Button type="button" variant="outline" className="w-full text-destructive" disabled={saving} onClick={remove}>Delete</Button>}
        </form>
      </DialogContent>
    </Dialog>
  );
}
