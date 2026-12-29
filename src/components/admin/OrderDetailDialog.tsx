import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { toast } from "sonner";
import { MapPin, Phone, Mail, User, StickyNote, Package, MessageCircle, Truck, Mailbox, Save, XCircle, Undo2 } from "lucide-react";
import { loadStaffNames } from "@/lib/staffNames";
import { useBranchName } from "@/components/admin/BranchFilter";
import { HandOverDialog } from "@/components/admin/documents/HandOverDialog";
import { OrderSourceDialog, sourceLabel } from "@/components/admin/orders/OrderSourcePicker";
import { OrderActions } from "@/components/admin/orders/OrderActions";
import { DeliveryNoteButton, useTellCustomer } from "@/components/admin/orders/TellCustomer";
import { PaymentTag } from "@/components/admin/orders/OrderList";
import { OrderHistory } from "@/components/admin/orders/OrderHistory";
import { ReturnDialog } from "@/components/admin/orders/ReturnDialog";
import { OrderSteps } from "@/components/orders/OrderSteps";
import { customerName as nameOf, customerPhone, withAccounts } from "@/lib/orderCustomer";
import { messageStage } from "@/lib/orderMessages";
import { isPickup, loadOrderEvents, moveOrder, stageOf } from "@/lib/orders";
import { canReturn, loadReturnInfo } from "@/lib/returns";
import { useAuth } from "@/contexts/AuthContext";
import { loadSalePayments, methodLabel, paymentsLabel, type SalePayment } from "@/lib/pos";
import { CancellationDialog } from "@/components/admin/CancellationDialog";

interface OrderDetailDialogProps {
  orderId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOrderChanged?: () => void;
}

