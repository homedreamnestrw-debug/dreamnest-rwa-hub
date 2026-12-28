import { Fragment, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Search, SlidersHorizontal, X, LayoutGrid, Square } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PublicLayout } from "@/components/layout/PublicLayout";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { useShopEnabled } from "@/hooks/useShopEnabled";
import { ComingSoon } from "@/components/layout/ComingSoon";
import { SEO } from "@/components/SEO";
import { cn } from "@/lib/utils";
import { canonicalUrl } from "@/lib/seo";
import { ProductCard, ProductCardSkeleton, HelpTile, productPriceRange, type ProductCardData } from "@/components/product/ProductCard";
import { useShopDetails } from "@/hooks/useShopDetails";
import { whatsappChatUrl } from "@/lib/whatsapp";

const PRICE_BANDS = [
  { id: "all", label: "Any price", min: 0, max: Infinity },
  { id: "u25", label: "Under RWF 25,000", min: 0, max: 25000 },
  { id: "25-75", label: "RWF 25,000 – 75,000", min: 25000, max: 75000 },
  { id: "75-150", label: "RWF 75,000 – 150,000", min: 75000, max: 150000 },
  { id: "150+", label: "Over RWF 150,000", min: 150000, max: Infinity },
] as const;

type PriceBand = (typeof PRICE_BANDS)[number]["id"];

const CHIP = "shrink-0 border px-4 py-2 font-brand text-[11px] uppercase tracking-[0.18em] transition-colors";

