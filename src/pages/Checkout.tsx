import { escapeHtml } from "@/lib/escapeHtml";
import { formatRwfPrice } from "@/lib/money";
import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { usePublicSettings } from "@/hooks/usePublicSettings";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useCart } from "@/hooks/useCart";
import { PublicLayout } from "@/components/layout/PublicLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Separator } from "@/components/ui/separator";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import { AlertTriangle, Loader2, Smartphone, Banknote, Gift, X, Package, MapPin, Truck, User as UserIcon, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { Database } from "@/integrations/supabase/types";
import { useShopDetails } from "@/hooks/useShopDetails";
import { useShopEnabled } from "@/hooks/useShopEnabled";
import { ComingSoon } from "@/components/layout/ComingSoon";
import { FeaturedProducts } from "@/components/product/FeaturedProducts";
import { PayCodeInstructions } from "@/components/storefront/PayCodeInstructions";
import { CheckoutSection } from "@/components/storefront/CheckoutSection";
import { useCartAvailability } from "@/hooks/useCartAvailability";
import { cartSubtotal, hasProblem, lineProblem, mustRemove, productIdOf } from "@/lib/cartAvailability";
import { usePayDetails } from "@/hooks/usePayDetails";
import { deliveryFeeFor, leftForFreeDelivery } from "@/lib/delivery";
import { cn } from "@/lib/utils";

type PaymentMethod = Database["public"]["Enums"]["payment_method"];

type DetailField = "full_name" | "phone" | "email" | "shipping_address" | "shipping_city";