export function OrderDetailDialog({ orderId, open, onOpenChange, onOrderChanged }: OrderDetailDialogProps) {
  const [order, setOrder] = useState<any>(null);
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [staffNames, setStaffNames] = useState<Record<string, string>>({});
  const branchName = useBranchName();
  const [reload, setReload] = useState(0);
  const tell = useTellCustomer();
  const { isAdmin } = useAuth();
  const [handing, setHanding] = useState(false);
  const [returning, setReturning] = useState(false);
  const returns = useQuery({ queryKey: ["order-return-info", orderId, reload], enabled: open && !!orderId && isAdmin, queryFn: () => loadReturnInfo(orderId!) });
  const [editSource, setEditSource] = useState(false);
  const [showCancel, setShowCancel] = useState(false);
  const [referrer, setReferrer] = useState<{ user_id: string; full_name: string | null } | null>(null);
  const [salePayments, setSalePayments] = useState<SalePayment[] | null>(null);
  const events = useQuery({ queryKey: ["order-events", orderId, reload], enabled: open && !!orderId, queryFn: () => loadOrderEvents(orderId!) });

  useEffect(() => {
    if (!orderId || !open) return;
    setLoading(true);

    Promise.all([
      supabase.from("orders").select("*, credit_payments(*)").eq("id", orderId).single(),
      supabase.from("order_items").select("*, product:products(name, images, sku), variant:product_variants(variant_name, sku, attributes)").eq("order_id", orderId),
    ]).then(async ([orderRes, itemsRes]) => {
      setOrder(orderRes.data && (await withAccounts([orderRes.data]).catch(() => [orderRes.data]))[0]);
      const rid = (orderRes.data as any)?.referrer_id;
      if (rid) {
        const { data: rp } = await supabase.from("profiles").select("user_id, full_name").eq("user_id", rid).maybeSingle();
        setReferrer(rp ?? null);
      } else setReferrer(null);
      setItems(itemsRes.data || []);
      setLoading(false);
    });
    loadStaffNames().then(setStaffNames);
    let current = true;
    setSalePayments(null);
    loadSalePayments(orderId).then((payments) => { if (current) setSalePayments(payments); });
    return () => { current = false; };
  }, [orderId, open, reload]);

  const formatRWF = (n: number) =>
    new Intl.NumberFormat("en-RW", { style: "currency", currency: "RWF", minimumFractionDigits: 0 }).format(n);

  if (!open) return null;

  const customerName = order ? nameOf(order) : "";
  const phone = order && customerPhone(order);
  const stage = order && stageOf(order);
  const changed = () => { setReload((r) => r + 1); onOrderChanged?.(); };
  const notSent = async () => {
    try {
      await moveOrder(order, "shipped", "processing");
    } catch (e) {
      toast.error((e as Error).message);
    }
    changed();
  };
  const isGuest = !order?.customer_id;
  const vatOnTop = !!order && Number(order.total) === Number(order.subtotal) - Number(order.discount_amount) + Number(order.delivery_fee) + Number(order.tax_amount);
  const goodsLeft = order && order.status !== "cancelled" ? items.filter((i) => i.to_give > 0).map((i) => ({ id: i.id, to_give: i.to_give, name: [i.product?.name ?? "Deleted product", i.variant?.variant_name].filter(Boolean).join(", ") })) : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-serif text-xl">
            Order #{order?.order_number}
          </DialogTitle>
        </DialogHeader>

        {loading ? (
          <p className="text-center py-8 text-muted-foreground">Loading...</p>
        ) : order ? (
          <div className="space-y-6">
            {/* Status Row */}
            <div className="flex flex-wrap gap-2">
              <PaymentTag order={order} />
              <Badge variant="secondary">{order.channel === "online" ? "Online" : "Shop sale"}</Badge>
              {order.payment_method && (
                <Badge variant="secondary">{salePayments ? paymentsLabel(salePayments) : methodLabel(order.payment_method)}</Badge>
              )}
              {salePayments?.find((p) => p.reference) && (
                <Badge variant="outline">Ref {salePayments.find((p) => p.reference)?.reference}</Badge>
              )}
              {order.channel === "online" && order.delivery_method && (
                <Badge variant="outline" className="capitalize gap-1">
                  {order.delivery_method === "pickup" ? <MapPin className="h-3 w-3" /> : <Truck className="h-3 w-3" />}
                  {order.delivery_method === "pickup" ? "Store pickup" : "Delivery"}
                </Badge>
              )}
            </div>

            {order.channel === "online" && stage !== "cancelled" && <OrderSteps status={order.status} confirmed={order.payment_approved} pickup={isPickup(order)} />}
            {["check", "send", "way"].includes(stage) && (
              <div className="flex flex-wrap items-center justify-end gap-3">
                {order.status === "shipped" && order.payment_approved && (
                  <button type="button" className="text-sm underline underline-offset-4" onClick={() => void notSent()}>Not sent after all</button>
                )}
                <OrderActions order={order} onChanged={changed} />
              </div>
            )}

            {/* Customer Info */}
            <div>
              <h3 className="text-sm font-medium text-muted-foreground mb-2">Customer</h3>
              <div className="space-y-1.5 text-sm">
                <div className="flex items-center gap-2">
                  <User className="h-4 w-4 text-muted-foreground" />
                  <span>{customerName}</span>
                  {isGuest && <Badge variant="outline" className="text-xs">Guest</Badge>}
                </div>
                {phone && (
                  <div className="flex items-center gap-2">
                    <Phone className="h-4 w-4 text-muted-foreground" />
                    <a className="hover:underline" href={`tel:${phone.replace(/[^\d+]/g, "")}`}>{phone}</a>
                  </div>
                )}
                {order.account && order.guest_name && (order.account.full_name !== order.guest_name || order.account.phone !== order.guest_phone) && (
                  <p className="pl-6 text-xs text-muted-foreground">
                    Ordered from the account of {[order.account.full_name, order.account.phone].filter(Boolean).join(", ") || "a customer without a name"}
                  </p>
                )}
                {order.guest_email && (
                  <div className="flex items-center gap-2">
                    <Mail className="h-4 w-4 text-muted-foreground" />
                    <span>{order.guest_email}</span>
                  </div>
                )}
                {order.served_by && (
                  <div className="flex items-center gap-2">
                    <User className="h-4 w-4 text-muted-foreground" />
                    <span>Served by {staffNames[order.served_by] || "Staff"}</span>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <MessageCircle className="h-4 w-4 text-muted-foreground" />
                  <span>Source: <strong>{sourceLabel(order.order_source)}</strong>
                    {order.order_source === "referral" && referrer && <> — referred by {referrer.full_name || "Customer"}{order.referral_points_awarded > 0 && ` (+${order.referral_points_awarded} pts)`}</>}
                  </span>
                  <Button size="sm" variant="outline" className="h-7" onClick={() => setEditSource(true)}>Edit source</Button>
                </div>
                {order.location_id && (
                  <div className="flex items-center gap-2">
                    <MapPin className="h-4 w-4 text-muted-foreground" />
                    <span>{order.channel === "online" ? "Fulfilled by" : "Branch"}: {branchName(order.location_id)}</span>
                  </div>
                )}
              </div>
            </div>

            <Separator />

            {/* Shipping Info */}
            {order.delivery_method === "pickup" ? (
              <>
                <div>
                  <h3 className="text-sm font-medium text-muted-foreground mb-2">Fulfilment</h3>
                  <div className="flex items-start gap-2 text-sm">
                    <MapPin className="h-4 w-4 text-muted-foreground mt-0.5" />
                    <p>Customer will pick up at the store</p>
                  </div>
                </div>
                <Separator />
              </>
            ) : (order.shipping_address || order.shipping_city) && (
              <>
                <div>
                  <h3 className="text-sm font-medium text-muted-foreground mb-2">Shipping Address</h3>
                  <div className="flex items-start gap-2 text-sm">
                    <MapPin className="h-4 w-4 text-muted-foreground mt-0.5" />
                    <div>
                      {order.shipping_address && <p>{order.shipping_address}</p>}
                      {order.shipping_city && <p>{order.shipping_city}</p>}
                      {order.delivery_by && <p className="mt-1 text-muted-foreground">Brought by {order.delivery_by}</p>}
                      {order.delivery_expected && <p className="text-muted-foreground">Expected: {order.delivery_expected}</p>}
                    </div>
                  </div>
                </div>
                <Separator />
              </>
            )}

            {/* Customer preferences */}
            {(order.marketing_opt_in || order.save_info) && (
              <>
                <div>
                  <h3 className="text-sm font-medium text-muted-foreground mb-2">Customer Preferences</h3>
                  <div className="space-y-1.5 text-sm">
                    {order.marketing_opt_in && (
                      <div className="flex items-center gap-2">
                        <Mailbox className="h-4 w-4 text-muted-foreground" />
                        <span>Opted in to news & offers</span>
                      </div>
                    )}
                    {order.save_info && (
                      <div className="flex items-center gap-2">
                        <Save className="h-4 w-4 text-muted-foreground" />
                        <span>Asked to save info for next time</span>
                      </div>
                    )}
                  </div>
                </div>
                <Separator />
              </>
            )}

            {/* Notes */}
            {order.notes && (
              <>
                <div>
                  <h3 className="text-sm font-medium text-muted-foreground mb-2">Order Notes</h3>
                  <div className="flex items-start gap-2 text-sm">
                    <StickyNote className="h-4 w-4 text-muted-foreground mt-0.5" />
                    <p className="whitespace-pre-wrap text-sm">{order.notes}</p>
                  </div>
                </div>
                <Separator />
              </>
            )}

            {order.status === "cancelled" && (
              <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm">
                <h3 className="font-medium text-destructive">Cancellation</h3>
                <p className="mt-1 whitespace-pre-wrap">{order.cancellation_reason || "No reason recorded"}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {order.cancelled_by ? `By ${staffNames[order.cancelled_by] || "Staff"} · ` : ""}
                  {order.cancelled_at ? new Date(order.cancelled_at).toLocaleString() : "Date not recorded"}
                  {order.stock_restored_at ? " · Stock returned" : ""}
                </p>
              </div>
            )}

            {/* Items */}
            <div>
              <h3 className="text-sm font-medium text-muted-foreground mb-3">Items</h3>
              <div className="space-y-3">
                {items.map((item) => {
                  const attrs = item.variant?.attributes as Record<string, string> | null | undefined;
                  const attrParts = attrs ? Object.entries(attrs).map(([k, v]) => `${k}: ${v}`) : [];
                  const variantLabel = item.variant?.variant_name || attrParts.join(" • ");
                  return (
                    <div key={item.id} className="flex items-start justify-between text-sm">
                      <div className="flex items-start gap-3">
                        <Package className="h-4 w-4 text-muted-foreground mt-0.5" />
                        <div>
                          <p className="font-medium">{item.product?.name || "Unknown Product"}</p>
                          {variantLabel && (
                            <p className="text-xs text-foreground/80">{variantLabel}</p>
                          )}
                          {item.variant?.sku && (
                            <p className="text-[11px] text-muted-foreground font-mono">SKU: {item.variant.sku}</p>
                          )}
                          <p className="text-xs text-muted-foreground">
                            {item.to_give > 0 && <span className="font-medium text-amber-800">{item.to_give} still to hand over. </span>}{item.quantity > 0 ? <>{formatRWF(item.unit_price)} × {item.quantity}</> : "Came back, a part of the price was kept"}
                          </p>
                        </div>
                      </div>
                      <span className="font-medium">{formatRWF(item.total)}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <Separator />

            {/* Totals */}
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Subtotal</span>
                <span>{formatRWF(order.subtotal)}</span>
              </div>
              {order.tax_amount > 0 && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{vatOnTop ? "VAT" : "VAT, already in the total"}</span>
                  <span>{formatRWF(order.tax_amount)}</span>
                </div>
              )}
              {order.delivery_fee > 0 && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Delivery</span>
                  <span>{formatRWF(order.delivery_fee)}</span>
                </div>
              )}
              {order.discount_amount > 0 && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{order.channel === "online" ? "eGift Card" : "Discount"}</span>
                  <span>-{formatRWF(order.discount_amount)}</span>
                </div>
              )}
              <Separator />
              <div className="flex justify-between font-medium text-base">
                <span>Total</span>
                <span className="tabular-nums">{formatRWF(order.total)}</span>
              </div>
            </div>

            <OrderHistory order={order} events={events.data ?? []} names={staffNames} branch={branchName(order.location_id)} onChanged={changed} />
            {events.isError && (
              <p role="alert" className="text-sm text-destructive">
                Some steps could not be loaded. <button type="button" className="underline" onClick={() => void events.refetch()}>Try again</button>
              </p>
            )}

            {goodsLeft.length > 0 && <Button className="w-full" onClick={() => setHanding(true)}>Hand over goods</Button>}
            {isAdmin && canReturn(order) && returns.data && items.some((i) => i.quantity > 0) && (
              <Button variant="outline" className="w-full gap-2" onClick={() => setReturning(true)}>
                <Undo2 className="h-4 w-4" /> Take goods back
              </Button>
            )}
            {order.status !== "cancelled" && order.payment_status !== "refunded" && (
              <Button variant="destructive" className="w-full gap-2" onClick={() => setShowCancel(true)}>
                <XCircle className="h-4 w-4" />
                Cancel order &amp; linked receipts
              </Button>
            )}

            {order.channel === "online" && (
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button variant="outline" className="w-full gap-2" onClick={() => void tell(order.id, messageStage(order))}>
                  <MessageCircle className="h-4 w-4" /> Write to the customer
                </Button>
                {stage !== "cancelled" && !isPickup(order) && <DeliveryNoteButton orderId={order.id} />}
              </div>
            )}
          </div>
        ) : null}
      </DialogContent>
      <OrderSourceDialog
        open={editSource}
        onOpenChange={setEditSource}
        orderId={order?.id ?? null}
        orderTotal={Number(order?.total ?? 0)}
        customerId={order?.customer_id}
        initialSource={order?.order_source}
        initialReferrer={referrer}
        onSaved={() => {
          setReload((r) => r + 1);
          onOrderChanged?.();
        }}
      />
      {handing && order && <HandOverDialog order={order} goods={goodsLeft} onClose={() => setHanding(false)} onSaved={() => { setHanding(false); changed(); }} />}
      {returning && order && returns.data && (
        <ReturnDialog order={order} card={returns.data.card} branch={order.location_id ? branchName(order.location_id) : "the main branch"}
          items={items.map((i) => ({ id: i.id, to_give: i.to_give ?? 0, quantity: i.quantity, total: Number(i.total), name: [i.product?.name ?? "Deleted product", i.variant?.variant_name].filter(Boolean).join(", ") }))}
          onClose={() => setReturning(false)} onChanged={changed} />
      )}
      <CancellationDialog
        target={showCancel && order ? {
          orderId: order.id,
          reference: `Order #${order.order_number}`,
          order,
        } : null}
        onOpenChange={setShowCancel}
        onCancelled={() => {
          setShowCancel(false);
          // Not emailed by itself, and without the reason: that was written for the shop.
          if (order.channel === "online") void tell(order.id, "cancelled");
          setReload((r) => r + 1);
          onOrderChanged?.();
        }}
      />
    </Dialog>
  );
}
