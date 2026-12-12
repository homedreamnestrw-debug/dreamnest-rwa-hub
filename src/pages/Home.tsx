import { Link } from "react-router-dom";
import { PriceTag } from "@/components/product/VariantPicker";
import { Button } from "@/components/ui/button";
import { PublicLayout } from "@/components/layout/PublicLayout";
import { useQuery } from "@tanstack/react-query";
import { getCategoryImage } from "@/lib/categoryImages";
import { supabase } from "@/integrations/supabase/client";
import { ArrowRight, Star, Truck, Shield, Leaf } from "lucide-react";
import heroBedroom from "@/assets/hero-bedroom.jpg";
import { useWebsiteContent } from "@/hooks/useWebsiteContent";
import { useShopEnabled } from "@/hooks/useShopEnabled";
import { SEO } from "@/components/SEO";
import { DEFAULT_SHOP_ADDRESS } from "@/lib/storeAddress";
import { visibleImages } from "@/lib/utils";

export default function Home() {
  const { content: c } = useWebsiteContent();
  const { shopEnabled } = useShopEnabled();

  const { data: featuredProducts } = useQuery({
    queryKey: ["featured-products"],
    queryFn: async () => {
      const { data } = await supabase
        .from("products")
        .select("id, name, slug, price, compare_at_price, images, hidden_images, stock_quantity, low_stock_threshold, categories(name)")
        .eq("is_active", true)
        .eq("is_online", true)
        .eq("featured", true)
        .limit(4);
      return data ?? [];
    },
  });

  const { data: categories } = useQuery({
    queryKey: ["categories"],
    queryFn: async () => {
      const { data } = await (supabase.from("categories") as any).select("*").eq("is_active", true).limit(6);
      return data ?? [];
    },
  });

  const formatPrice = (price: number) => {
    return new Intl.NumberFormat("en-RW", { style: "currency", currency: "RWF", minimumFractionDigits: 0 }).format(price);
  };

  return (
    <PublicLayout>
      <SEO
        title="DreamNest — Premium Bedding & Home Decor in Kigali, Rwanda"
        description="Premium bedding Kigali — shop bedroom sets, pillows, storage boxes and home decor in Rwanda. Curated linens delivered across Kigali."
        keywords="bedding Kigali, premium bedding Rwanda, home decor Rwanda, home decor Kigali, bedroom sets Kigali, pillows Kigali, storage box Kigali"
        jsonLd={{
          "@context": "https://schema.org",
          "@type": "Organization",
          name: "DreamNest",
          url: "https://dreamnestrw.com",
          address: { "@type": "PostalAddress", streetAddress: c.contact_address || DEFAULT_SHOP_ADDRESS, addressLocality: "Kigali", addressCountry: "RW" },
        }}
      />
      {/* Hero */}
      <section className="relative min-h-[70vh] lg:min-h-[80vh] flex items-center overflow-hidden">
        <img
          src={heroBedroom}
          alt="Luxurious bedroom with premium bedding"
          width={1920}
          height={1080}
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-background/90 via-background/70 to-transparent" />
        <div className="container mx-auto px-4 relative z-10">
          <div className="max-w-2xl space-y-6 animate-fade-in">
            <p className="text-sm uppercase tracking-[0.2em] text-muted-foreground font-medium">
              {c.hero_subtitle ?? "Premium Bedding & Home Decor in Kigali, Rwanda"}
            </p>
            <h1 className="text-4xl lg:text-6xl font-serif text-foreground leading-tight">
              {(c.hero_title ?? "Comfort Meets Elegance").split("\n").map((line, i) => (
                <span key={i}>{i > 0 && <br />}{line}</span>
              ))}
            </h1>
            <p className="text-lg text-muted-foreground max-w-lg leading-relaxed">
              {c.hero_description ?? "Discover handcrafted bedding and decor pieces that transform your home into a sanctuary of warmth and style."}
            </p>
            <div className="flex gap-4 pt-2">
              {shopEnabled && (
                <Link to="/shop">
                  <Button size="lg" className="font-medium">
                    Shop Collection <ArrowRight className="ml-2 h-4 w-4" />
                  </Button>
                </Link>
              )}
              <Link to="/about">
                <Button variant="outline" size="lg" className="font-medium">Our Story</Button>
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Features */}
      <section className="py-12 border-b">
        <div className="container mx-auto px-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 text-center">
            <div className="flex flex-col items-center gap-3">
              <Truck className="h-8 w-8 text-soft-gold" />
              <h3 className="font-serif text-lg">{c.feature_1_title ?? "Free Delivery across Kigali"}</h3>
              <p className="text-sm text-muted-foreground">{c.feature_1_desc ?? "Free delivery in Kigali on orders above 50,000 RWF"}</p>
            </div>
            <div className="flex flex-col items-center gap-3">
              <Shield className="h-8 w-8 text-soft-gold" />
              <h3 className="font-serif text-lg">{c.feature_2_title ?? "Quality Guaranteed"}</h3>
              <p className="text-sm text-muted-foreground">{c.feature_2_desc ?? "Premium bedding Rwanda trusts — 30-day return policy"}</p>
            </div>
            <div className="flex flex-col items-center gap-3">
              <Leaf className="h-8 w-8 text-soft-gold" />
              <h3 className="font-serif text-lg">{c.feature_3_title ?? "Sustainably Made"}</h3>
              <p className="text-sm text-muted-foreground">{c.feature_3_desc ?? "Eco-friendly materials, ethically crafted"}</p>
            </div>
          </div>
        </div>
      </section>

      {/* Categories */}
      {categories && categories.length > 0 && (
        <section className="py-20">
          <div className="container mx-auto px-4">
            <div className="text-center mb-12">
              <p className="text-sm uppercase tracking-[0.2em] text-muted-foreground mb-3">Browse</p>
              <h2 className="text-3xl lg:text-4xl font-serif">Shop by Category</h2>
              <p className="text-muted-foreground mt-3 max-w-2xl mx-auto">
                From premium bedding and bedroom sets to pillows, storage boxes and home decor — discover pieces curated for homes across Kigali and Rwanda.
              </p>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4 lg:gap-6">
              {categories.map((cat: any) => (
                <Link
                  key={cat.id}
                  to={`/shop?category=${cat.slug}`}
                  className="group relative aspect-[4/3] rounded-lg overflow-hidden bg-linen flex items-end p-6 hover:shadow-lg transition-shadow"
                >
                  {getCategoryImage(cat.slug, cat.image_url) && (
                    <img src={getCategoryImage(cat.slug, cat.image_url)} alt={cat.name} loading="lazy" className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                  )}
                  <div className="relative z-10 bg-background/90 backdrop-blur-sm rounded-md px-4 py-2">
                    <h3 className="font-serif text-lg">{cat.name}</h3>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Featured Products */}
      {shopEnabled && (
        <section className="py-20 bg-secondary">
          <div className="container mx-auto px-4">
            <div className="text-center mb-12">
              <p className="text-sm uppercase tracking-[0.2em] text-muted-foreground mb-3">Curated for You</p>
              <h2 className="text-3xl lg:text-4xl font-serif">Featured Products</h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {featuredProducts && featuredProducts.length > 0 ? (
                featuredProducts.map((product: any) => (
                  <Link key={product.id} to={`/product/${product.slug}`} className="group">
                    <div className="aspect-square rounded-lg overflow-hidden bg-muted mb-4">
                      {(() => { const v = visibleImages(product); return v[0] ? (
                        <img src={v[0]} alt={product.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-muted-foreground font-serif">DreamNest</div>
                      ); })()}
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs text-muted-foreground uppercase tracking-wider">{product.categories?.name}</p>
                      <h3 className="font-medium text-foreground group-hover:text-soft-gold transition-colors">{product.name}</h3>
                      <PriceTag size="sm" price={product.price} compareAtPrice={(product as any).compare_at_price} format={formatPrice} />
                    </div>
                  </Link>
                ))
              ) : (
                <div className="col-span-full text-center py-12">
                  <p className="text-muted-foreground font-serif text-lg">New arrivals coming soon</p>
                  <Link to="/shop"><Button variant="outline" className="mt-4">Browse Shop</Button></Link>
                </div>
              )}
            </div>
            {featuredProducts && featuredProducts.length > 0 && (
              <div className="text-center mt-10">
                <Link to="/shop"><Button variant="outline" size="lg">View All Products <ArrowRight className="ml-2 h-4 w-4" /></Button></Link>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Newsletter */}
      <section className="py-20">
        <div className="container mx-auto px-4 text-center max-w-xl">
          <h2 className="text-3xl font-serif mb-4">{c.newsletter_title ?? "Stay in the Loop"}</h2>
          <p className="text-muted-foreground mb-8">{c.newsletter_desc ?? "Subscribe for exclusive offers on premium bedding in Rwanda, new arrivals, and home styling tips from Kigali."}</p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.target as HTMLFormElement;
              const email = (form.elements.namedItem("email") as HTMLInputElement).value;
              await supabase.from("newsletter_subscribers").insert({ email });
              form.reset();
            }}
            className="flex gap-3"
          >
            <input
              name="email"
              type="email"
              placeholder="your@email.com"
              required
              className="flex-1 h-11 rounded-md border border-input bg-background px-4 text-sm"
            />
            <Button type="submit">Subscribe</Button>
          </form>
          <p className="text-xs text-muted-foreground mt-3">
            You can <Link to="/unsubscribe" className="underline underline-offset-2">unsubscribe</Link> at any time.
          </p>
        </div>
      </section>
    </PublicLayout>
  );
}
