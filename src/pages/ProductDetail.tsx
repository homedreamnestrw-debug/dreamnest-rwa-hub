import { useParams, Link, useNavigate } from "react-router-dom";
import { formatRwfPrice } from "@/lib/money";
import { formatPriceRange, priceRange, variantsMatching } from "@/lib/priceRange";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PublicLayout } from "@/components/layout/PublicLayout";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useCart } from "@/hooks/useCart";
import { useWishlist } from "@/hooks/useWishlist";
import { useState, useEffect } from "react";
import { toast } from "sonner";
import { ChevronDown, Heart, Minus, Plus, ShoppingCart, Star } from "lucide-react";
import { ReviewForm } from "@/components/product/ReviewForm";
import { useShopEnabled } from "@/hooks/useShopEnabled";
import { ComingSoon } from "@/components/layout/ComingSoon";
import { SEO } from "@/components/SEO";
import { FeaturedProducts } from "@/components/product/FeaturedProducts";
import { pickLocalizedDescription } from "@/lib/studioLanguage";
import { visibleImages } from "@/lib/utils";
import { VariantPicker, PriceTag } from "@/components/product/VariantPicker";
import { ProductDetailSections } from "@/components/product/ProductDetailSections";
import { WhatsAppOrderLink, ShareButton } from "@/components/product/WhatsAppActions";
import { productUrl } from "@/lib/whatsapp";

