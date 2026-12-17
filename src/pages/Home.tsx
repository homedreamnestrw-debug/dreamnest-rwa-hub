import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Instagram, MapPin, MessageCircle, Truck } from "lucide-react";
import { toast } from "sonner";
import { PublicLayout } from "@/components/layout/PublicLayout";
import { getCategoryImage } from "@/lib/categoryImages";
import { supabase } from "@/integrations/supabase/client";
import heroImage from "@/assets/showroom/hero-floral.jpg";
import lookImage from "@/assets/showroom/look-lilac.jpg";
import giftImage from "@/assets/showroom/gift-pillows.jpg";
import igKnots from "@/assets/showroom/ig-knots.jpg";
import igThrows from "@/assets/showroom/ig-throws.jpg";
import igKids from "@/assets/showroom/ig-kids.jpg";
import igTray from "@/assets/showroom/ig-tray.jpg";
import igCream from "@/assets/showroom/ig-cream.jpg";
import igBasket from "@/assets/showroom/ig-basket.jpg";
import { useWebsiteContent } from "@/hooks/useWebsiteContent";
import { useShopEnabled } from "@/hooks/useShopEnabled";
import { SEO } from "@/components/SEO";
import { DEFAULT_SHOP_ADDRESS, mapsSearchUrl } from "@/lib/storeAddress";
import { visibleImages } from "@/lib/utils";
import { ProductCard, ProductCardSkeleton, formatPrice, type ProductCardData } from "@/components/product/ProductCard";
import { WhatsAppGlyph, WhatsAppOrderLink } from "@/components/product/WhatsAppActions";
import { whatsappChatUrl } from "@/lib/whatsapp";
import { DEFAULT_INSTAGRAM_URL } from "@/components/VisitShopContent";

const PRODUCT_FIELDS =
  "id, name, slug, price, compare_at_price, images, hidden_images, stock_quantity, low_stock_threshold, variant_attributes, categories(name)";

const GOLD = "text-[#A9824A]";
const EYEBROW = "font-brand text-[11px] uppercase tracking-[0.32em]";
const BTN =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap px-8 py-4 font-brand text-[11px] font-medium uppercase tracking-[0.26em] transition-colors";

function SectionHead({ eyebrow, title, link }: { eyebrow: string; title: string; link?: { to: string; label: string } }) {
  return (
    <div className="mb-8 flex items-end justify-between gap-6 lg:mb-10">
      <div>
        <p className={`${EYEBROW} ${GOLD}`}>{eyebrow}</p>
        <h2 className="mt-2 font-serif text-3xl lg:text-[2.6rem] leading-tight">{title}</h2>
      </div>
      {link && (
        <Link to={link.to} className="shrink-0 border-b border-[#A9824A] pb-1 font-brand text-[11px] uppercase tracking-[0.22em] hover:text-[#A9824A]">
          {link.label}
        </Link>
      )}
    </div>
  );
}

