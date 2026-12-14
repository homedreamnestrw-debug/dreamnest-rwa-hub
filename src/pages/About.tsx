import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { PublicLayout } from "@/components/layout/PublicLayout";
import { Button } from "@/components/ui/button";
import { useWebsiteContent } from "@/hooks/useWebsiteContent";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useShopEnabled } from "@/hooks/useShopEnabled";
import { SEO } from "@/components/SEO";
import heroImage from "@/assets/login-bedroom.jpg";
import storyImage from "@/assets/categories/bedding.jpg";
import detailImage from "@/assets/categories/throws-cushions.jpg";

const ROMAN = ["I", "II", "III"];

export default function About() {
  const { content: c } = useWebsiteContent();
  const { shopEnabled } = useShopEnabled();

  const { data: featuredProducts } = useQuery({
    queryKey: ["featured-products"],
    queryFn: async () => {
      const { data } = await supabase
        .from("products")
        .select("id, name, slug, price, images, categories(name)")
        .eq("is_active", true)
        .eq("is_online", true)
        .eq("featured", true)
        .limit(4);
      return data ?? [];
    },
  });

  const formatPrice = (price: number) =>
    new Intl.NumberFormat("en-RW", { style: "currency", currency: "RWF", minimumFractionDigits: 0 }).format(price);

  const values = [
    {
      title: c.about_value_1_title ?? "Considered Materials",
      desc: c.about_value_1_desc ?? "Fabrics chosen for how they feel against the skin and how they age, sourced with care for people and planet.",
    },
    {
      title: c.about_value_2_title ?? "Rooted in Kigali",
      desc: c.about_value_2_desc ?? "A Rwandan house, working with local partners and welcoming you to our showroom in the heart of the city.",
    },
    {
      title: c.about_value_3_title ?? "Uncompromising Quality",
      desc: c.about_value_3_desc ?? "Every piece is inspected against our own standard for comfort, finish and durability before it reaches your home.",
    },
  ];

  return (
    <PublicLayout>
      <SEO
        title="About DreamNest — Premium Bedding Rwanda, Kigali"
        description="DreamNest is Kigali's home for premium bedding Rwanda loves — bedroom sets, pillows, storage boxes and home decor, chosen for comfort and quiet elegance."
        keywords="premium bedding Rwanda, bedding Kigali, home decor Kigali, home decor Rwanda, bedroom sets Kigali, DreamNest about"
      />

      {/* Hero */}
      <section className="relative isolate overflow-hidden bg-[#2C2C2A] text-[#FAFAF8]">
        <img
          src={heroImage}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 -z-10 h-full w-full object-cover opacity-45"
        />
        <div className="absolute inset-0 -z-10 bg-gradient-to-b from-[#2C2C2A]/40 via-[#2C2C2A]/55 to-[#2C2C2A]/85" />
        <div className="container mx-auto px-4 py-28 lg:py-40 text-center max-w-3xl">
          <p className="text-xs uppercase tracking-[0.35em] text-[#E7D3BF] mb-6 animate-fade-in">The DreamNest Story</p>
          <h1 className="font-serif text-4xl sm:text-5xl lg:text-6xl leading-tight animate-fade-in">
            {c.about_title ?? "The Art of Coming Home"}
          </h1>
          <div className="mx-auto my-8 h-px w-16 bg-[#C17A5A]" />
          <p className="text-base sm:text-lg text-[#FAFAF8]/80 leading-relaxed font-light max-w-2xl mx-auto">
            Premium bedding and home decor, chosen in Kigali for those who believe rest is a luxury worth getting right.
          </p>
        </div>
      </section>

      {/* Story */}
      <section className="py-20 lg:py-28 bg-[#FAFAF8]">
        <div className="container mx-auto px-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-14 lg:gap-20 items-center max-w-6xl mx-auto">
            <div className="relative mx-auto w-full max-w-md lg:max-w-none">
              <div className="absolute -bottom-5 -right-5 h-full w-full border border-[#C17A5A]/50 hidden sm:block" aria-hidden="true" />
              <img
                src={storyImage}
                alt="A made bed dressed in DreamNest bedding"
                loading="lazy"
                className="relative aspect-[4/5] w-full object-cover"
              />
              <img
                src={detailImage}
                alt=""
                aria-hidden="true"
                loading="lazy"
                className="absolute -bottom-10 -left-6 hidden lg:block w-44 aspect-square object-cover border-8 border-[#FAFAF8] shadow-xl"
              />
            </div>
            <div className="space-y-6">
              <p className="text-xs uppercase tracking-[0.3em] text-[#8B7355]">Our Story</p>
              <h2 className="font-serif text-3xl lg:text-4xl text-[#2C2C2A] leading-snug">
                Everyone deserves to come home to comfort and beauty.
              </h2>
              <p className="text-[#2C2C2A]/75 leading-relaxed first-letter:float-left first-letter:mr-3 first-letter:font-serif first-letter:text-6xl first-letter:leading-[0.85] first-letter:text-[#C17A5A]">
                {c.about_description ?? "DreamNest was born from that simple belief. From our home in Kigali, we curate premium bedding, bedroom sets, pillows, storage and home decor — pieces that bring calm to a room and stay beautiful long after the first night."}
              </p>
              <p className="text-[#2C2C2A]/75 leading-relaxed">
                We keep our collection small on purpose. Each fabric, colour and finish earns its place, so that every room you build with us feels quietly refined and entirely your own.
              </p>
              <p className="font-serif italic text-[#8B7355] pt-2">— DreamNest, Kigali</p>
            </div>
          </div>
        </div>
      </section>

      {/* Values */}
      <section className="py-20 lg:py-28 bg-[#F5F0E8]">
        <div className="container mx-auto px-4 max-w-6xl">
          <div className="text-center mb-14">
            <p className="text-xs uppercase tracking-[0.3em] text-[#8B7355] mb-4">What We Stand For</p>
            <h2 className="font-serif text-3xl lg:text-4xl text-[#2C2C2A]">Our Promise</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 border-t border-[#8B7355]/25 md:border-t-0">
            {values.map((v, i) => (
              <div
                key={i}
                className="px-2 md:px-10 py-10 md:py-4 border-b md:border-b-0 md:border-l first:md:border-l-0 border-[#8B7355]/25 text-center"
              >
                <p className="font-serif text-[#C17A5A] text-2xl mb-5">{ROMAN[i]}</p>
                <h3 className="font-serif text-xl text-[#2C2C2A] mb-3">{v.title}</h3>
                <p className="text-sm text-[#2C2C2A]/70 leading-relaxed">{v.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Ethos quote */}
      <section className="py-20 lg:py-24 bg-[#2C2C2A] text-[#FAFAF8]">
        <div className="container mx-auto px-4 max-w-3xl text-center">
          <span className="block font-serif text-6xl leading-none text-[#C17A5A]" aria-hidden="true">“</span>
          <blockquote className="font-serif italic text-2xl sm:text-3xl leading-relaxed -mt-4">
            True luxury is the quiet kind: the weight of a good duvet, the cool of fresh linen, a room that lets you rest.
          </blockquote>
          <div className="mx-auto mt-8 h-px w-12 bg-[#C17A5A]" />
        </div>
      </section>

      {/* Featured Products */}
      {shopEnabled && featuredProducts && featuredProducts.length > 0 && (
        <section className="py-20 lg:py-28 bg-[#FAFAF8]">
          <div className="container mx-auto px-4">
            <div className="text-center mb-14">
              <p className="text-xs uppercase tracking-[0.3em] text-[#8B7355] mb-4">Curated for You</p>
              <h2 className="font-serif text-3xl lg:text-4xl text-[#2C2C2A]">From the Collection</h2>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
              {featuredProducts.map((product: any) => (
                <Link key={product.id} to={`/product/${product.slug}`} className="group">
                  <div className="aspect-[4/5] overflow-hidden bg-[#F5F0E8] mb-4">
                    {product.images?.[0] ? (
                      <img src={product.images[0]} alt={product.name} loading="lazy" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[#8B7355] font-serif">DreamNest</div>
                    )}
                  </div>
                  <div className="space-y-1 text-center">
                    <p className="text-[11px] text-[#8B7355] uppercase tracking-[0.2em]">{product.categories?.name}</p>
                    <h3 className="font-serif text-[#2C2C2A] group-hover:text-[#C17A5A] transition-colors">{product.name}</h3>
                    <p className="text-sm text-[#2C2C2A]/70">{formatPrice(product.price)}</p>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Invitation */}
      <section className="py-20 lg:py-24 bg-[#F5F0E8] border-t border-[#8B7355]/15">
        <div className="container mx-auto px-4 max-w-2xl text-center">
          <p className="text-xs uppercase tracking-[0.3em] text-[#8B7355] mb-4">Visit Us</p>
          <h2 className="font-serif text-3xl lg:text-4xl text-[#2C2C2A] mb-5">Experience DreamNest in person</h2>
          <p className="text-[#2C2C2A]/70 leading-relaxed mb-10">
            Feel the fabrics, see the colours in daylight and let us help you dress the bedroom of your dreams.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            {shopEnabled && (
              <Link to="/shop">
                <Button size="lg" className="w-full sm:w-auto rounded-none bg-[#2C2C2A] hover:bg-[#2C2C2A]/90 text-[#FAFAF8] px-10 tracking-[0.15em] uppercase text-xs">
                  Explore the Collection <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </Link>
            )}
            <Link to="/contact">
              <Button size="lg" variant="outline" className="w-full sm:w-auto rounded-none border-[#2C2C2A] text-[#2C2C2A] bg-transparent hover:bg-[#2C2C2A] hover:text-[#FAFAF8] px-10 tracking-[0.15em] uppercase text-xs">
                Contact Us
              </Button>
            </Link>
          </div>
        </div>
      </section>
    </PublicLayout>
  );
}
