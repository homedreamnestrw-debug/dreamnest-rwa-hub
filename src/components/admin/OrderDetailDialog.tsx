import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { MapPin, Phone, Mail, User, StickyNote, Package, MessageCircle, Truck, Mailbox, Save, XCircle } from "lucide-react";
import { loadStaffNames } from "@/lib/staffNames";
import { useBranchName } from "@/components/admin/BranchFilter";
import { OrderSourceDialog, sourceLabel } from "@/components/admin/orders/OrderSourcePicker";
import { loadSalePayments, paymentsLabel, type SalePayment } from "@/lib/pos";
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
  const [editSource, setEditSource] = useState(false);
  const [showCancel, setShowCancel] = useState(false);
  const [referrer, setReferrer] = useState<{ user_id: string; full_name: string | null } | null>(null);
  const [reload, setReload] = useState(0);
  const [salePayments, setSalePayments] = useState<SalePayment[] | null>(null);

  useEffect(() => {
    if (!orderId || !open) return;
    setLoading(true);

    Promise.all([
      supabase.from("orders").select("*").eq("id", orderId).single(),
      supabase.from("order_items").select("*, product:products(name, images, sku), variant:product_variants(variant_name, sku, attributes)").eq("order_id", orderId),
    ]).then(async ([orderRes, itemsRes]) => {
      setOrder(orderRes.data);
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

  const customerName = order?.guest_name || "Registered Customer";
  const isGuest = !order?.customer_id;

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
              <Badge variant="outline" className="capitalize">{order.status}</Badge>
              <Badge variant="outline" className="capitalize">{order.payment_status}</Badge>
              <Badge variant="secondary" className="capitalize">{order.channel}</Badge>
              {order.payment_method && (
                <Badge variant="secondary" className="capitalize">{salePayments ? paymentsLabel(salePayments) : order.payment_method.replace("_", " ")}</Badge>
              )}
              {salePayments?.find((p) => p.reference) && (
                <Badge variant="outline">Ref {salePayments.find((p) => p.reference)?.reference}</Badge>
              )}
              {order.delivery_method && (
                <Badge variant="outline" className="capitalize gap-1">
                  {order.delivery_method === "pickup" ? <MapPin className="h-3 w-3" /> : <Truck className="h-3 w-3" />}
                  {order.delivery_method === "pickup" ? "Store Pickup" : "Ship"}
                </Badge>
              )}
            </div>

            {/* Customer Info */}
            <div>
              <h3 className="text-sm font-medium text-muted-foreground mb-2">Customer</h3>
              <div className="space-y-1.5 text-sm">
                <div className="flex items-center gap-2">
                  <User className="h-4 w-4 text-muted-foreground" />
                  <span>{customerName}</span>
                  {isGuest && <Badge variant="outline" className="text-xs">Guest</Badge>}
                </div>
                {order.guest_phone && (
                  <div className="flex items-center gap-2">
                    <Phone className="h-4 w-4 text-muted-foreground" />
                    <span>{order.guest_phone}</span>
                  </div>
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
                            {formatRWF(item.unit_price)} × {item.quantity}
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
                  <span className="text-muted-foreground">Tax</span>
                  <span>{formatRWF(order.tax_amount)}</span>
                </div>
              )}
              {order.discount_amount > 0 && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Discount</span>
                  <span>-{formatRWF(order.discount_amount)}</span>
                </div>
              )}
              <Separator />
              <div className="flex justify-between font-medium text-base">
                <span>Total</span>
                <span className="tabular-nums">{formatRWF(order.total)}</span>
              </div>
            </div>

            {/* Date */}
            <p className="text-xs text-muted-foreground">
              Created: {new Date(order.created_at).toLocaleString()}
            </p>

            {order.status !== "cancelled" && (
              <Button variant="destructive" className="w-full gap-2" onClick={() => setShowCancel(true)}>
                <XCircle className="h-4 w-4" />
                Cancel order &amp; linked receipts
              </Button>
            )}

            {/* WhatsApp Button */}
            {order.guest_phone && (() => {
              const phone = order.guest_phone.replace(/[^0-9+]/g, "").replace(/^\+/, "");
              const itemsSummary = items.map((i) => {
                const attrs = i.variant?.attributes as Record<string, string> | null | undefined;
                const variantLabel = i.variant?.variant_name || (attrs ? Object.entries(attrs).map(([k, v]) => `${k}: ${v}`).join(", ") : "");
                return `• ${i.product?.name || "Item"}${variantLabel ? ` (${variantLabel})` : ""} ×${i.quantity}`;
              }).join("\n");
              const msg = `Hello ${customerName},\n\nThank you for your order #${order.order_number} from DreamNest! 🛏️\n\n${itemsSummary}\n\nTotal: ${formatRWF(order.total)}\n\nWe'll update you once your order is confirmed. Feel free to reach out if you have any questions!`;
              const url = `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
              return (
                <Button variant="outline" className="w-full gap-2" asChild>
                  <a href={url} target="_blank" rel="noopener noreferrer">
                    <MessageCircle className="h-4 w-4" />
                    Send WhatsApp Confirmation
                  </a>
                </Button>
              );
            })()}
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
      <CancellationDialog
        target={showCancel && order ? {
          orderId: order.id,
          reference: `Order #${order.order_number}`,
          order,
        } : null}
        onOpenChange={setShowCancel}
        onCancelled={() => {
          setShowCancel(false);
          setReload((r) => r + 1);
          onOrderChanged?.();
        }}
      />
    </Dialog>
  );
}
