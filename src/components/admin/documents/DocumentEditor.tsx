import { useRef, useState } from "react";
import { addDays, format } from "date-fns";
import { Plus, X } from "lucide-react";
import { ChipButton } from "@/components/admin/stock/ChipButton";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { amountsLocked, DOC_LABEL, documentTotals, paidOn, saveDocument, VAT_MODES, type Doc, type DocItem, type DocType, type Draft, type VatMode } from "@/lib/documents";
import { toAmount } from "@/lib/pos";
import { formatInt } from "@/lib/reportAggregations";
import { ProductPicker } from "./ProductPicker";

interface Line { key: string; description: string; quantity: string; price: string; product_id: string | null; variant_id: string | null }
const line = (i: Partial<Omit<DocItem, "total">> = {}): Line => ({
  key: crypto.randomUUID(), description: i.description ?? "", quantity: String(i.quantity ?? 1), price: i.unit_price === undefined ? "" : String(i.unit_price),
  product_id: i.product_id ?? null, variant_id: i.variant_id ?? null,
});
const digits = (s: string) => s.replace(/\D/g, "");

/** Makes a quote, proforma or invoice, or changes one. On a paid document or one of an order only the customer's details change. */
export function DocumentEditor({ doc, vatRate, canAskDeposit, onClose, onSaved }: { doc: Doc | null; vatRate: number; canAskDeposit: boolean; onClose: () => void; onSaved: (id: string) => void }) {
  const [type, setType] = useState<DocType>(doc?.document_type ?? "quote");
  const [text, setText] = useState({
    client_name: doc?.client_name ?? "", client_phone: doc?.client_phone ?? "", client_email: doc?.client_email ?? "", client_address: doc?.client_address ?? "",
    client_tin: doc?.client_tin ?? "", ebm_number: doc?.ebm_number ?? "", notes: doc?.notes ?? "", private_note: doc?.private_note ?? "",
    due_date: doc ? doc.due_date ?? "" : format(addDays(new Date(), 14), "yyyy-MM-dd"),
  });
  const [lines, setLines] = useState<Line[]>(() => doc?.invoice_items.map(line) ?? []);
  const [delivery, setDelivery] = useState(String(doc?.delivery_fee || ""));
  const [deposit, setDeposit] = useState(String(doc?.deposit || ""));
  const [discount, setDiscount] = useState(String(doc?.discount || ""));
  // A quote adds VAT to the subtotal unless the person quoting chooses something else.
  const [mode, setMode] = useState<VatMode>(doc?.vat_mode ?? (vatRate > 0 ? "added" : "none"));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // No answer from the database: it may be saved already, so only the very same document can be sent again.
  const [unsure, setUnsure] = useState(false);
  const id = useRef(doc?.id ?? crypto.randomUUID());

  const locked = !!doc && amountsLocked(doc);
  const rate = doc && doc.vat_mode !== "none" && Number(doc.tax_rate) > 0 ? Number(doc.tax_rate) : vatRate;
  const items = lines.map((l) => ({ description: l.description.trim(), quantity: toAmount(l.quantity), unit_price: toAmount(l.price), product_id: l.product_id, variant_id: l.variant_id }));
  const totals = documentTotals(items, toAmount(discount), toAmount(delivery), mode, rate);
  const asksDeposit = canAskDeposit && type !== "quote";
  const already = doc && !locked ? paidOn(doc) : 0;
  const problem = locked ? "" : !lines.length ? "Add at least one product." : lines.some((l, i) => !items[i].description || !items[i].quantity || l.price === "") ? "Every product needs a name, a quantity and a price."
    : toAmount(discount) > totals.goods ? "The discount is more than the products cost." : totals.total < already ? `The customer already paid ${formatInt(already)} RWF, more than this total.`
      : asksDeposit && toAmount(deposit) > totals.total ? "The deposit is more than the total." : "";

  const save = async () => {
    if (problem || saving) return;
    setSaving(true);
    setError("");
    const draft: Draft = { ...text, document_type: type, delivery_fee: toAmount(delivery), discount: toAmount(discount), deposit: asksDeposit ? toAmount(deposit) : 0, vat_mode: mode, tax_rate: rate };
    try {
      await saveDocument(id.current, draft, items, doc?.updated_at ?? null);
      onSaved(id.current);
    } catch (e) {
      const { code, message } = e as { code?: string; message?: string };
      setUnsure(!code);
      setError(code && message ? `Not saved. ${message}` : doc
        ? "The answer did not arrive, so it may be saved already. Close this and open the document again to see."
        : "The answer did not arrive. Check the connection and press Try again, which never makes a second document.");
      setSaving(false);
    }
  };
  const leave = () => (unsure ? onSaved(id.current) : onClose());
  const change = (key: string, part: Partial<Line>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...part } : l)));
  const field = (name: keyof typeof text, label: string, more: React.ComponentProps<typeof Input> = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={`doc-${name}`}>{label}</Label>
      <Input id={`doc-${name}`} value={text[name]} onChange={(e) => setText({ ...text, [name]: e.target.value })} {...more} />
    </div>
  );
  const row = (label: string, amount: number, strong = false) => (
    <div className={strong ? "flex justify-between border-t py-2 text-base font-semibold" : "flex justify-between py-1.5"}><dt>{label}</dt><dd className="tabular-nums">{formatInt(amount)}</dd></div>
  );
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) leave(); }}>
      <DialogContent className="max-h-[94vh] max-w-2xl overflow-y-auto" onInteractOutside={(e) => e.preventDefault()}>
        <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <DialogHeader>
            <DialogTitle>{doc ? `Change ${doc.document_number}` : "New document"}</DialogTitle>
            <DialogDescription>
              {locked ? (doc.order_id ? `The products and amounts come from ${doc.orders?.channel === "online" ? "order" : "sale"} #${doc.orders?.order_number ?? ""}, so they do not change here.` : "This document is paid, so its amounts do not change any more.")
                : "Products from the catalogue and products you type yourself can stand on one document."}
            </DialogDescription>
          </DialogHeader>
          <fieldset disabled={saving || unsure} className="grid min-w-0 gap-5">
            {!doc && (
              <div className="flex flex-wrap gap-2">
                {(["quote", "proforma", "invoice"] as const).map((t) => <ChipButton key={t} on={type === t} onClick={() => setType(t)}>{DOC_LABEL[t]}</ChipButton>)}
              </div>
            )}
            <section className="grid gap-3 sm:grid-cols-2">
              {field("client_name", "Customer or company", { maxLength: 200 })}
              {field("client_phone", "Phone", { type: "tel", maxLength: 40 })}
              {field("client_email", "Email", { type: "email", maxLength: 200 })}
              {field("client_tin", "Customer's TIN", { maxLength: 30, inputMode: "numeric" })}
              <div className="sm:col-span-2">{field("client_address", "Address", { maxLength: 500 })}</div>
            </section>

            {!locked && (
              <>
                <section className="space-y-2">
                  <h3 className="font-sans text-sm font-medium">Products</h3>
                  {lines.length > 0 && (
                    <ul className="divide-y rounded-lg border">
                      {lines.map((l, n) => (
                        <li key={l.key} className="grid grid-cols-[4.5rem_1fr_auto_2.25rem] items-center gap-2 p-2.5 sm:grid-cols-[1fr_5rem_7rem_6.5rem_2.25rem]">
                          <Input aria-label={`Product ${n + 1}`} placeholder="Name of the product" maxLength={500} value={l.description} className="col-span-4 sm:col-span-1"
                            onChange={(e) => change(l.key, { description: e.target.value })} />
                          <Input aria-label={`Quantity ${n + 1}`} inputMode="numeric" value={l.quantity} className="text-right tabular-nums" onChange={(e) => change(l.key, { quantity: digits(e.target.value).slice(0, 9) })} />
                          <Input aria-label={`Price ${n + 1}`} placeholder="Price" inputMode="numeric" value={l.price} className="text-right tabular-nums" onChange={(e) => change(l.key, { price: digits(e.target.value).slice(0, 12) })} />
                          <span className="text-right text-sm font-medium tabular-nums">{formatInt(items[n].quantity * items[n].unit_price)}</span>
                          <Button type="button" variant="ghost" size="icon" className="h-9 w-9" aria-label={`Remove product ${n + 1}`} onClick={() => setLines(lines.filter((x) => x.key !== l.key))}><X className="h-4 w-4" /></Button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <ProductPicker onPick={(i) => setLines((all) => [...all, line(i)])} />
                    <Button type="button" variant="outline" size="sm" onClick={() => setLines([...lines, line()])}><Plus className="mr-1.5 h-4 w-4" /> Type a new product</Button>
                  </div>
                </section>

                <section className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5"><Label htmlFor="doc-discount">Discount (RWF)</Label><Input id="doc-discount" inputMode="numeric" value={discount} onChange={(e) => setDiscount(digits(e.target.value))} /></div>
                  <div className="space-y-1.5"><Label htmlFor="doc-delivery">Delivery (RWF)</Label><Input id="doc-delivery" inputMode="numeric" value={delivery} onChange={(e) => setDelivery(digits(e.target.value))} /></div>
                  {field("due_date", type === "invoice" || type === "receipt" ? "Pay before" : "Valid until", { type: "date" })}
                </section>

                {rate > 0 && (
                  <section className="space-y-2">
                    <h3 className="font-sans text-sm font-medium">VAT {rate}%</h3>
                    <div className="flex flex-wrap gap-2">{VAT_MODES.map((m) => <ChipButton key={m.id} on={mode === m.id} onClick={() => setMode(m.id)}>{m.label}</ChipButton>)}</div>
                    <p className="text-xs text-muted-foreground">{VAT_MODES.find((m) => m.id === mode)?.hint}</p>
                  </section>
                )}
                <dl className="rounded-lg border px-3 py-1 text-sm">
                  {row("Subtotal", totals.base)}
                  {mode === "added" && row(`VAT ${rate}%`, totals.vat)}
                  {row("Total", totals.total, true)}
                  {mode === "included" && row(`VAT ${rate}% in this total`, totals.vat)}
                </dl>
                {asksDeposit && (
                  <section className="space-y-1.5">
                    <Label htmlFor="doc-deposit">Deposit to pay first (RWF, optional)</Label>
                    <div className="flex flex-wrap items-center gap-2">
                      <Input id="doc-deposit" inputMode="numeric" className="w-40" value={deposit} onChange={(e) => setDeposit(digits(e.target.value))} />
                      {[30, 50].map((p) => <Button key={p} type="button" size="sm" variant="outline" disabled={!totals.total} onClick={() => setDeposit(String(Math.round((totals.total * p) / 100)))}>{p}%</Button>)}
                    </div>
                  </section>
                )}
              </>
            )}
            {!locked && (
              <div className="space-y-1.5">
                <Label htmlFor="doc-notes">Notes for the customer</Label>
                <Textarea id="doc-notes" maxLength={4000} rows={2} placeholder="Printed on the document, such as payment terms" value={text.notes} onChange={(e) => setText({ ...text, notes: e.target.value })} />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="doc-private">Private note, never printed</Label>
              <Textarea id="doc-private" maxLength={4000} rows={2} value={text.private_note} onChange={(e) => setText({ ...text, private_note: e.target.value })} />
            </div>
            {(type === "invoice" || type === "receipt") && field("ebm_number", "EBM invoice number (optional)", { maxLength: 60 })}
          </fieldset>
          {error && <p role="alert" className="rounded-md border border-destructive/50 bg-destructive/5 p-3 text-sm">{error}</p>}
          <DialogFooter className="items-center gap-2 sm:gap-2">
            {problem && lines.length > 0 && <p className="mr-auto text-sm text-muted-foreground">{problem}</p>}
            <Button type="button" variant="outline" disabled={saving} onClick={leave}>Close</Button>
            <Button type="submit" disabled={saving || !!problem || (unsure && !!doc)}>{saving ? "Saving…" : unsure ? "Try again" : doc ? "Save" : "Save and preview"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