export default function ProductDetail() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [quantity, setQuantity] = useState(1);
  const [selectedImage, setSelectedImage] = useState(0);
  const queryClient = useQueryClient();
  const { addItem } = useCart();
  const { shopEnabled, isLoading: shopLoading } = useShopEnabled();

  if (!shopLoading && !shopEnabled) return <ComingSoon />;

  const { data: product, isLoading, isError } = useQuery({
    queryKey: ["product", slug],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("products")
        .select("id, name, slug, description, price, compare_at_price, sku, images, hidden_images, stock_quantity, low_stock_threshold, category_id, tax_enabled, is_active, is_online, featured, variant_attributes, created_at, updated_at, categories(name, slug)")
        .eq("slug", slug!)
        .maybeSingle();
      // A failed request is not a missing product: retry instead of saying "not found".
      if (error) throw error;
      if (data && (!(data as any).is_active || !(data as any).is_online)) return null;
      return data;
    },
    enabled: !!slug,
  });

  // Fetched on its own so the page still works if these columns are missing.
  const { data: detailLists } = useQuery({
    queryKey: ["product-detail-lists", product?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("products")
        .select("key_features, whats_included")
        .eq("id", product!.id)
        .maybeSingle();
      if (error) return null;
      return data;
    },
    enabled: !!product?.id,
  });

  const { data: reviews } = useQuery({
    queryKey: ["reviews", product?.id],
    queryFn: async () => {
      // Shoppers can't read other people's profiles, and asking for the names makes the whole request fail.
      const { data } = await supabase
        .from("reviews")
        .select("id, rating, comment, created_at")
        .eq("product_id", product!.id)
        .eq("is_approved", true)
        .order("created_at", { ascending: false });
      return data ?? [];
    },
    enabled: !!product?.id,
  });

  const { data: variants, isLoading: variantsLoading } = useQuery({
    queryKey: ["variants", product?.id],
    queryFn: async () => {
      // Read through an RPC: guests can't read variant stock columns directly.
      // The function returns active variants with one available quantity each.
      const { data, error } = await supabase.rpc("get_product_variants", { p_product_id: product!.id });
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!product?.id,
  });

  const optionsSchema: Record<string, string[]> =
    (product as any)?.variant_attributes && typeof (product as any).variant_attributes === "object"
      ? ((product as any).variant_attributes as Record<string, string[]>)
      : {};
  // Ignore option groups that have no values.
  const optionNames = Object.keys(optionsSchema).filter((n) => (optionsSchema[n] ?? []).length > 0);
  const hasVariants = optionNames.length > 0 && (variants?.length ?? 0) > 0;

  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({});
  const [reviewsOpen, setReviewsOpen] = useState(false);

  // Reset selection when product changes
  useEffect(() => {
    setSelectedOptions({});
  }, [product?.id]);

  const matchedVariant = hasVariants
    ? variants!.find((v: any) =>
        optionNames.every((n) => (v.attributes ?? {})[n] === selectedOptions[n])
      )
    : null;

  const displayImages = product ? visibleImages(product as any) : [];

  // When a variant with its own image is selected, switch the gallery to that image
  // Image linked to the current selection: the exact variant's image, or, while
  // the customer has only picked some options (e.g. a colour but no size yet),
  // the first variant matching those picks that has an image.
  const selectionImage: string | null = (() => {
    if (!hasVariants) return null;
    if ((matchedVariant as any)?.image_url) return (matchedVariant as any).image_url;
    const picked = Object.entries(selectedOptions).filter(([, v]) => !!v);
    if (picked.length === 0) return null;
    const hit = variants!.find(
      (v: any) => v.image_url && picked.every(([n, val]) => (v.attributes ?? {})[n] === val)
    ) as any;
    return hit?.image_url ?? null;
  })();
  // A linked image that isn't in the gallery (e.g. hidden from it) is shown directly.
  const [overrideImage, setOverrideImage] = useState<string | null>(null);

  useEffect(() => {
    if (!selectionImage) return;
    const idx = displayImages.indexOf(selectionImage);
    if (idx >= 0) {
      setSelectedImage(idx);
      setOverrideImage(null);
    } else {
      setOverrideImage(selectionImage);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectionImage, product?.id]);

  useEffect(() => {
    setSelectedImage(0);
    setOverrideImage(null);
  }, [product?.id]);

  // Until every option is picked, show the prices still possible: the full range
  // at first, narrowing as the customer picks (e.g. one price once a size is chosen).
  const openVariants = hasVariants && !matchedVariant ? variantsMatching(variants!, selectedOptions) : [];
  const shownVariants = matchedVariant ? [matchedVariant] : openVariants.length > 0 ? openVariants : hasVariants ? variants! : [];
  const shownRange = priceRange(product?.price ?? 0, shownVariants);
  const fullRange = priceRange(product?.price ?? 0, hasVariants ? variants : null);
  const effectivePrice = shownRange.min;
  // A variant's own "was" price wins. A variant with its own selling price but no
  // "was" price is not on sale, so the product's "was" price only applies when
  // the variant sells at the product price.
  const compareAtOf = (v: any): number | null =>
    v.compare_at_price ?? (v.price_override == null ? (product as any)?.compare_at_price ?? null : null);
  // Before the choice is complete, only show a "was" price every open option shares.
  const effectiveCompareAt: number | null = hasVariants
    ? (shownVariants.every((v) => compareAtOf(v) === compareAtOf(shownVariants[0])) ? compareAtOf(shownVariants[0]) : null)
    : (product as any)?.compare_at_price ?? null;
  const effectiveStock = hasVariants
    ? (matchedVariant?.stock_quantity ?? 0)
    : (product?.stock_quantity ?? 0);


  const formatPrice = (price: number) =>
    formatRwfPrice(price);

  const addToCart = async () => {
    if (!product) return;
    if (hasVariants && !matchedVariant) {
      toast.error(`Please choose ${optionNames.join(" and ")}`);
      return;
    }
    if (effectiveStock <= 0) {
      toast.error("This item is out of stock");
      return;
    }
    if (quantity > effectiveStock) {
      toast.error(`Only ${effectiveStock} available in stock`);
      return;
    }
    const added = await addItem(
      {
        id: product.id,
        name: product.name,
        price: product.price,
        slug: product.slug,
        images: product.images,
        stock_quantity: product.stock_quantity,
      },
      quantity,
      matchedVariant
        ? {
            id: matchedVariant.id,
            variant_name: matchedVariant.variant_name,
            price_override: matchedVariant.price_override ?? null,
            attributes: (matchedVariant.attributes ?? null) as Record<string, string> | null,
            sku: matchedVariant.sku ?? null,
          }
        : null,
      hasVariants ? effectiveStock : undefined,
    );
    if (added) toast.success("Added to cart!");
  };

  const buyNow = async () => {
    if (!product) return;
    if (hasVariants && !matchedVariant) {
      toast.error(`Please choose ${optionNames.join(" and ")}`);
      return;
    }
    if (effectiveStock <= 0) {
      toast.error("This item is out of stock");
      return;
    }
    if (quantity > effectiveStock) {
      toast.error(`Only ${effectiveStock} available in stock`);
      return;
    }
    const added = await addItem(
      {
        id: product.id,
        name: product.name,
        price: product.price,
        slug: product.slug,
        images: product.images,
        stock_quantity: product.stock_quantity,
      },
      quantity,
      matchedVariant
        ? {
            id: matchedVariant.id,
            variant_name: matchedVariant.variant_name,
            price_override: matchedVariant.price_override ?? null,
            attributes: (matchedVariant.attributes ?? null) as Record<string, string> | null,
            sku: matchedVariant.sku ?? null,
          }
        : null,
      hasVariants ? effectiveStock : undefined,
    );
    if (added) navigate("/checkout");
  };

  const wishlist = useWishlist();
  const addToWishlist = () => wishlist.toggle(product!.id);

  if (isLoading) {
    return (
      <PublicLayout>
        <div className="container mx-auto px-4 py-20">
          <div className="animate-pulse grid grid-cols-1 lg:grid-cols-2 gap-12">
            <div className="aspect-square bg-muted rounded-lg" />
            <div className="space-y-6">
              <div className="h-8 bg-muted rounded w-3/4" />
              <div className="h-6 bg-muted rounded w-1/4" />
              <div className="h-20 bg-muted rounded" />
            </div>
          </div>
        </div>
      </PublicLayout>
    );
  }

  if (!product) {
    return (
      <PublicLayout>
        {/* Only a product that is really gone may be dropped from Google. */}
        {!isError && <SEO title="Product not found | DreamNest" description="This product is no longer available." noindex />}
        <div className="container mx-auto px-4 py-20 text-center">
          <h1 className="text-3xl font-serif mb-4">{isError ? "This product could not be loaded" : "Product Not Found"}</h1>
          {isError && <p className="mb-4 text-muted-foreground">Please check your connection and refresh the page.</p>}
          <Link to="/shop"><Button variant="outline">Back to Shop</Button></Link>
        </div>
      </PublicLayout>
    );
  }

  const avgRating = reviews && reviews.length > 0
    ? (reviews.reduce((sum: number, r: any) => sum + r.rating, 0) / reviews.length).toFixed(1)
    : null;

  const localizedDescription = pickLocalizedDescription(product as any);
  const productImage = displayImages[0];
  const categoryName = product.categories?.name ?? "home decor";
  const seoDesc = localizedDescription
    ? localizedDescription.replace(/<[^>]*>/g, "").slice(0, 160)
    : `Buy ${product.name} at DreamNest — premium bedding Kigali, ${categoryName} in Rwanda. Same-day delivery in Kigali.`;
  const seoKeywords = `${product.name}, ${categoryName} Kigali, bedding Kigali, premium bedding Rwanda, home decor Rwanda, DreamNest`;
  const jsonLd = {
    "@context": "https://schema.org/",
    "@type": "Product",
    name: product.name,
    image: displayImages,
    description: seoDesc,
    sku: product.sku ?? undefined,
    category: product.categories?.name,
    offers: {
      ...(fullRange.max > fullRange.min
        ? { "@type": "AggregateOffer", lowPrice: fullRange.min, highPrice: fullRange.max, offerCount: variants!.length }
        : { "@type": "Offer", price: fullRange.min }),
      priceCurrency: "RWF",
      availability: product.stock_quantity > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
    },
    ...(avgRating && reviews && reviews.length > 0
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: avgRating,
            reviewCount: reviews.length,
          },
        }
      : {}),
  };

  return (
    <PublicLayout>
      <SEO
        title={`${product.name} — DreamNest Kigali, Rwanda`}
        description={seoDesc}
        keywords={seoKeywords}
        image={productImage}
        type="product"
        jsonLd={jsonLd}
      />
      <div className="container mx-auto px-4 py-10">
        {/* Breadcrumb */}
        <nav className="flex items-center gap-2 text-sm text-muted-foreground mb-8">
          <Link to="/" className="hover:text-foreground">Home</Link>
          <span>/</span>
          <Link to="/shop" className="hover:text-foreground">Shop</Link>
          {product.categories && (
            <>
              <span>/</span>
              <Link to={`/shop?category=${product.categories.slug}`} className="hover:text-foreground">{product.categories.name}</Link>
            </>
          )}
          <span>/</span>
          <span className="text-foreground">{product.name}</span>
        </nav>

        <div className="grid grid-cols-1 gap-12 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:items-start">
          {/* Images: on large screens every photo is laid out in a 2-column grid,
              with the photo for the chosen colour/option moved to the front. */}
          {(() => {
            const current = overrideImage ?? displayImages[selectedImage];
            const ordered: string[] = current
              ? [current, ...displayImages.filter((img: string) => img !== current)]
              : displayImages;
            if (ordered.length === 0) return null;
            return (
              <div className="hidden lg:grid grid-cols-2 gap-3">
                {ordered.map((img: string, i: number) => (
                  <div
                    key={img}
                    className={`overflow-hidden rounded-2xl bg-muted ${
                      i === 0 && ordered.length % 2 === 1 ? "col-span-2 aspect-[4/3]" : "aspect-square"
                    }`}
                  >
                    <img
                      src={img}
                      alt={i === 0 ? product.name : ""}
                      loading={i < 2 ? "eager" : "lazy"}
                      className="h-full w-full object-cover animate-in fade-in duration-300"
                    />
                  </div>
                ))}
              </div>
            );
          })()}
          <div className={`space-y-4 ${displayImages.length > 0 || overrideImage ? "lg:hidden" : ""}`}>
            <div className="aspect-square rounded-2xl overflow-hidden bg-muted">
              {overrideImage || displayImages[selectedImage] ? (
                <img
                  key={overrideImage ?? displayImages[selectedImage]}
                  src={overrideImage ?? displayImages[selectedImage]}
                  alt={product.name}
                  className="w-full h-full object-cover animate-in fade-in duration-300"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-muted-foreground font-serif text-2xl">DreamNest</div>
              )}
            </div>
            {displayImages.length > 1 && (
              <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 snap-x [scrollbar-width:thin]">
                {displayImages.map((img: string, i: number) => {
                  const active = !overrideImage && i === selectedImage;
                  return (
                    <button
                      key={i}
                      type="button"
                      aria-label={`Show image ${i + 1}`}
                      aria-current={active}
                      onClick={() => { setSelectedImage(i); setOverrideImage(null); }}
                      className={`relative h-16 w-16 sm:h-20 sm:w-20 shrink-0 snap-start rounded-md overflow-hidden bg-muted transition-all ${
                        active ? "ring-[1.5px] ring-foreground ring-offset-2 ring-offset-background" : "opacity-70 hover:opacity-100"
                      }`}
                    >
                      <img src={img} alt="" loading="lazy" className="h-full w-full object-cover" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Info */}
          <div className="space-y-6 lg:sticky lg:top-28">
            <div>
              {product.categories && (
                <p className="text-sm uppercase tracking-[0.15em] text-muted-foreground mb-2">{product.categories.name}</p>
              )}
              <h1 className="font-brand text-3xl font-normal leading-tight lg:text-4xl">{product.name}</h1>
            </div>

            {avgRating && (
              <div className="flex items-center gap-2">
                <div className="flex">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Star key={s} className={`h-4 w-4 ${s <= Math.round(Number(avgRating)) ? "fill-soft-gold text-soft-gold" : "text-muted"}`} />
                  ))}
                </div>
                <a
                  href="#reviews"
                  onClick={() => setReviewsOpen(true)}
                  className="text-sm text-muted-foreground underline-offset-4 hover:underline"
                >
                  {avgRating} ({reviews?.length} reviews)
                </a>
              </div>
            )}

            {optionNames.length > 0 && variantsLoading ? (
              <div className="h-9 w-48 animate-pulse rounded bg-muted" aria-hidden="true" />
            ) : (
              <PriceTag price={shownRange.min} maxPrice={shownRange.max} compareAtPrice={effectiveCompareAt} format={formatPrice} />
            )}

            {hasVariants && (
              <VariantPicker
                optionNames={optionNames}
                optionsSchema={optionsSchema}
                variants={variants as any[]}
                selectedOptions={selectedOptions}
                onSelect={(opt, val) => setSelectedOptions({ ...selectedOptions, [opt]: val })}
              />
            )}

            {/* Quantity + Add to Cart */}
            <div className="flex items-center gap-4 pt-4">
              <div className="flex items-center border rounded-md">
                <Button variant="ghost" size="icon" className="h-10 w-10" onClick={() => setQuantity(Math.max(1, quantity - 1))} disabled={effectiveStock <= 0}>
                  <Minus className="h-4 w-4" />
                </Button>
                <span className="w-12 text-center font-medium">{quantity}</span>
                <Button variant="ghost" size="icon" className="h-10 w-10" onClick={() => setQuantity(Math.min(effectiveStock, quantity + 1))} disabled={effectiveStock <= 0 || quantity >= effectiveStock}>
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
              <Button
                className="flex-1"
                size="lg"
                disabled={effectiveStock <= 0 || (hasVariants && !matchedVariant)}
                onClick={addToCart}
              >
                <ShoppingCart className="mr-2 h-5 w-5" />
                {hasVariants && !matchedVariant
                  ? `Select ${optionNames.join(" & ")}`
                  : effectiveStock <= 0
                  ? "Out of Stock"
                  : "Add to Cart"}
              </Button>
              <Button variant="outline" size="icon" className="h-11 w-11" onClick={addToWishlist} aria-label={wishlist.isSaved(product.id) ? "Remove from wishlist" : "Save to wishlist"}>
                <Heart className={`h-5 w-5 ${wishlist.isSaved(product.id) ? "fill-[#C17A5A] text-[#C17A5A]" : ""}`} />
              </Button>
            </div>

            <Button
              variant="secondary"
              className="w-full"
              size="lg"
              disabled={effectiveStock <= 0 || (hasVariants && !matchedVariant)}
              onClick={buyNow}
            >
              Buy It Now
            </Button>

            <div className="space-y-3 pt-1">
              <WhatsAppOrderLink
                kind="product"
                disabled={effectiveStock <= 0 || (hasVariants && !matchedVariant)}
                disabledHint={hasVariants && !matchedVariant ? `Please select ${optionNames.join(" & ")} first` : "This item is out of stock"}
                lines={[{
                  product_id: product.id,
                  variant_id: matchedVariant?.id ?? null,
                  name: product.name,
                  variant_name: matchedVariant?.variant_name ?? null,
                  quantity,
                  unit_price: effectivePrice,
                  slug: product.slug,
                }]}
              />
              <div className="flex justify-center">
                <ShareButton
                  title={product.name}
                  text={`${product.name} — ${formatPriceRange(shownRange)} at DreamNest`}
                  url={productUrl(product.slug)}
                  className="inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.18em] text-muted-foreground hover:text-foreground transition-colors"
                />
              </div>
            </div>

            {effectiveStock > 0 && effectiveStock <= product.low_stock_threshold && (
              <p className="text-sm text-destructive">Only {effectiveStock} left in stock</p>
            )}

            {/* Description and detail lists sit below the buy options, so long
                descriptions never push the options and buttons out of view. */}
            {(localizedDescription || detailLists?.whats_included?.length || detailLists?.key_features?.length) ? (
              <div className="space-y-6 border-t border-foreground/10 pt-6">
                {localizedDescription && (
                  <p className="text-muted-foreground leading-relaxed whitespace-pre-line">{localizedDescription}</p>
                )}

                <ProductDetailSections
                  whatsIncluded={detailLists?.whats_included}
                  keyFeatures={detailLists?.key_features}
                />
              </div>
            ) : null}

            {(matchedVariant?.sku || product.sku) && (
              <p className="text-xs text-muted-foreground">SKU: {matchedVariant?.sku || product.sku}</p>
            )}
          </div>
        </div>

        {/* Reviews: one quiet section, closed until the shopper opens it */}
        <section id="reviews" className="mt-16 scroll-mt-28 border-y border-foreground/10">
          <button
            type="button"
            aria-expanded={reviewsOpen}
            aria-controls="reviews-panel"
            onClick={() => setReviewsOpen((o) => !o)}
            className="flex w-full items-center justify-between gap-4 py-6 text-left"
          >
            <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="font-serif text-2xl">Reviews</span>
              {avgRating ? (
                <span className="flex items-center gap-2 text-sm text-muted-foreground">
                  <span className="flex">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Star key={s} className={`h-3.5 w-3.5 ${s <= Math.round(Number(avgRating)) ? "fill-[#D4AC6A] text-[#D4AC6A]" : "text-foreground/20"}`} />
                    ))}
                  </span>
                  {avgRating} · {reviews!.length} {reviews!.length === 1 ? "review" : "reviews"}
                </span>
              ) : (
                <span className="text-sm text-muted-foreground">No reviews yet</span>
              )}
            </span>
            <ChevronDown className={`h-5 w-5 shrink-0 text-muted-foreground transition-transform duration-300 ${reviewsOpen ? "rotate-180" : ""}`} />
          </button>

          {reviewsOpen && (
            <div id="reviews-panel" className="grid gap-10 pb-10 animate-in fade-in slide-in-from-top-1 duration-300 lg:grid-cols-[16rem_minmax(0,1fr)]">
              {/* Summary */}
              <div className="space-y-4">
                {avgRating ? (
                  <div className="rounded-2xl bg-white p-6 text-center shadow-[0_1px_2px_rgba(58,34,22,0.04)] ring-1 ring-[#3A2216]/[0.06]">
                    <p className="font-brand text-5xl font-light">{avgRating}</p>
                    <div className="mt-2 flex justify-center">
                      {[1, 2, 3, 4, 5].map((s) => (
                        <Star key={s} className={`h-4 w-4 ${s <= Math.round(Number(avgRating)) ? "fill-[#D4AC6A] text-[#D4AC6A]" : "text-foreground/20"}`} />
                      ))}
                    </div>
                    <p className="mt-2 text-xs uppercase tracking-[0.18em] text-muted-foreground">
                      {reviews!.length} {reviews!.length === 1 ? "review" : "reviews"}
                    </p>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">Be the first to share how this piece feels at home.</p>
                )}
                {!user && (
                  <Link
                    to="/auth/login"
                    className="inline-block border-b border-[#A9824A] pb-0.5 font-brand text-[11px] uppercase tracking-[0.22em] hover:text-[#A9824A]"
                  >
                    Sign in to write a review
                  </Link>
                )}
              </div>

              {/* List + form */}
              <div className="space-y-4">
                {(reviews ?? []).map((review: any) => {
                  const name = "Customer";
                  return (
                    <article key={review.id} className="rounded-2xl bg-white p-5 shadow-[0_1px_2px_rgba(58,34,22,0.04)] ring-1 ring-[#3A2216]/[0.06]">
                      <div className="flex items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F3E6C8] font-brand text-sm font-medium text-[#6B4A1E]">
                          {name.trim().charAt(0).toUpperCase() || "C"}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{name}</p>
                          <div className="flex items-center gap-2">
                            <span className="flex">
                              {[1, 2, 3, 4, 5].map((s) => (
                                <Star key={s} className={`h-3 w-3 ${s <= review.rating ? "fill-[#D4AC6A] text-[#D4AC6A]" : "text-foreground/20"}`} />
                              ))}
                            </span>
                            {review.created_at && (
                              <span className="text-xs text-muted-foreground">
                                {new Date(review.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      {review.comment && <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{review.comment}</p>}
                    </article>
                  );
                })}

                {user && product && (
                  <ReviewForm
                    productId={product.id}
                    userId={user.id}
                    title={reviews && reviews.length > 0 ? "Write a review" : "Be the first to review"}
                    onSubmitted={() => queryClient.invalidateQueries({ queryKey: ["reviews", product.id] })}
                  />
                )}
              </div>
            </div>
          )}
        </section>

        <FeaturedProducts excludeId={product.id} title="You May Also Like" />
      </div>
    </PublicLayout>
  );
}
