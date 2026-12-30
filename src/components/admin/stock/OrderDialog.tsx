import { useState } from "react";
import { format, parseISO } from "date-fns";
import { MessageCircle, PackageCheck, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ProductThumb } from "@/components/ui/product-thumb";
import { toast } from "@/hooks/use-toast";
import { formatRwfPrice } from "@/lib/money";
import { hasArrivals, isOpen, isChinese, itemName, missing, orderMessageUrl, orderStatus, setOrderStatus, supplierOf, whatsAppNumber, type Purchasing, type SupplierOrder } from "@/lib/purchasing";
import { formatMoney, formatRate, currencyName, orderAmount } from "@/lib/shipments";
import { visibleImages } from "@/lib/utils";
import { OrderForm } from "./OrderForm";
import { ReceiveDialog } from "./ReceiveDialog";

/** One order to a supplier, with everything that can be done with it. */
export function OrderDialog({ order, data, refresh, onClose, startReceiving = false }: {
  order: SupplierOrder; data: Purchasing; refresh: () => Promise<unknown>; onClose: () => void; startReceiving?: boolean;
}) {
  const [view, setView] = useState<"order" | "edit" | "receive">(startReceiving ? "receive" : "order");
  const [busy, setBusy] = useState(false);
  const open = isOpen(order);
  const arrived = hasArrivals(order);
  const foreign = !!order.currency && order.currency !== "RWF";

  const setStatus = async (status: "sent" | "cancelled", done: string) => {
    setBusy(true);
    const error = await setOrderStatus(order.id, status);
    await refresh();
    setBusy(false);
    toast(error ? { title: "Order not changed", description: error, variant: "destructive" } : { title: done, description: order.po_number });
  };

  if (view === "edit") return <OrderForm order={order} data={data} refresh={refresh} onClose={() => setView("order")} />;
  if (view === "receive") return <ReceiveDialog order={order} data={data} refresh={refresh} onClose={onClose} />;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-lg grid-cols-1 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{order.po_number}, {supplierOf(order)}</DialogTitle>
          <DialogDescription>
            {[orderStatus(order), `made ${format(parseISO(order.created_at), "d MMM yyyy")}`, order.expected_delivery && `expected ${format(parseISO(order.expected_delivery), "d MMM yyyy")}`].filter(Boolean).join(" · ")}
          </DialogDescription>
        </DialogHeader>
        <ul className="divide-y rounded-lg border">
          {order.purchase_order_items.map((i) => (
            <li key={i.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
              <ProductThumb src={i.products && visibleImages(i.products)[0]} alt={i.products?.name ?? "?"} />
              <span className="min-w-0 flex-1">
                <span className="block font-medium leading-snug">{itemName(i)}</span>
                {i.supplier_name && !isChinese(i.supplier_name) && <span className="block text-xs text-muted-foreground">Invoice: {i.supplier_name}</span>}
                <span className="block text-xs text-muted-foreground">
                  {i.quantity} × {foreign ? formatMoney(Number(i.unit_price), order.currency!) : formatRwfPrice(i.unit_cost)}
                  {arrived && ` · ${i.received_quantity} arrived`}{arrived && missing(i) > 0 && `, ${missing(i)} missing`}
                </span>
              </span>
              <span className="whitespace-nowrap tabular-nums">{formatRwfPrice(i.total)}</span>
            </li>
          ))}
        </ul>
        <div className="space-y-1 text-right text-sm">
          {order.tax > 0 && <p className="text-muted-foreground">VAT {formatRwfPrice(order.tax)}</p>}
          <p className="text-base font-semibold">Total {formatMoney(orderAmount(order), order.currency ?? "RWF")}</p>
          {foreign && <p className="text-muted-foreground">{formatRwfPrice(order.total)}, at {formatRate(Number(order.exchange_rate))} for 1 {currencyName(order.currency)}</p>}
        </div>
        {order.notes && <p className="whitespace-pre-line text-sm text-muted-foreground">{order.notes}</p>}
        {open && (
          <div className="space-y-2">
            {/* A real link: phones block a window that opens after waiting for the database. */}
            <Button asChild variant={order.status === "draft" ? "default" : "outline"} className="h-11 w-full">
              <a href={orderMessageUrl(order)} target="_blank" rel="noopener noreferrer" onClick={() => { if (order.status === "draft") void setStatus("sent", "Marked as sent"); }}>
                <MessageCircle className="mr-2 h-4 w-4" /> {arrived ? "Ask for the missing pieces on WhatsApp" : "Send on WhatsApp"}
              </a>
            </Button>
            {!whatsAppNumber(order.suppliers?.phone) && <p className="text-xs text-muted-foreground">This supplier has no full phone number, so WhatsApp will ask you who to send it to.</p>}
            <Button variant={order.status === "draft" ? "outline" : "default"} className="h-11 w-full" disabled={busy} onClick={() => setView("receive")}>
              <PackageCheck className="mr-2 h-4 w-4" /> Receive the delivery
            </Button>
            {!arrived && (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" className="flex-1" disabled={busy} onClick={() => setView("edit")}><Pencil className="mr-2 h-4 w-4" /> Change</Button>
                {order.status === "draft" && <Button variant="outline" className="flex-1" disabled={busy} onClick={() => setStatus("sent", "Marked as sent")}>Sent another way</Button>}
                <Button variant="outline" className="flex-1 text-destructive" disabled={busy}
                  onClick={() => { if (window.confirm(`Cancel order ${order.po_number}?`)) void setStatus("cancelled", "Order cancelled"); }}>Cancel order</Button>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