export default function Home() {
  const { content: c } = useWebsiteContent();
  const { shopEnabled, vouchersEnabled } = useShopEnabled();
  const instagramUrl = c.social_instagram || DEFAULT_INSTAGRAM_URL;
  const instagramHandle = "@" + (instagramUrl.replace(/\/+$/, "").split("/").pop() || "dreamnest_rw");

  // Bestsellers: real sales first (paid orders, last 60 days), topped up with Featured.
  const { data: bestsellers, isLoading: bestsellersLoading } = useQuery({
    queryKey: ["home-bestsellers"],
    queryFn: async () => {
      const { data: ranked } = await (supabase.rpc as any)("get_bestseller_ids", { p_days: 60, p_limit: 8 });
      const ids: string[] = (ranked ?? []).map((r: { product_id: string }) => r.product_id);
      let sold: ProductCardData[] = [];
      if (ids.length) {
        const { data } = await supabase.from("products").select(PRODUCT_FIELDS).in("id", ids).eq("is_active", true).eq("is_online", true);
        const byId = new Map((data ?? []).map((p: any) => [p.id, p]));
        sold = ids.map((id) => byId.get(id)).filter(Boolean) as ProductCardData[];
      }
      if (sold.length >= 4) return sold.slice(0, 8);
      const { data: featured } = await supabase
        .from("products")
        .select(PRODUCT_FIELDS)
        .eq("is_active", true)
        .eq("is_online", true)
        .eq("featured", true)
        .limit(8);
      const seen = new Set(sold.map((p) => p.id));
      const merged = [...sold, ...((featured ?? []) as ProductCardData[]).filter((p) => !seen.has(p.id))];
      return merged.slice(0, 4);
    },
    enabled: shopEnabled,
  });

  // "Shop the look": the first three Featured pieces.
  const { data: lookProducts } = useQuery({
    queryKey: ["home-look-products"],
    queryFn: async () => {
      const { data } = await supabase
        .from("products")
        .select(PRODUCT_FIELDS)
        .eq("is_active", true)
        .eq("is_online", true)
        .eq("featured", true)
        .order("created_at", { ascending: false })
        .limit(3);
      return (data ?? []) as ProductCardData[];
    },
    enabled: shopEnabled,
  });

  const { data: categories } = useQuery({
    queryKey: ["categories"],
    queryFn: async () => {
      const { data } = await (supabase.from("categories") as any).select("*").eq("is_active", true).limit(8);
      return data ?? [];
    },
  });

  const titleLines = (c.hero_title ?? "Sleep,\nbeautifully.").split("\n");

  const subscribe = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const email = (form.elements.namedItem("email") as HTMLInputElement).value;
    const { error } = await supabase.from("newsletter_subscribers").insert({ email });
    if (error && error.code !== "23505") toast.error("Could not subscribe. Please try again.");
    else toast.success("Welcome to the inner circle.");
    form.reset();
  };

  const joinWhatsApp = whatsappChatUrl("Hello DreamNest! Please add me to your WhatsApp list for new arrivals and offers.");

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

      {/* Hero: text on ivory, showroom photo beside it (above it on phones) */}
      <section className="grid md:min-h-[min(82vh,760px)] md:grid-cols-[1.05fr_1fr]">
        <div className="relative order-1 h-[52vh] overflow-hidden md:order-2 md:h-auto">
          <img
            src={heroImage}
            alt="Floral duvet set on a bed in the DreamNest showroom in Kigali"
            width={810}
            height={928}
            className="absolute inset-0 h-full w-full object-cover object-[center_35%]"
          />
        </div>
        <div className="order-2 flex items-center bg-background md:order-1">
          <div className="mx-auto w-full max-w-xl px-6 py-12 animate-fade-in md:px-12 lg:px-16">
            <p className={`${EYEBROW} ${GOLD}`}>{c.hero_subtitle ?? "Beddings · Literie · Home Décor"}</p>
            <h1 className="mt-5 font-serif text-5xl leading-[1.02] text-foreground sm:text-6xl lg:text-7xl">
              {titleLines.map((line, i) => (
                <span key={i} className={i > 0 && i === titleLines.length - 1 ? `block italic ${GOLD}` : "block"}>
                  {line}
                </span>
              ))}
            </h1>
            <p className="mt-6 max-w-md text-base font-light leading-relaxed text-foreground/75 sm:text-lg">
              {c.hero_description ??
                "Premium bedding and home décor, chosen for Kigali homes. Visit our showroom or order from your sofa."}
            </p>
            <div className="mt-9 flex flex-col items-start gap-5 sm:flex-row sm:items-center sm:gap-8">
              {shopEnabled ? (
                <Link to="/shop" className={`${BTN} bg-primary text-primary-foreground hover:bg-primary/90`}>
                  Shop the collection <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              ) : (
                <Link to="/about" className={`${BTN} bg-primary text-primary-foreground hover:bg-primary/90`}>Our story</Link>
              )}
              <a
                href={whatsappChatUrl("Hello DreamNest! I'd like some help choosing.")}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 text-sm text-foreground/85 hover:text-foreground"
              >
                <WhatsAppGlyph className="h-4 w-4 text-[#25D366]" />
                <span className="border-b border-[#A9824A] pb-0.5">Order on WhatsApp</span>
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Service promises: practical details, quietly styled */}
      <section className="border-y bg-background">
        <div className="container mx-auto grid divide-y px-4 md:grid-cols-3 md:divide-x md:divide-y-0">
          {[
            { icon: Truck, title: "Delivery across Kigali", text: "Pay with MoMo or cash. Returns within 3 days of delivery.", link: null },
            {
              icon: MapPin,
              title: "Visit the showroom",
              text: c.contact_address || DEFAULT_SHOP_ADDRESS,
              link: { href: mapsSearchUrl(c.contact_address || DEFAULT_SHOP_ADDRESS), label: "Get directions" },
            },
            {
              icon: MessageCircle,
              title: "Help choosing",
              text: "Tell us your bed size and style. We'll suggest the right set on WhatsApp.",
              link: { href: whatsappChatUrl("Hello DreamNest! Could you help me choose? My bed size is: "), label: "Chat with us" },
            },
          ].map(({ icon: Icon, title, text, link }) => (
            <div key={title} className="flex gap-4 py-6 md:px-8 md:first:pl-0 md:last:pr-0">
              <Icon className="mt-0.5 h-5 w-5 shrink-0 text-[#A9824A]" strokeWidth={1.4} />
              <div>
                <h3 className="font-serif text-lg">{title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{text}</p>
                {link && (
                  <a href={link.href} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block border-b border-[#A9824A] pb-0.5 font-brand text-[10px] uppercase tracking-[0.22em]">
                    {link.label}
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Categories */}
      {categories && categories.length > 0 && (
        <section className="py-16 lg:py-24">
          <div className="container mx-auto px-4">
            <SectionHead eyebrow="The collections" title="Shop by room & ritual" link={shopEnabled ? { to: "/shop", label: "View all" } : undefined} />
            <div
              className={`-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none] md:mx-0 md:grid md:gap-5 md:overflow-visible md:px-0 ${
                { 1: "md:grid-cols-2", 2: "md:grid-cols-2", 3: "md:grid-cols-3", 5: "md:grid-cols-5", 6: "md:grid-cols-3" }[categories.length as 1 | 2 | 3 | 5 | 6] ?? "md:grid-cols-4"
              }`}
            >
              {categories.map((cat: any, i: number) => {
                const img = getCategoryImage(cat.slug, cat.image_url);
                return (
                  <Link
                    key={cat.id}
                    to={shopEnabled ? `/shop?category=${cat.slug}` : "/about"}
                    className={`group relative aspect-[3/4] w-[62%] shrink-0 snap-start overflow-hidden bg-linen sm:w-[40%] md:w-auto ${categories.length === 6 || categories.length === 3 ? "md:aspect-[4/3]" : ""}`}
                  >
                    {img && (
                      <img src={img} alt={cat.name} loading="lazy" className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 group-hover:scale-105" />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/5 to-transparent" />
                    <div className="absolute bottom-5 left-5 right-5 text-white">
                      <p className="font-brand text-[10px] tracking-[0.3em] opacity-80">{String(i + 1).padStart(2, "0")}</p>
                      <h3 className="mt-1 font-serif text-2xl leading-tight">{cat.name}</h3>
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Bestsellers */}
      {shopEnabled && (
        <section className="pb-16 lg:pb-24">
          <div className="container mx-auto px-4">
            <SectionHead eyebrow="Most loved" title="Bestsellers" link={{ to: "/shop", label: "Shop all" }} />
            <div className="grid grid-cols-2 gap-x-3 gap-y-8 md:grid-cols-4 md:gap-x-6">
              {bestsellersLoading
                ? [0, 1, 2, 3].map((i) => <ProductCardSkeleton key={i} />)
                : (bestsellers ?? []).map((p) => <ProductCard key={p.id} product={p} />)}
            </div>
            {!bestsellersLoading && (bestsellers ?? []).length === 0 && (
              <p className="py-10 text-center font-serif text-lg text-muted-foreground">New arrivals coming soon</p>
            )}
          </div>
        </section>
      )}

      {/* Shop the look */}
      {shopEnabled && lookProducts && lookProducts.length > 0 && (
        <section className="bg-linen py-16 lg:py-24">
          <div className="container mx-auto grid items-center gap-10 px-4 lg:grid-cols-2 lg:gap-16">
            <div className="relative mx-auto w-full max-w-lg overflow-hidden">
              <img src={lookImage} alt="Lilac bedding with a tea tray in the DreamNest showroom" loading="lazy" className="aspect-[4/5] w-full object-cover" />
            </div>
            <div>
              <p className={`${EYEBROW} ${GOLD}`}>Shop the look</p>
              <h2 className="mt-2 font-serif text-3xl lg:text-[2.6rem] leading-tight">The DreamNest Bedroom</h2>
              <ul className="mt-6 divide-y divide-foreground/10 border-y border-foreground/10">
                {lookProducts.map((p) => {
                  const img = visibleImages(p)[0];
                  return (
                    <li key={p.id}>
                      <Link to={`/product/${p.slug}`} className="group flex items-center gap-4 py-4">
                        <div className="h-16 w-16 shrink-0 overflow-hidden bg-background">
                          {img && <img src={img} alt="" loading="lazy" className="h-full w-full object-cover" />}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-serif text-lg group-hover:text-warm-brown">{p.name}</p>
                          <p className="text-sm text-muted-foreground">{formatPrice(p.price)}</p>
                        </div>
                        <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-1" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
              <div className="mt-7 flex flex-col items-start gap-5 sm:flex-row sm:items-center sm:gap-8">
                <Link to="/shop" className={`${BTN} bg-primary text-primary-foreground hover:bg-primary/90`}>Explore the collection</Link>
                <WhatsAppOrderLink
                  kind="cart"
                  label="ask about this look"
                  className="mx-0"
                  lines={lookProducts.map((p) => ({ product_id: p.id, name: p.name, quantity: 1, unit_price: p.price, slug: p.slug }))}
                />
              </div>
            </div>
          </div>
        </section>
      )}

      {/* eGift band (chocolate & gold) */}
      {vouchersEnabled && (
        <section className="py-16 lg:py-24">
          <div className="container mx-auto px-4">
            <div className="grid overflow-hidden bg-[#3A2216] text-[#F7F1E6] md:h-[440px] md:grid-cols-2">
              <img src={giftImage} alt="" aria-hidden="true" loading="lazy" className="h-72 w-full object-cover object-[center_40%] md:h-[440px]" />
              <div className="flex flex-col justify-center gap-4 p-8 sm:p-12 lg:p-16">
                <p className={`${EYEBROW} text-[#D4AC6A]`}>The perfect present</p>
                <h2 className="font-serif text-3xl leading-tight lg:text-[2.6rem]">Give the gift of good sleep</h2>
                <p className="max-w-sm font-light leading-relaxed text-[#F7F1E6]/75">
                  A DreamNest eGift Card, delivered instantly. They choose the bedding they will love.
                </p>
                <Link to="/egift" className={`${BTN} mt-3 self-start bg-[#D4AC6A] text-[#3A2216] hover:bg-[#E2C17F]`}>
                  Send an eGift Card
                </Link>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Instagram */}
      <section className={vouchersEnabled ? "pb-16 lg:pb-24" : "py-16 lg:py-24"}>
        <div className="container mx-auto px-4">
          <div className="mb-8 flex items-end justify-between gap-6 lg:mb-10">
            <div>
              <p className={`${EYEBROW} ${GOLD}`}>{instagramHandle} on Instagram</p>
              <h2 className="mt-2 font-serif text-3xl lg:text-[2.6rem] leading-tight">Life at the nest</h2>
            </div>
            <a href={instagramUrl} target="_blank" rel="noopener noreferrer" className="shrink-0 border-b border-[#A9824A] pb-1 font-brand text-[11px] uppercase tracking-[0.22em] hover:text-[#A9824A]">
              Follow us
            </a>
          </div>
          <a href={instagramUrl} target="_blank" rel="noopener noreferrer" className="grid grid-cols-3 gap-1.5 md:grid-cols-6 md:gap-2">
            {[igKnots, igCream, igThrows, igTray, igKids, igBasket].map((src, i) => (
              <div key={i} className="group relative aspect-square overflow-hidden bg-linen">
                <img src={src} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105" />
                <div className="absolute inset-0 flex items-center justify-center bg-black/0 transition-colors group-hover:bg-black/25">
                  <Instagram className="h-6 w-6 text-white opacity-0 transition-opacity group-hover:opacity-100" />
                </div>
              </div>
            ))}
          </a>
        </div>
      </section>

      {/* Newsletter + WhatsApp list */}
      <section className="bg-linen py-16 lg:py-24">
        <div className="container mx-auto max-w-xl px-4 text-center">
          <p className={`${EYEBROW} ${GOLD}`}>The inner circle</p>
          <h2 className="mt-3 font-serif text-3xl lg:text-[2.6rem] leading-tight">{c.newsletter_title ?? "First to know, first to choose"}</h2>
          <p className="mt-4 text-muted-foreground">{c.newsletter_desc ?? "New arrivals and private offers, sent the way you like."}</p>
          <form onSubmit={subscribe} className="mt-8 flex flex-col gap-3 sm:flex-row">
            <input
              name="email"
              type="email"
              placeholder="Your email"
              required
              className="h-12 flex-1 border border-foreground/15 bg-background px-4 text-sm outline-none focus:border-foreground/40"
            />
            <button type="submit" className={`${BTN} h-12 bg-primary py-0 text-primary-foreground hover:bg-primary/90`}>Join</button>
          </form>
          <a
            href={joinWhatsApp}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 inline-flex items-center gap-2 border border-foreground/15 bg-background px-6 py-3 font-brand text-[11px] uppercase tracking-[0.22em] hover:border-foreground/40"
          >
            <WhatsAppGlyph className="h-4 w-4 text-[#25D366]" /> Or join on WhatsApp
          </a>
          <p className="mt-4 text-xs text-muted-foreground">
            You can <Link to="/unsubscribe" className="underline underline-offset-2">unsubscribe</Link> at any time.
          </p>
        </div>
      </section>
    </PublicLayout>
  );
}
