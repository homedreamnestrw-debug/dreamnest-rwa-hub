import { PublicLayout } from "@/components/layout/PublicLayout";
import { formatRwfPrice } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Link, useNavigate } from "react-router-dom";
import { Minus, Plus, Trash2, ShoppingBag, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { useCart } from "@/hooks/useCart";
import { useShopEnabled } from "@/hooks/useShopEnabled";
import { ComingSoon } from "@/components/layout/ComingSoon";
import { FeaturedProducts } from "@/components/product/FeaturedProducts";
import { useCartAvailability } from "@/hooks/useCartAvailability";
import { cartSubtotal, hasProblem, lineProblem, mustRemove, productIdOf } from "@/lib/cartAvailability";
import { WhatsAppOrderLink, ShareButton } from "@/components/product/WhatsAppActions";
import { SITE_URL, productUrl, type WhatsAppLine } from "@/lib/whatsapp";

export default function Cart() {
  const navigate = useNavigate();
  const { cartItems, isLoading, updateQuantity, removeItem } = useCart();
  const { shopEnabled, isLoading: shopLoading } = useShopEnabled();

  // The saved cart can be days old: compare every line with the shop as it is now.
  const { lines, isChecking } = useCartAvailability(cartItems);

  if (!shopLoading && !shopEnabled) return <ComingSoon />;

  const formatPrice = (price: number) =>
    formatRwfPrice(price);

  const subtotal = cartSubtotal(lines);
  const total = subtotal;

  const waLines: WhatsAppLine[] = lines.filter((l) => !mustRemove(l)).map(({ item: i, unitPrice }) => ({
    product_id: productIdOf(i),
    variant_id: i.variant_id,
    name: i.product?.name ?? "Item",
    variant_name: i.variant?.variant_name ?? null,
    quantity: i.quantity,
    unit_price: unitPrice,
    slug: i.product?.slug ?? null,
  }));

  const hasIssue = lines.some(hasProblem);

  return (
    <PublicLayout>
      <div className="container mx-auto px-4 py-10">
        <h1 className="text-3xl font-serif mb-8">Shopping Cart</h1>

        {isLoading ? (
          <div className="animate-pulse space-y-4">
            {[1, 2, 3].map((i) => <div key={i} className="h-24 bg-muted rounded-lg" />)}
          </div>
        ) : cartItems.length > 0 ? (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-10">
            <div className="lg:col-span-2 space-y-4">
              {lines.map((line) => {
                const { item, maxStock, unitPrice } = line;
                const problem = lineProblem(line);
                const blocked = mustRemove(line);
                return (
                <div key={item.id} className={`flex gap-4 p-4 border rounded-lg ${problem ? "border-destructive/50 bg-destructive/5" : ""}`}>
                  <Link to={`/product/${item.product?.slug}`} className="w-20 h-20 rounded-md overflow-hidden bg-muted flex-shrink-0">
                    {item.product?.images?.[0] ? (
                      <img src={item.product.images[0]} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-xs text-muted-foreground">No image</div>
                    )}
                  </Link>
                  <div className="flex-1 min-w-0">
                    <Link to={`/product/${item.product?.slug}`} className="font-medium hover:underline">{item.product?.name ?? "Unavailable item"}</Link>
                    {item.variant?.variant_name && (
                      <p className="text-xs text-muted-foreground mt-0.5">{item.variant.variant_name}</p>
                    )}
                    <p className="text-sm text-muted-foreground mt-1">{formatPrice(unitPrice)}</p>
                    {!blocked && <div className="flex items-center gap-2 mt-2">
                      <Button variant="outline" size="icon" className="h-7 w-7" onClick={() => updateQuantity(item.id, item.quantity - 1)}>
                        <Minus className="h-3 w-3" />
                      </Button>
                      <span className="w-8 text-center text-sm">{item.quantity}</span>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-7 w-7"
                        disabled={item.quantity >= maxStock}
                        onClick={() => updateQuantity(item.id, item.quantity + 1, maxStock)}
                      >
                        <Plus className="h-3 w-3" />
                      </Button>
                    </div>}
                    {problem ? (
                      <p className="text-xs text-destructive mt-2 flex items-center gap-1">
                        <AlertTriangle className="h-3 w-3 shrink-0" />
                        {problem}{blocked ? ". Please remove it to continue." : ". Reduce the quantity to continue."}
                      </p>
                    ) : line.status === "ok" && item.quantity >= maxStock ? (
                      <p className="text-xs text-muted-foreground mt-2">Max available: {maxStock}</p>
                    ) : null}
                  </div>
                  <div className="flex flex-col items-end justify-between">
                    <p className="font-brand font-medium">{formatPrice(unitPrice * item.quantity)}</p>
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => { removeItem(item.id); toast.success("Item removed"); }}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                );
              })}
            </div>

            <div className="border rounded-lg p-6 h-fit space-y-4">
              <h2 className="font-serif text-xl">Order Summary</h2>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span>{formatPrice(subtotal)}</span></div>
                <p className="text-xs text-muted-foreground">Prices are VAT inclusive.</p>
                <div className="border-t pt-2 flex justify-between font-medium text-base">
                  <span>Total</span><span className="font-brand font-medium">{formatPrice(total)}</span>
                </div>
              </div>
              {hasIssue && (
                <p className="text-xs text-destructive flex items-start gap-1">
                  <AlertTriangle className="h-3.5 w-3.5 mt-0.5 flex-shrink-0" />
                  Some items can't be ordered as they are. Please remove or adjust the ones marked in red.
                </p>
              )}
              <Button
                className="w-full"
                size="lg"
                disabled={hasIssue || isChecking}
                onClick={() => navigate("/checkout")}
              >
                Proceed to Checkout
              </Button>
              <WhatsAppOrderLink
                kind="cart"
                disabled={hasIssue}
                disabledHint="Please fix the items marked in red first"
                lines={waLines}
              />
              <div className="flex justify-center">
                <ShareButton
                  title="My DreamNest cart"
                  text={`Which do you think? My DreamNest picks:\n${waLines.map((l) => `• ${l.variant_name ? `${l.name} (${l.variant_name})` : l.name}${l.slug ? ` ${productUrl(l.slug)}` : ""}`).join("\n")}`}
                  url={`${SITE_URL}/shop`}
                  label="Send cart to a friend"
                  className="inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.18em] text-muted-foreground hover:text-foreground transition-colors"
                />
              </div>
              <Link to="/shop" className="block text-center text-sm text-muted-foreground hover:underline">
                Continue Shopping
              </Link>
            </div>
          </div>
        ) : (
          <div className="text-center py-20">
            <ShoppingBag className="h-16 w-16 text-muted-foreground mx-auto mb-4" />
            <h2 className="text-2xl font-serif mb-2">Your cart is empty</h2>
            <p className="text-muted-foreground mb-6">Discover our curated collection of premium home essentials.</p>
            <Link to="/shop"><Button>Start Shopping</Button></Link>
          </div>
        )}

        <FeaturedProducts title="Featured Products" />
      </div>
    </PublicLayout>
  );
}
