import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { ProductThumb } from "@/components/ui/product-thumb";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "@/hooks/use-toast";
import { isChinese, itemName, missing, receiveDelivery, supplierOf, type OrderItem, type Purchasing, type SupplierOrder } from "@/lib/purchasing";
import { visibleImages } from "@/lib/utils";
import { ChipButton } from "./ChipButton";
import { NumberBox } from "./NumberBox";

export function ReceiveDialog({ order: current, data, refresh, onClose }: {
  order: SupplierOrder; data: Purchasing; refresh: () => Promise<unknown>; onClose: () => void;
}) {
  const { isBranchLocked, assignedLocationId } = useAuth();
  // What the person sees stays as it was when they opened it; the database refuses it if the order moved on.
  const [order] = useState(current);
  const branches = data.stock.branches.filter((b) => !isBranchLocked || b.id === assignedLocationId);
  const [branch, setBranch] = useState(branches.length === 1 ? branches[0].id : "");
  const withOptions = new Set(data.stock.options.map((o) => o.product_id));
  // A product or size that was deleted after ordering has no stock to add to.
  const gone = (i: OrderItem) => !i.product_id || (!i.variant_id && withOptions.has(i.product_id));
  const [arrived, setArrived] = useState<Record<string, number>>(() =>
    Object.fromEntries(order.purchase_order_items.map((i) => [i.id, gone(i) ? 0 : missing(i)])));
  const [close, setClose] = useState(false);
  const [saving, setSaving] = useState(false);

  const branchName = branches.find((b) => b.id === branch)?.name;
  const here = (i: OrderItem) => (i.variant_id
    ? data.stock.optionStock.find((s) => s.variant_id === i.variant_id && s.location_id === branch)
    : data.stock.productStock.find((s) => s.product_id === i.product_id && s.location_id === branch))?.quantity ?? 0;
  const pieces = Object.values(arrived).reduce((a, b) => a + b, 0);
  const short = order.purchase_order_items.map((i) => ({ i, n: missing(i) - arrived[i.id] })).filter((x) => x.n > 0);
  const extra = order.purchase_order_items.map((i) => ({ i, n: arrived[i.id] - missing(i) })).filter((x) => x.n > 0);
  const closing = close && short.length > 0;
  // Several lines of one product add up.
  const after = [...order.purchase_order_items.filter((i) => arrived[i.id] > 0).reduce((map, i) => {
    const key = i.variant_id ?? i.product_id!;
    return map.set(key, { i, n: (map.get(key)?.n ?? 0) + arrived[i.id] });
  }, new Map<string, { i: OrderItem; n: number }>()).values()];
  const started = order.purchase_order_items.some((i) => i.received_quantity > 0);

  const save = async () => {
    setSaving(true);
    const { data: status, error } = await receiveDelivery(order.id, branch || null,
      order.purchase_order_items.map((i) => ({ item_id: i.id, quantity: arrived[i.id], before: i.received_quantity })), closing);
    await refresh();
    setSaving(false);
    if (error) return void toast({ title: "Nothing was added", description: error, variant: "destructive" });
    toast({
      title: pieces ? `${pieces} added to ${branchName}` : "Order closed",
      description: `${order.po_number}${status === "sent" ? ", still open for the missing pieces" : ""}`,
    });
    onClose();
  };

  const list = (xs: { i: OrderItem; n: number }[]) => xs.map((x) => `${x.n} ${itemName(x.i)}`).join(", ");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-lg grid-cols-1 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Receive a delivery</DialogTitle>
          <DialogDescription>{order.po_number}, {supplierOf(order)}. Count the pieces and correct the numbers.</DialogDescription>
        </DialogHeader>
        <div>
          <div className="flex justify-end gap-3 pb-1 text-xs text-muted-foreground"><span className="w-16 text-right">{started ? "Missing" : "Ordered"}</span><span className="w-20 text-center">Arrived</span></div>
          <ul className="divide-y rounded-lg border">
            {order.purchase_order_items.map((i) => (
              <li key={i.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <ProductThumb src={i.products && visibleImages(i.products)[0]} alt={i.products?.name ?? "?"} />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium leading-snug">{i.products?.name ?? "Deleted product"}</span>
                  <span className="block text-xs text-muted-foreground">{gone(i) ? "Its size or colour, or the product, no longer exists" : i.product_variants?.variant_name}</span>
                  {i.supplier_name && !isChinese(i.supplier_name) && <span className="block text-xs text-muted-foreground">Invoice: {i.supplier_name}</span>}
                </span>
                <span className="tabular-nums">{missing(i)}</span>
                <NumberBox label={`Arrived ${itemName(i)}`} value={arrived[i.id]} disabled={gone(i)} onChange={(n) => setArrived({ ...arrived, [i.id]: n })} />
              </li>
            ))}
          </ul>
        </div>
        {short.length > 0 && (
          <div className="space-y-2 rounded-lg bg-amber-100 px-3 py-2.5 text-sm text-amber-950">
            <p>Missing: {list(short)}. {closing ? "The order will be closed without them." : "The order stays open for them."}</p>
            {(started || pieces > 0) && (
              <label className="flex items-center gap-2"><Checkbox checked={close} onCheckedChange={(v) => setClose(v === true)} /> They will not come, close the order</label>
            )}
          </div>
        )}
        {extra.length > 0 && <p className="rounded-lg bg-muted px-3 py-2.5 text-sm">More than ordered: {list(extra)}.</p>}
        {branches.length > 1 && (
          <div className="space-y-2">
            <Label>Put it in</Label>
            <div className="flex flex-wrap gap-2">{branches.map((b) => <ChipButton key={b.id} on={b.id === branch} onClick={() => setBranch(b.id)}>{b.name}</ChipButton>)}</div>
          </div>
        )}
        {branch && after.length > 0 && (
          <div className="text-sm">
            <Label>Stock in {branchName} after this</Label>
            <ul className="mt-1 text-muted-foreground">
              {after.map(({ i, n }) => <li key={i.id}>{itemName(i)} <span className="tabular-nums text-foreground">{here(i)} → {here(i) + n}</span></li>)}
            </ul>
          </div>
        )}
        <Button className="h-11 w-full" disabled={saving || (pieces > 0 ? !branch : !closing || !started)} onClick={save}>
          {saving ? "Saving..." : pieces > 0 ? (branch ? `Add ${pieces} to the stock` : "Choose where it goes") : closing ? "Close the order" : "Nothing arrived"}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
