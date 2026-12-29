import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { addDays, format } from "date-fns";
import { ChipButton } from "@/components/admin/stock/ChipButton";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/contexts/AuthContext";
import { useLocations } from "@/hooks/useLocations";
import { toast } from "@/hooks/use-toast";
import { CREDIT_METHODS, type CreditMethod } from "@/lib/credit";
import { hereFor, loadBranchStock, makeSale, needsKind, startLines, type SaleLine, type SaleMade } from "@/lib/documentSale";
import { docName, docPayments, docPhone, isOffer, loadPickProducts, type Doc, type PickProduct } from "@/lib/documents";
import { methodLabel } from "@/lib/pos";
import { formatInt, formatRWF } from "@/lib/reportAggregations";
import { ProductPicker } from "./ProductPicker";

type Props = { doc: Doc; onClose: () => void; onChangeDoc: () => void; onSaved: (sale: SaleMade | null) => void };
const Box = ({ onClose, title, detail, children }: { onClose: () => void; title: string; detail: string; children: React.ReactNode }) => (
  <Dialog open onOpenChange={(open) => !open && onClose()}>
    <DialogContent className="max-h-[94vh] max-w-xl overflow-y-auto"><DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{detail}</DialogDescription></DialogHeader>{children}</DialogContent>
  </Dialog>
);

/** From a document to a sale in one press: the order, its invoice, the stock and the money. */
export function SaleDialog(props: Props) {
  const products = useQuery({ queryKey: ["document-products"], queryFn: loadPickProducts });
  const branches = useLocations();
  if (products.data && !products.isFetching && branches.data) return <SaleForm {...props} products={products.data} branches={branches.data} />;
  return (
    <Box onClose={props.onClose} title="Make the invoice" detail={props.doc.document_number}>
      {products.isError ? <div role="alert" className="flex items-center justify-between gap-3 text-sm">The products could not be loaded.<Button size="sm" variant="outline" onClick={() => void products.refetch()}>Try again</Button></div>
        : <p className="py-8 text-center text-sm text-muted-foreground">Loading the products…</p>}
    </Box>
  );
}