export default function Checkout() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { cartItems, isLoading, clearCart, removeItem, updateQuantity } = useCart();
  // The saved cart can be days old: compare every line with the shop as it is now.
  const { lines, isChecking, recheck } = useCartAvailability(cartItems);
  const { shopEnabled, isLoading: shopLoading } = useShopEnabled();
  const shop = useShopDetails();
  const [submitting, setSubmitting] = useState(false);
  // Every section starts closed; a missing detail opens the one it belongs to.
  const [openSections, setOpenSections] = useState<string[]>([]);
  const [errors, setErrors] = useState<Partial<Record<DetailField, string>>>({});
  const [focusField, setFocusField] = useState<DetailField | null>(null);
  // Emptying the cart after a successful order must not bounce the shopper to /cart.
  const orderPlaced = useRef(false);
  const [voucherCode, setVoucherCode] = useState("");
  const [voucherData, setVoucherData] = useState<{ id: string; code: string; balance: number; expires_at: string } | null>(null);
  const [voucherLoading, setVoucherLoading] = useState(false);

  const [form, setForm] = useState({
    full_name: "",
    email: "",
    phone: "",
    shipping_address: "",
    shipping_city: "Kigali",
    notes: "",
    payment_method: "mtn_momo" as PaymentMethod,
    delivery_method: "ship" as "ship" | "pickup",
    marketing_opt_in: true,
    save_info: true,
  });

  const { data: profile } = useQuery({
    queryKey: ["checkout-profile", user?.id],
    queryFn: async () => {
      const { data } = await supabase
        .from("profiles")
        .select("full_name, phone, shipping_address, city")
        .eq("user_id", user!.id)
        .maybeSingle();
      return data;
    },
    enabled: !!user,
  });

  // Pre-fill from the profile, never over something the shopper already typed.
  useEffect(() => {
    if (!user) return;
    setForm((prev) => ({
      ...prev,
      email: prev.email || user.email || "",
      full_name: prev.full_name || profile?.full_name || "",
      phone: prev.phone || profile?.phone || "",
      shipping_address: prev.shipping_address || profile?.shipping_address || "",
      shipping_city: prev.shipping_city && prev.shipping_city !== "Kigali" ? prev.shipping_city : profile?.city || "Kigali",
    }));
  }, [user, profile]);

  useEffect(() => {
    if (!focusField) return;
    document.getElementById(focusField)?.focus();
    setFocusField(null);
  }, [focusField]);

  const { data: settings } = usePublicSettings();
  const { pay } = usePayDetails();

  if (!shopLoading && !shopEnabled) return <ComingSoon />;

  const subtotal = cartSubtotal(lines);
  // Shown as an estimate only: place_online_order re-prices everything on the server.
  const deliveryFee = form.delivery_method === "ship" ? deliveryFeeFor(subtotal, settings) : 0;
  const leftForFree = form.delivery_method === "ship" ? leftForFreeDelivery(subtotal, settings) : null;
  const earnedFree = form.delivery_method === "ship" && deliveryFee === 0 && Number(settings?.delivery_fee ?? 0) > 0;
  const voucherDiscount = voucherData ? Math.min(voucherData.balance, subtotal + deliveryFee) : 0;
  const total = subtotal + deliveryFee - voucherDiscount;
  const isFullyPaidByVoucher = voucherDiscount > 0 && total <= 0;

  const problemLines = lines.filter(hasProblem);
  const removableLines = lines.filter(mustRemove);

  const setField = (field: DetailField, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  const findErrors = () => {
    const found: Partial<Record<DetailField, string>> = {};
    if (!form.full_name.trim()) found.full_name = "Enter your full name";
    if (!form.phone.trim()) found.phone = "Enter your phone number";
    if (!user && !/^\S+@\S+\.\S+$/.test(form.email.trim())) found.email = "Enter a valid email address";
    if (form.delivery_method === "ship") {
      if (!form.shipping_address.trim()) found.shipping_address = "Enter your shipping address";
      if (!form.shipping_city.trim()) found.shipping_city = "Enter your city";
    }
    return found;
  };

  const removeUnavailable = async () => {
    for (const line of removableLines) await removeItem(line.item.id);
    toast.success(removableLines.length === 1 ? "Item removed" : "Items removed");
  };

  const applyVoucher = async () => {
    if (!voucherCode.trim()) return;
    setVoucherLoading(true);
    try {
      const { data, error } = await supabase.rpc("validate_voucher", { voucher_code: voucherCode.trim() });
      if (error) throw error;
      if (!data || data.length === 0) {
        toast.error("Invalid, expired, or already used eGift card code");
        return;
      }
      setVoucherData(data[0] as any);
      toast.success(`eGift card applied! Balance: ${formatPrice(data[0].balance)}`);
    } catch {
      toast.error("Could not check eGift card code");
    } finally {
      setVoucherLoading(false);
    }
  };

  const removeVoucher = () => {
    setVoucherData(null);
    setVoucherCode("");
  };

  const formatPrice = (price: number) =>
    formatRwfPrice(price);

  const paymentMethods: { value: PaymentMethod; label: string; icon: React.ReactNode }[] = [
    { value: "mtn_momo", label: "Mobile Money (MTN MoMo or Airtel Money)", icon: <Smartphone className="h-4 w-4" /> },
    { value: "cash", label: "Cash on Delivery (COD)", icon: <Banknote className="h-4 w-4" /> },
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cartItems.length === 0) return;

    if (isChecking) return;
    if (problemLines.length > 0) {
      toast.error("Some items can't be ordered. Please remove or adjust them first.");
      return;
    }

    const found = findErrors();
    setErrors(found);
    const firstMissing = (Object.keys(found) as DetailField[])[0];
    if (firstMissing) {
      setOpenSections((open) => (open.includes("details") ? open : [...open, "details"]));
      setFocusField(firstMissing);
      toast.error(found[firstMissing]);
      return;
    }

    setSubmitting(true);
    try {
      // The server prices every item, checks product and variant stock, applies the
      // delivery fee and voucher, and saves the order atomically. The client sends
      // only what the shopper chose.
      const { data: placed, error: placeError } = await supabase.rpc("place_online_order", {
        p_order: {
          payment_method: form.payment_method,
          delivery_method: form.delivery_method,
          shipping_address: form.shipping_address,
          shipping_city: form.shipping_city,
          notes: form.notes,
          marketing_opt_in: form.marketing_opt_in,
          save_info: form.save_info,
          guest_name: form.full_name,
          guest_email: form.email,
          guest_phone: form.phone,
        },
        p_items: cartItems.map((item) => ({
          product_id: productIdOf(item),
          variant_id: item.variant_id,
          quantity: item.quantity,
        })),
        p_voucher_code: voucherData && voucherDiscount > 0 ? voucherData.code : undefined,
      });
      if (placeError) throw placeError;
      const order = Array.isArray(placed) ? placed[0] : placed;
      if (!order) throw new Error("Order creation failed");

      if (user && form.save_info) {
        await supabase
          .from("profiles")
          .update({
            full_name: form.full_name,
            phone: form.phone,
            shipping_address: form.shipping_address,
            city: form.shipping_city,
          })
          .eq("user_id", user.id);
      }

      // Newsletter opt-in
      const optInEmail = (user ? user.email : form.email) || "";
      if (form.marketing_opt_in && optInEmail) {
        await supabase.from("newsletter_subscribers").insert({ email: optInEmail }).then(() => {}, () => {});
      }

      orderPlaced.current = true;
      await clearCart();

      // Build item summary for emails
      const itemsList = lines
        .map(({ item, unitPrice }) => `${escapeHtml(item.product?.name)}${item.variant?.variant_name ? ` (${escapeHtml(item.variant.variant_name)})` : ""} × ${item.quantity} — ${formatPrice(unitPrice * item.quantity)}`)
        .join("<br/>");

      const customerEmail = user ? (user.email || form.email) : form.email;
      const customerName = form.full_name;
      const orderNum = order.order_number;
      const paymentLabel = (order.payment_method || "").replace("_", " ");

      // Send email notifications only for authenticated users
      if (user) {
        supabase.functions.invoke("notify-customer", {
          body: {
            to: shop.email,
            subject: `New Online Order #${orderNum} — ${formatPrice(order.total)}`,
            html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px">
              <h2 style="color:#5c4033">🛒 New Online Order #${orderNum}</h2>
              <p><strong>Customer:</strong> ${escapeHtml(customerName)}</p>
              <p><strong>Phone:</strong> ${escapeHtml(form.phone)}</p>
              ${customerEmail ? `<p><strong>Email:</strong> ${escapeHtml(customerEmail)}</p>` : ""}
              <p><strong>Shipping:</strong> ${form.delivery_method === "pickup" ? "Store Pickup" : `${escapeHtml(form.shipping_address)}, ${escapeHtml(form.shipping_city)}`}</p>
              <p><strong>Delivery:</strong> ${form.delivery_method === "pickup" ? "Pickup at store" : "Ship to address"}</p>
              <p><strong>Payment:</strong> ${escapeHtml(paymentLabel)}</p>
              <p><strong>Marketing opt-in:</strong> ${form.marketing_opt_in ? "Yes" : "No"}</p>
              ${form.notes ? `<p><strong>Notes:</strong> ${escapeHtml(form.notes)}</p>` : ""}
              <hr style="border:none;border-top:1px solid #eee;margin:16px 0"/>
              <p style="font-size:14px">${itemsList}</p>
              <hr style="border:none;border-top:1px solid #eee;margin:16px 0"/>
              <p><strong>Subtotal (VAT incl.):</strong> ${formatPrice(order.subtotal)}</p>
              ${order.delivery_fee > 0 ? `<p><strong>Delivery:</strong> ${formatPrice(order.delivery_fee)}</p>` : ""}
              ${order.discount_amount > 0 ? `<p><strong>eGift card:</strong> -${formatPrice(order.discount_amount)}</p>` : ""}
              <p style="font-size:18px"><strong>Total: ${formatPrice(order.total)}</strong></p>
              <p style="color:#999;font-size:12px;margin-top:24px">This order requires payment approval before processing.</p>
            </div>`,
          },
        });

        if (customerEmail) {
          supabase.functions.invoke("notify-customer", {
            body: {
              to: customerEmail,
              subject: `Order Received — #${orderNum} — DreamNest`,
              html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px">
                <h2 style="color:#5c4033">Thank You for Your Order! 🎉</h2>
                <p>Dear ${escapeHtml(customerName)},</p>
                <p>We've received your order <strong>#${orderNum}</strong> and it's being reviewed. You'll receive another email once your payment is confirmed.</p>
                <hr style="border:none;border-top:1px solid #eee;margin:16px 0"/>
                <p style="font-size:14px"><strong>Items:</strong></p>
                <p style="font-size:14px">${itemsList}</p>
                <hr style="border:none;border-top:1px solid #eee;margin:16px 0"/>
                <p><strong>Total: ${formatPrice(order.total)}</strong></p>
                <p><strong>Payment:</strong> ${escapeHtml(paymentLabel)}</p>
                <p><strong>${form.delivery_method === "pickup" ? "Pickup" : "Delivery to"}:</strong> ${form.delivery_method === "pickup" ? "At our store" : `${escapeHtml(form.shipping_address)}, ${escapeHtml(form.shipping_city)}`}</p>
                <p style="margin-top:24px">If you have any questions, feel free to reply to this email or contact us at <strong>${escapeHtml(shop.phone)}</strong>.</p>
                <p style="color:#999;font-size:12px;margin-top:32px">DreamNest — Premium Bedding & Home Decor</p>
              </div>`,
            },
          });
        }
      }

      navigate(`/order-confirmation/${order.order_number}`, {
        replace: true,
        state: { paymentMethod: order.payment_method, total: order.total },
      });
    } catch (err: any) {
      toast.error(err.message || "Failed to place order");
      // The server may have refused an item that changed a moment ago.
      recheck();
    } finally {
      setSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <PublicLayout>
        <div className="container mx-auto px-4 py-20 text-center">
          <Loader2 className="h-8 w-8 animate-spin mx-auto text-muted-foreground" />
        </div>
      </PublicLayout>
    );
  }

  if (cartItems.length === 0) {
    return orderPlaced.current ? null : <Navigate to="/cart" replace />;
  }

  const isShip = form.delivery_method === "ship";
  const detailsDone = Object.keys(findErrors()).length === 0;
  const hasErrors = Object.values(errors).some(Boolean);
  const detailsSummary = detailsDone
    ? [form.full_name, form.phone, isShip && `${form.shipping_address}, ${form.shipping_city}`].filter(Boolean).join(" · ")
    : `Add your name, phone${user ? "" : ", email"}${isShip ? " and delivery address" : ""}`;

  const renderField = (field: DetailField, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div className="space-y-2">
      <Label htmlFor={field}>{label} *</Label>
      <Input
        id={field}
        value={form[field]}
        onChange={(e) => setField(field, e.target.value)}
        aria-required
        aria-invalid={!!errors[field]}
        aria-describedby={errors[field] ? `${field}-error` : undefined}
        className={cn(errors[field] && "border-destructive")}
        {...props}
      />
      {errors[field] && <p id={`${field}-error`} className="text-xs text-destructive">{errors[field]}</p>}
    </div>
  );

  return (
    <PublicLayout>
      <div className="container mx-auto px-4 py-8 sm:py-10">
        <h1 className="mb-1 font-serif text-3xl">Checkout</h1>
        <p className="mb-6 text-sm text-muted-foreground sm:mb-8">Tap a section to open or change it.</p>

        <form onSubmit={handleSubmit} noValidate>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 lg:gap-10">
            <div className="space-y-4 lg:col-span-2">
              {problemLines.length > 0 && (
                <div role="alert" className="rounded-lg border border-destructive/50 bg-destructive/5 p-4 sm:p-5">
                  <p className="flex items-center gap-2 font-medium text-destructive">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    {problemLines.length === 1 ? "One item needs your attention" : `${problemLines.length} items need your attention`}
                  </p>
                  <ul className="mt-3 space-y-3 text-sm">
                    {problemLines.map((line) => (
                      <li key={line.item.id} className="flex items-center justify-between gap-3">
                        <span className="min-w-0">
                          <span className="font-medium">{line.item.product?.name ?? "An item in your cart"}</span>
                          {line.item.variant?.variant_name && <span className="text-muted-foreground"> ({line.item.variant.variant_name})</span>}
                          <span className="block text-muted-foreground">{lineProblem(line)}</span>
                        </span>
                        {line.status === "too_many" && (
                          <Button type="button" variant="outline" size="sm" onClick={() => updateQuantity(line.item.id, line.maxStock, line.maxStock)}>
                            Change to {line.maxStock}
                          </Button>
                        )}
                        {line.status === "needs_option" && line.item.product?.slug && (
                          <Button asChild variant="outline" size="sm">
                            <Link to={`/product/${line.item.product.slug}`}>Choose option</Link>
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                  {removableLines.length > 0 && (
                    <Button type="button" size="sm" className="mt-4" onClick={removeUnavailable}>
                      {removableLines.length === 1 ? "Remove it and continue" : "Remove them and continue"}
                    </Button>
                  )}
                </div>
              )}

              <Accordion type="multiple" value={openSections} onValueChange={setOpenSections} className="space-y-4">
                <CheckoutSection
                  value="delivery"
                  title="Delivery method"
                  icon={Truck}
                  state="done"
                  summary={isShip ? "Ship to your address" : "Pick up at our store"}
                >
                  <div className="grid grid-cols-2 gap-3">
                    {([
                      { value: "ship", label: "Ship", icon: <Package className="h-4 w-4" /> },
                      { value: "pickup", label: "Pickup", icon: <MapPin className="h-4 w-4" /> },
                    ] as const).map((opt) => {
                      const selected = form.delivery_method === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => setForm({ ...form, delivery_method: opt.value })}
                          className={cn(
                            "flex items-center justify-center gap-2 rounded-lg border-2 p-4 text-base transition-colors",
                            selected ? "border-primary bg-primary/5" : "border-border hover:border-primary/50",
                          )}
                        >
                          {opt.icon}
                          <span className="font-medium">{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  {!isShip && (
                    <p className="mt-3 text-sm text-muted-foreground">
                      You'll pick up your order at our DreamNest store. We'll contact you when it's ready.
                    </p>
                  )}
                </CheckoutSection>

                <CheckoutSection
                  value="details"
                  title={isShip ? "Your details and address" : "Your details"}
                  icon={UserIcon}
                  state={hasErrors ? "error" : detailsDone ? "done" : "todo"}
                  summary={detailsSummary}
                >
                  <div className="space-y-4">
                    {!user && (
                      <p className="text-sm text-muted-foreground">
                        No account needed! We'll use this info to process your order.
                      </p>
                    )}
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      {renderField("full_name", "Full Name", { autoComplete: "name" })}
                      {renderField("phone", "Phone", { type: "tel", autoComplete: "tel", placeholder: "+250 7XX XXX XXX" })}
                    </div>
                    {!user && renderField("email", "Email", { type: "email", autoComplete: "email", placeholder: "your@email.com" })}
                    {isShip && (
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-[2fr_1fr]">
                        {renderField("shipping_address", "Shipping Address", { autoComplete: "street-address" })}
                        {renderField("shipping_city", "City", { autoComplete: "address-level2" })}
                      </div>
                    )}
                    <div className="space-y-2">
                      <Label htmlFor="notes">Order Notes (optional)</Label>
                      <Textarea id="notes" placeholder="Special delivery instructions..." value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
                    </div>
                    <div className="space-y-3 pt-1">
                      {isShip && (
                        <div className="flex items-start gap-2">
                          <Checkbox id="save_info" checked={form.save_info} onCheckedChange={(c) => setForm({ ...form, save_info: !!c })} />
                          <Label htmlFor="save_info" className="cursor-pointer text-sm font-normal leading-tight">
                            Save this information for next time
                          </Label>
                        </div>
                      )}
                      <div className="flex items-start gap-2">
                        <Checkbox id="marketing_opt_in" checked={form.marketing_opt_in} onCheckedChange={(c) => setForm({ ...form, marketing_opt_in: !!c })} />
                        <Label htmlFor="marketing_opt_in" className="cursor-pointer text-sm font-normal leading-tight">
                          Email me with news and offers
                        </Label>
                      </div>
                    </div>
                  </div>
                </CheckoutSection>

                <CheckoutSection
                  value="payment"
                  title="Payment method"
                  icon={Wallet}
                  state="done"
                  summary={
                    isFullyPaidByVoucher
                      ? "Paid by eGift Card"
                      : form.payment_method === "cash"
                        ? "Cash on Delivery"
                        : `Mobile Money${pay ? ` · dial ${pay.ussd}` : ""}`
                  }
                >
                  {isFullyPaidByVoucher ? (
                    <div className="flex items-center gap-3 rounded-lg border border-primary bg-primary/5 p-4">
                      <Gift className="h-5 w-5 text-primary" />
                      <div>
                        <span className="font-medium">Paid by eGift Card</span>
                        <p className="text-sm text-muted-foreground">Your eGift card covers the full order amount</p>
                      </div>
                    </div>
                  ) : (
                    <RadioGroup
                      value={form.payment_method}
                      onValueChange={(val) => setForm({ ...form, payment_method: val as PaymentMethod })}
                      className="space-y-1"
                    >
                      {paymentMethods.map((pm) => {
                        const isSelected = form.payment_method === pm.value;
                        return (
                          <div
                            key={pm.value}
                            className={cn(
                              "rounded-lg border transition-colors",
                              isSelected ? "border-primary bg-primary/5" : "border-border hover:border-primary/50",
                            )}
                          >
                            <label className="flex cursor-pointer items-center gap-3 p-4">
                              <RadioGroupItem value={pm.value} />
                              {pm.icon}
                              <span className="font-medium">{pm.label}</span>
                            </label>
                            {isSelected && (
                              <div className="border-t border-primary/15 px-4 py-4">
                                {pm.value === "mtn_momo" ? (
                                  <PayCodeInstructions
                                    amount={formatPrice(total)}
                                    afterPay="Then place your order. We'll confirm it once payment is received."
                                  />
                                ) : (
                                  <p className="text-sm text-muted-foreground">Pay in cash when your order is delivered.</p>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </RadioGroup>
                  )}
                </CheckoutSection>
              </Accordion>
            </div>

            {/* Summary */}
            <div>
              <Card className="lg:sticky lg:top-28">
                <CardHeader className="p-4 pb-3 sm:p-6 sm:pb-4">
                  <CardTitle className="font-serif text-xl">Order Summary</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 p-4 pt-0 sm:p-6 sm:pt-0">
                  <ul className="space-y-3">
                    {lines.map((line) => {
                      const { item, unitPrice } = line;
                      const blocked = mustRemove(line);
                      return (
                        <li key={item.id} className="flex items-center gap-3 text-sm">
                          <div className={cn("h-12 w-12 shrink-0 overflow-hidden rounded-md bg-muted", blocked && "opacity-50")}>
                            {item.product?.images?.[0] && <img src={item.product.images[0]} alt="" className="h-full w-full object-cover" />}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className={cn("font-brand", blocked && "text-muted-foreground line-through")}>
                              {item.product?.name ?? "Unavailable item"}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {item.variant?.variant_name && `${item.variant.variant_name} · `}Qty {item.quantity}
                            </p>
                          </div>
                          {blocked ? (
                            <span className="text-xs text-destructive">Not available</span>
                          ) : (
                            <span className="whitespace-nowrap font-brand">{formatPrice(unitPrice * item.quantity)}</span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  <Separator />
                  {/* eGift card */}
                  {voucherData ? (
                    <div className="flex items-center justify-between rounded-md border border-primary/20 bg-primary/5 p-2">
                      <div className="text-sm">
                        <Gift className="mr-1.5 inline h-3.5 w-3.5" />
                        <span className="font-mono font-bold">{voucherData.code}</span>
                        <Badge variant="secondary" className="ml-2 text-xs">-{formatPrice(voucherDiscount)}</Badge>
                      </div>
                      <Button type="button" variant="ghost" size="sm" onClick={removeVoucher} aria-label="Remove eGift card">
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  ) : (
                    <Accordion type="single" collapsible>
                      <AccordionItem value="egift" className="border-b-0">
                        <AccordionTrigger className="py-0 font-sans text-sm hover:no-underline">
                          <span className="flex items-center gap-1.5">
                            <Gift className="!rotate-0 h-3.5 w-3.5" /> Have an eGift Card?
                          </span>
                        </AccordionTrigger>
                        <AccordionContent className="flex gap-2 px-1 pb-1 pt-3">
                          <Input
                            aria-label="eGift card code"
                            placeholder="Enter eGift card code"
                            value={voucherCode}
                            onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                            onKeyDown={(e) => {
                              // Enter applies the code; it must not place the order.
                              if (e.key !== "Enter") return;
                              e.preventDefault();
                              applyVoucher();
                            }}
                            className="text-sm"
                          />
                          <Button type="button" variant="outline" className="h-10" onClick={applyVoucher} disabled={voucherLoading}>
                            {voucherLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Apply"}
                          </Button>
                        </AccordionContent>
                      </AccordionItem>
                    </Accordion>
                  )}
                  <Separator />
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span className="font-brand">{formatPrice(subtotal)}</span></div>
                    {isShip && deliveryFee > 0 && (
                      <div className="flex justify-between"><span className="text-muted-foreground">Delivery</span><span className="font-brand">{formatPrice(deliveryFee)}</span></div>
                    )}
                    {earnedFree && (
                      <div className="flex justify-between"><span className="text-muted-foreground">Delivery</span><span className="font-brand">Free</span></div>
                    )}
                    {leftForFree !== null && <p className="text-xs text-muted-foreground">Add {formatPrice(leftForFree)} more for free delivery.</p>}
                    {voucherDiscount > 0 && (
                      <div className="flex justify-between text-green-700"><span>eGift card</span><span className="font-brand">-{formatPrice(voucherDiscount)}</span></div>
                    )}
                    <Separator />
                    <div className="flex items-baseline justify-between text-base font-medium"><span>Total</span><span className="font-brand text-lg font-medium">{formatPrice(total)}</span></div>
                    <p className="text-xs text-muted-foreground">Prices are VAT inclusive.</p>
                  </div>
                  <Button type="submit" className="w-full" size="lg" disabled={submitting || isChecking || problemLines.length > 0}>
                    {submitting ? (
                      <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Placing Order...</>
                    ) : isChecking ? (
                      <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Checking availability...</>
                    ) : (
                      "Place Order"
                    )}
                  </Button>
                  {problemLines.length > 0 && (
                    <p className="text-center text-xs text-destructive">Remove or adjust the unavailable items to place your order.</p>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        </form>

        <FeaturedProducts title="Featured Products" />
      </div>
    </PublicLayout>
  );
}