export default function Shop() {
  const { shopEnabled, isLoading: shopLoading } = useShopEnabled();
  const { whatsapp } = useShopDetails();
  const [searchParams, setSearchParams] = useSearchParams();
  const categorySlug = searchParams.get("category");
  const [search, setSearch] = useState(searchParams.get("search") ?? "");
  const [sortBy, setSortBy] = useState("newest");
  const [priceBand, setPriceBand] = useState<PriceBand>("all");
  const [inStockOnly, setInStockOnly] = useState(false);
  const [large, setLarge] = useState(false);

  const { data: categories } = useQuery({
    queryKey: ["categories"],
    queryFn: async () => {
      const { data } = await (supabase.from("categories") as any).select("*").eq("is_active", true).order("name");
      return data ?? [];
    },
  });

  const { data: products, isLoading, isError } = useQuery({
    queryKey: ["products", categorySlug, search, sortBy],
    queryFn: async () => {
      let query = supabase
        .from("products")
        .select("id, name, slug, price, compare_at_price, images, hidden_images, stock_quantity, low_stock_threshold, category_id, variant_attributes, product_variants(price_override, is_active), created_at, categories(name, slug)")
        .eq("is_active", true)
        .eq("is_online", true);

      if (categorySlug) {
        const { data: cat } = await supabase.from("categories").select("id").eq("slug", categorySlug).maybeSingle();
        if (cat) query = query.eq("category_id", cat.id);
      }

      if (search) query = query.ilike("name", `%${search}%`);

      if (sortBy === "newest") query = query.order("created_at", { ascending: false });
      else if (sortBy === "name") query = query.order("name");

      const { data, error } = await query;
      if (error) throw error;
      const rows = (data ?? []) as (ProductCardData & { category_id: string })[];
      // Sorted here, not in the query: the price may come from the product's options.
      if (sortBy === "price_asc") rows.sort((a, b) => productPriceRange(a).min - productPriceRange(b).min);
      else if (sortBy === "price_desc") rows.sort((a, b) => productPriceRange(b).max - productPriceRange(a).max);
      return rows;
    },
  });

  const band = PRICE_BANDS.find((b) => b.id === priceBand)!;
  const shown = useMemo(
    () =>
      (products ?? []).filter(
        (p) => {
          // A price range counts when any part of it falls inside the band.
          const { min, max } = productPriceRange(p);
          return max >= band.min && min < band.max && (!inStockOnly || (p.stock_quantity ?? 0) > 0);
        },
      ),
    [products, band, inStockOnly],
  );
  const filtersActive = priceBand !== "all" || inStockOnly;

  if (!shopLoading && !shopEnabled) return <ComingSoon />;

  const currentCategory: any = categorySlug ? categories?.find((c: any) => c.slug === categorySlug) : null;
  const currentCategoryName: string | null = currentCategory?.name ?? null;
  // Written in Admin > Stock > Categories; shown on the page and used as the Google description.
  const categoryDescription: string = currentCategory?.description?.trim() ?? "";
  // Nothing online in this category yet (not a search, filter or failed request).
  const emptyCategory = !!currentCategory && !search && !filtersActive && !isLoading && !isError && products?.length === 0;
  const seoTitle = currentCategoryName
    ? `${currentCategoryName} in Kigali — Shop DreamNest Rwanda`
    : "Shop Premium Bedding & Home Decor in Kigali, Rwanda | DreamNest";
  const seoDesc = currentCategoryName
    ? `${categoryDescription ? `${categoryDescription.replace(/[.\s]+$/, "")}. ` : ""}Shop ${currentCategoryName} in Kigali at DreamNest. Same-day delivery in Kigali, upcountry by arrangement.`
    : "Shop DreamNest in Kigali: 100% cotton bedsheets and towels, duvet sets, memory foam pillows, storage boxes and home decor. Same-day delivery in Kigali.";
  const seoKeywords = "bedding Kigali, premium bedding Rwanda, home decor Rwanda, home decor Kigali, bedroom sets Kigali, pillows Kigali, storage box Kigali";

  const clearAll = () => {
    setSearch("");
    setPriceBand("all");
    setInStockOnly(false);
    setSearchParams({});
  };

  const filterPanel = (
    <div className="space-y-8">
      <div>
        <p className="mb-3 font-brand text-[11px] uppercase tracking-[0.24em] text-muted-foreground">Price</p>
        <div className="flex flex-col gap-2">
          {PRICE_BANDS.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => setPriceBand(b.id)}
              className={cn("flex items-center justify-between border px-4 py-3 text-left text-sm", priceBand === b.id ? "border-foreground" : "border-border")}
            >
              {b.label}
              {priceBand === b.id && <span className="h-1.5 w-1.5 rounded-full bg-foreground" />}
            </button>
          ))}
        </div>
      </div>
      <label className="flex items-center justify-between border-t pt-6 text-sm">
        In stock only
        <Switch checked={inStockOnly} onCheckedChange={setInStockOnly} />
      </label>
      {filtersActive && (
        <button type="button" onClick={() => { setPriceBand("all"); setInStockOnly(false); }} className="text-sm underline underline-offset-4">
          Clear filters
        </button>
      )}
    </div>
  );

  return (
    <PublicLayout>
      <SEO
        title={seoTitle}
        description={seoDesc}
        keywords={seoKeywords}
        // A category that doesn't exist shows the whole shop, so it counts as the shop page.
        canonical={categorySlug && categories && !currentCategory ? canonicalUrl("/shop") : undefined}
        noindex={emptyCategory}
      />

      {/* Title */}
      <div className="container mx-auto px-4 pt-6 pb-5 sm:pt-10 lg:pt-14">
        <p className="font-brand text-[11px] uppercase tracking-[0.32em] text-[#A9824A]">The collection</p>
        <h1 className="mt-2 font-serif text-3xl sm:text-4xl lg:text-5xl">{currentCategoryName ?? "Shop all"}</h1>
        <p className={cn("mt-3 max-w-2xl text-muted-foreground", !categoryDescription && "hidden sm:block")}>
          {categoryDescription || "Premium bedding and home décor, chosen for Kigali homes. Same-day delivery in Kigali, upcountry by arrangement, or see it in our showroom."}
        </p>
      </div>

      {/* Sticky category chips */}
      <div className="sticky top-20 z-30 border-y bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80 lg:top-24">
        <div className="container mx-auto flex gap-2 overflow-x-auto px-4 py-3 [scrollbar-width:none]">
          {/* Real links, so Google can follow them to each category */}
          <Link to="/shop" className={cn(CHIP, !categorySlug ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background hover:border-foreground/40")}>
            All
          </Link>
          {categories?.map((cat: any) => (
            <Link
              key={cat.id}
              to={`/shop?category=${encodeURIComponent(cat.slug)}`}
              className={cn(CHIP, categorySlug === cat.slug ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background hover:border-foreground/40")}
            >
              {cat.name}
            </Link>
          ))}
        </div>
      </div>

      <div className="container mx-auto px-4 py-6 lg:py-8">
        {/* Toolbar */}
        <div className="mb-6 flex flex-wrap items-center gap-3 lg:mb-8">
          <div className="relative order-last w-full sm:order-none sm:w-64">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              placeholder="Search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-10 w-full border border-border bg-background pl-9 pr-8 text-sm outline-none focus:border-foreground/40"
            />
            {search && (
              <button type="button" aria-label="Clear search" onClick={() => setSearch("")} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <Sheet>
            <SheetTrigger asChild>
              <button type="button" className="inline-flex h-10 items-center gap-2 border border-border px-4 font-brand text-[11px] uppercase tracking-[0.2em] hover:border-foreground/40">
                <SlidersHorizontal className="h-3.5 w-3.5" /> Filter{filtersActive ? " •" : ""}
              </button>
            </SheetTrigger>
            <SheetContent side="left" className="w-[88vw] max-w-sm">
              <SheetHeader>
                <SheetTitle className="font-serif text-2xl font-normal">Filter</SheetTitle>
              </SheetHeader>
              <div className="mt-8">{filterPanel}</div>
            </SheetContent>
          </Sheet>

          <p className="ml-auto font-brand text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
            {isLoading ? "" : `${shown.length} ${shown.length === 1 ? "piece" : "pieces"}`}
          </p>

          <div className="flex h-10 items-center border border-border" role="group" aria-label="Photo size">
            <button type="button" aria-label="More pieces per row" aria-pressed={!large} onClick={() => setLarge(false)} className={cn("flex h-full w-10 items-center justify-center", !large ? "bg-primary text-primary-foreground" : "text-muted-foreground")}>
              <LayoutGrid className="h-4 w-4" />
            </button>
            <button type="button" aria-label="Larger photos" aria-pressed={large} onClick={() => setLarge(true)} className={cn("flex h-full w-10 items-center justify-center", large ? "bg-primary text-primary-foreground" : "text-muted-foreground")}>
              <Square className="h-4 w-4" />
            </button>
          </div>

          <Select value={sortBy} onValueChange={setSortBy}>
            <SelectTrigger className="h-10 w-[150px] rounded-none font-brand text-[11px] uppercase tracking-[0.16em]">
              <SelectValue placeholder="Sort" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="newest">Newest</SelectItem>
              <SelectItem value="price_asc">Price: low to high</SelectItem>
              <SelectItem value="price_desc">Price: high to low</SelectItem>
              <SelectItem value="name">Name</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Grid: 2 columns on phones */}
        {isLoading ? (
          <div className="grid grid-cols-2 gap-x-3 gap-y-8 md:grid-cols-3 md:gap-x-6 lg:grid-cols-4">
            {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => <ProductCardSkeleton key={i} />)}
          </div>
        ) : shown.length > 0 ? (
          <div className={cn("grid gap-x-3 gap-y-8 md:gap-x-6", large ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 lg:gap-x-8" : "grid-cols-2 md:grid-cols-3 lg:grid-cols-4")}>
            {shown.map((product, i) => (
              <Fragment key={product.id}>
                <ProductCard product={product} large={large} />
                {i === 6 && shown.length > 8 && <HelpTile href={whatsappChatUrl(whatsapp, "Hello DreamNest! Could you help me choose? My bed size is: ")} />}
              </Fragment>
            ))}
          </div>
        ) : (
          <div className="py-20 text-center">
            <p className="font-serif text-2xl text-muted-foreground">{emptyCategory ? "New pieces are coming soon" : "Nothing found"}</p>
            <button type="button" onClick={clearAll} className="mt-5 border border-foreground px-6 py-3 font-brand text-[11px] uppercase tracking-[0.22em]">
              {emptyCategory ? "See the whole shop" : "Clear filters"}
            </button>
          </div>
        )}
      </div>
    </PublicLayout>
  );
}
