import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Heart, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useWishlist } from "@/hooks/useWishlist";
import { PublicLayout } from "@/components/layout/PublicLayout";
import { ProductCard, productPriceRange, type ProductCardData } from "@/components/product/ProductCard";
import { ShareButton, WhatsAppOrderLink } from "@/components/product/WhatsAppActions";
import { SITE_URL, productUrl, type WhatsAppLine } from "@/lib/whatsapp";
import Account from "./Account";

/** /wishlist: the account tab for signed-in shoppers, a saved-on-this-phone list for guests. */
export default function Wishlist() {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <PublicLayout>
        <div className="py-24 text-center"><Loader2 className="mx-auto h-6 w-6 animate-spin" /></div>
      </PublicLayout>
    );
  }
  return user ? <Account /> : <GuestWishlist />;
}

function GuestWishlist() {
  const { ids } = useWishlist();
  const idList = [...ids];

  const { data: products, isLoading } = useQuery({
    queryKey: ["guest-wishlist", idList.sort().join(",")],
    queryFn: async () => {
      const { data } = await supabase
        .from("products")
        .select("id, name, slug, price, compare_at_price, images, hidden_images, stock_quantity, low_stock_threshold, variant_attributes, product_variants(price_override, is_active), created_at, categories(name)")
        .in("id", idList)
        .eq("is_active", true)
        .eq("is_online", true);
      return (data ?? []) as ProductCardData[];
    },
    enabled: idList.length > 0,
  });

  const items = products ?? [];
  const lines: WhatsAppLine[] = items.map((p) => ({ product_id: p.id, name: p.name, quantity: 1, unit_price: productPriceRange(p).min, max_price: productPriceRange(p).max, slug: p.slug }));

  return (
    <PublicLayout>
      <div className="container mx-auto px-4 py-10 lg:py-14">
        <p className="font-brand text-[11px] uppercase tracking-[0.32em] text-[#A9824A]">Saved for later</p>
        <h1 className="mt-2 font-serif text-4xl lg:text-5xl">Your wishlist</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          Saved on this device.{" "}
          <Link to="/auth/login" className="underline underline-offset-4">Sign in</Link> to keep it on all your devices.
        </p>

        {idList.length === 0 ? (
          <div className="py-20 text-center">
            <Heart className="mx-auto mb-4 h-10 w-10 text-muted-foreground" />
            <p className="font-serif text-2xl">Nothing saved yet</p>
            <p className="mt-2 text-sm text-muted-foreground">Tap the heart on any piece to keep it here.</p>
            <Link to="/shop" className="mt-6 inline-block bg-primary px-8 py-4 font-brand text-[11px] uppercase tracking-[0.26em] text-primary-foreground">
              Browse the collection
            </Link>
          </div>
        ) : isLoading ? (
          <div className="py-20 text-center"><Loader2 className="mx-auto h-6 w-6 animate-spin" /></div>
        ) : (
          <>
            <div className="my-6 flex flex-col gap-3 border-b pb-5 sm:flex-row sm:items-center sm:justify-between">
              <WhatsAppOrderLink kind="wishlist" lines={lines} label="ask about these on WhatsApp" className="sm:mx-0" />
              <ShareButton
                title="My DreamNest wishlist"
                text={`My DreamNest wishlist:\n${lines.map((l) => `• ${l.name} ${l.slug ? productUrl(l.slug) : ""}`).join("\n")}`}
                url={SITE_URL}
                label="Share my wishlist"
                className="inline-flex items-center justify-center gap-1.5 text-xs uppercase tracking-[0.18em] text-muted-foreground hover:text-foreground"
              />
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-8 md:grid-cols-3 md:gap-x-6 lg:grid-cols-4">
              {items.map((p) => <ProductCard key={p.id} product={p} />)}
            </div>
          </>
        )}
      </div>
    </PublicLayout>
  );
}