function SaleForm({ doc, products, branches, onClose, onChangeDoc, onSaved }: Props & { products: PickProduct[]; branches: { id: string; name: string }[] }) {
  const { isAdmin, isStockManager, isBranchLocked, assignedLocationId } = useAuth();
  const canAdd = isAdmin || isStockManager;
  const payments = docPayments(doc);
  const paid = payments.reduce((sum, p) => sum + Number(p.amount), 0);
  const rest = Number(doc.total) - paid;
  const today = format(new Date(), "yyyy-MM-dd");
  const [branch, setBranch] = useState((isBranchLocked && assignedLocationId) || (branches.some((b) => b.id === doc.location_id) ? doc.location_id! : branches[0]?.id ?? ""));
  const [lines, setLines] = useState<SaleLine[]>(() => startLines(doc.invoice_items, products));
  const [give, setGive] = useState(true);
  const [pay, setPay] = useState<CreditMethod | "later" | null>(rest > 0 ? null : "later");
  const [due, setDue] = useState(!isOffer(doc) && doc.due_date && doc.due_date >= today ? doc.due_date : format(addDays(new Date(), 30), "yyyy-MM-dd"));
  const [reference, setReference] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // No answer from the database: the sale may be made already, and the same press can be sent again.
  const [unsure, setUnsure] = useState(false);

  const ids = [...new Set(lines.flatMap((l) => (l.product_id && !l.variant_id ? l.product_id : [])))], kinds = [...new Set(lines.flatMap((l) => l.variant_id ?? []))];
  const stock = useQuery({ queryKey: ["document-stock", branch, ids, kinds], enabled: !!branch, queryFn: () => loadBranchStock(branch, ids, kinds) });
  const here = stock.data ? hereFor(lines, stock.data) : null;
  const missing = here ? lines.reduce((sum, l) => sum + l.item.quantity - here[l.item.id], 0) : 0;
  const later = rest > 0 && pay === "later";
  const noCustomer = later && !doc.customer_id && !(docPhone(doc) && doc.client_name?.trim());
  const newOnes = lines.filter((l) => !l.product_id);
  const blocked = !branch || !pay || (later && !due) || noCustomer || lines.some((l) => needsKind(l, products)) || (newOnes.length > 0 && !canAdd);
  const change = (id: string, part: Partial<SaleLine>) => setLines((all) => all.map((l) => (l.item.id === id ? { ...l, ...part } : l)));

  const save = async () => {
    if (blocked || saving) return;
    setSaving(true);
    setError("");
    try {
      const sale = await makeSale(doc, { location: branch, lines, give, method: rest > 0 && pay !== "later" ? pay : null, reference: reference.trim(), due: later ? due : null });
      toast({ title: `Sale #${sale.order_number} is made`, description: sale.to_give ? `${sale.to_give} ${sale.to_give === 1 ? "piece is" : "pieces are"} still to hand over. You find them in To do.` : "The invoice, the stock and the sales are up to date." });
      onSaved(sale);
    } catch (e) {
      const { code, message } = e as { code?: string; message?: string };
      setUnsure(!code);
      setError(code && message ? `Not made. ${message}` : "The answer did not arrive. Check the connection and press Try again, which never makes it twice.");
      setSaving(false);
    }
  };
  const close = () => {
    if (saving) return;
    if (unsure) onSaved(null);
    else onClose();
  };
  const stockNote = (l: SaleLine) => {
    if (needsKind(l, products)) return <p className="text-xs font-medium text-amber-800">Choose the size or colour</p>;
    if (!here || !l.product_id) return null;
    const have = Math.max(0, stock.data?.[l.variant_id ?? l.product_id] ?? 0);
    return here[l.item.id] >= l.item.quantity ? <p className="text-xs text-emerald-800">{have} in stock</p>
      : <p className="text-xs font-medium text-amber-800">{have ? `Only ${have} in stock` : "None in stock"}. {l.item.quantity - here[l.item.id]} missing.</p>;
  };
  return (
    <Box onClose={close} title={isOffer(doc) ? "Make the invoice" : "Add to sales and stock"}
      detail={`${doc.document_number}, ${docName(doc)}. ${isOffer(doc) ? "This makes the order and its invoice." : "This makes the sale of this invoice."} The total stays the same.`}>
      <form className="grid min-w-0 gap-5" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); void save(); }}>
        <fieldset disabled={saving || unsure} className="grid min-w-0 gap-5">
          {branches.length > 1 && (
            <div className="space-y-2">
              <Label htmlFor="sale-branch">Take the goods from</Label>
              <Select value={branch} onValueChange={setBranch} disabled={isBranchLocked || payments.some((p) => p.location_id)}>
                <SelectTrigger id="sale-branch"><SelectValue placeholder="Choose the branch" /></SelectTrigger>
                <SelectContent>{branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}</SelectContent>
              </Select>
              {payments.some((p) => p.location_id) && !isBranchLocked && <p className="text-xs text-muted-foreground">The money was received at this branch, so it also makes the sale.</p>}
            </div>
          )}
          <ul className="divide-y rounded-lg border">
            {lines.map((l) => (
              <li key={l.item.id} className="grid gap-2 p-3 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0"><p className="break-words font-medium">{l.item.description}</p><p className="text-xs text-muted-foreground">{formatInt(l.item.quantity)} × {formatInt(Number(l.item.unit_price))}</p>{stockNote(l)}</div>
                  <p className="font-semibold tabular-nums">{formatInt(Number(l.item.total))}</p>
                </div>
                {needsKind(l, products) && <ProductPicker label="Choose it" onPick={(p) => change(l.item.id, { product_id: p.product_id!, variant_id: p.variant_id ?? null })} />}
                {!l.item.product_id && !l.product_id && (
                  <div className="grid gap-2 rounded-md bg-amber-50 p-3 text-amber-950">
                    <p className="text-xs">{canAdd ? "New product. It is added to your products once, hidden from the website until you show it there." : "This product is not in the products yet. Choose the one it is, or ask an admin to make this sale."}</p>
                    {canAdd && (
                      <div className="grid grid-cols-2 gap-3">
                        {([["cost", "Cost of one, RWF"], ["inShop", "In the shop now"]] as const).map(([key, label]) => (
                          <div key={key} className="space-y-1">
                            <Label htmlFor={`${key}-${l.item.id}`} className="text-xs">{label}</Label>
                            <Input id={`${key}-${l.item.id}`} inputMode="numeric" placeholder={key === "cost" ? "Optional" : "0"} value={l[key]} onChange={(e) => change(l.item.id, { [key]: e.target.value.replace(/\D/g, "").slice(0, 9) })} className="bg-background" />
                          </div>
                        ))}
                      </div>
                    )}
                    <div><ProductPicker label="It is already in the products" onPick={(p) => change(l.item.id, { product_id: p.product_id!, variant_id: p.variant_id ?? null })} /></div>
                  </div>
                )}
                {!l.item.product_id && l.product_id && (
                  <p className="text-xs text-muted-foreground">Sold as {products.find((p) => p.id === l.product_id)?.name ?? "a product"} from your products. <button type="button" className="underline underline-offset-4" onClick={() => change(l.item.id, { product_id: null, variant_id: null })}>Not this one</button></p>
                )}
              </li>
            ))}
            <li className="space-y-1 p-3 text-sm">
              <p className="flex justify-between font-semibold"><span>Total</span><span className="tabular-nums">{formatRWF(Number(doc.total))}</span></p>
              {paid > 0 && <><p className="flex justify-between text-muted-foreground"><span>Already received</span><span className="tabular-nums">{formatInt(paid)}</span></p>
                <p className="flex justify-between font-medium"><span>Still to pay</span><span className="tabular-nums">{formatInt(rest)}</span></p></>}
            </li>
          </ul>
          {stock.isError && <p role="alert" className="text-sm text-destructive">The stock could not be loaded. <button type="button" className="underline" onClick={() => void stock.refetch()}>Try again</button></p>}
          <div className="space-y-2">
            <p className="text-sm font-medium">When does the customer get the goods?</p>
            <div className="flex flex-wrap gap-2"><ChipButton on={give} onClick={() => setGive(true)}>Now</ChipButton><ChipButton on={!give} onClick={() => setGive(false)}>Later</ChipButton></div>
            {!give ? <p className="text-xs text-muted-foreground">They stay in the stock until you press Hand over.</p>
              : missing > 0 && <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">{missing} {missing === 1 ? "piece is" : "pieces are"} missing. The sale still goes on, and you hand {missing === 1 ? "it" : "them"} over when {missing === 1 ? "it comes" : "they come"} in.</p>}
          </div>
          {rest > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-medium">How is the {paid > 0 ? "rest" : "total"} of {formatRWF(rest)} paid?</p>
              <div className="flex flex-wrap gap-2">
                <ChipButton on={pay === "later"} onClick={() => setPay("later")}>Later, on credit</ChipButton>
                {CREDIT_METHODS.map((m) => <ChipButton key={m} on={pay === m} onClick={() => setPay(m)}>{methodLabel(m)}</ChipButton>)}
              </div>
              {later && <div className="space-y-1"><Label htmlFor="sale-due">Pay before</Label><Input id="sale-due" type="date" min={today} value={due} onChange={(e) => setDue(e.target.value)} className="w-44" /></div>}
              {pay && pay !== "later" && <p className="text-xs text-muted-foreground">Choose this only when you have the money.{pay === "cash" && " Put it in the till of this branch."}</p>}
              {pay && !["later", "cash"].includes(pay) && <Input aria-label="Reference (optional)" placeholder="Reference (optional)" maxLength={100} value={reference} onChange={(e) => setReference(e.target.value)} />}
              {noCustomer && <p role="alert" className="text-sm text-destructive">Write the customer's name and phone number first. <button type="button" className="underline" onClick={onChangeDoc}>Change the document</button></p>}
            </div>
          )}
        </fieldset>
        {error && <p role="alert" className="rounded-md border border-destructive/50 bg-destructive/5 p-3 text-sm">{error}</p>}
        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" onClick={close} disabled={saving}>Close</Button>
          <Button type="submit" disabled={saving || blocked}>{saving ? "Saving…" : unsure ? "Try again" : isOffer(doc) ? "Make the invoice" : "Make the sale"}</Button>
        </DialogFooter>
      </form>
    </Box>
  );
}
