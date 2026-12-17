import { Link } from "react-router-dom";
import { Heart } from "lucide-react";
import { cn, visibleImages } from "@/lib/utils";
import { PriceTag } from "@/components/product/VariantPicker";
import { ShareButton } from "@/components/product/WhatsAppActions";
import { useWishlist } from "@/hooks/useWishlist";
import { formatRwf, productUrl } from "@/lib/whatsapp";

export interface ProductCardData {
  id: string;
  name: string;
  slug: string;
  price: number;
  compare_at_price?: number | null;
  images?: string[] | null;
  hidden_images?: string[] | null;
  stock_quantity?: number | null;
  low_stock_threshold?: number | null;
  categories?: { name: string } | null;
}

export const formatPrice = (price: number) =>
  new Intl.NumberFormat("en-RW", { style: "currency", currency: "RWF", minimumFractionDigits: 0 }).format(price);

/** Boutique product card: tall photo, second photo on hover, heart + share, sold-out veil. */
export function ProductCard({ product, className }: { product: ProductCardData; className?: string }) {
  const { isSaved, toggle } = useWishlist();
  const imgs = visibleImages(product);
  const saved = isSaved(product.id);
  const soldOut = product.stock_quantity != null && product.stock_quantity <= 0;
  const lowStock =
    !soldOut &&
    product.stock_quantity != null &&
    product.low_stock_threshold != null &&
    product.stock_quantity <= product.low_stock_threshold;

  return (
    <Link to={`/product/${product.slug}`} className={cn("group block", className)}>
      <div className="relative aspect-[4/5] overflow-hidden bg-linen">
        {imgs[0] ? (
          <>
            <img
              src={imgs[0]}
              alt={product.name}
              loading="lazy"
              className={cn(
                "absolute inset-0 h-full w-full object-cover transition-all duration-700 group-hover:scale-[1.03]",
                imgs[1] && "md:group-hover:opacity-0",
              )}
            />
            {imgs[1] && (
              <img
                src={imgs[1]}
                alt=""
                aria-hidden="true"
                loading="lazy"
                className="absolute inset-0 hidden h-full w-full object-cover opacity-0 transition-opacity duration-700 md:block md:group-hover:opacity-100"
              />
            )}
          </>
        ) : (
          <div className="flex h-full w-full items-center justify-center font-serif text-lg text-muted-foreground">DreamNest</div>
        )}

        <div className="absolute right-2.5 top-2.5 flex flex-col gap-2">
          <button
            type="button"
            aria-label={saved ? "Remove from wishlist" : "Save to wishlist"}
            aria-pressed={saved}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              toggle(product.id);
            }}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/90 text-[#2C2C2A] shadow-sm backdrop-blur transition hover:bg-white"
          >
            <Heart className={cn("h-4 w-4", saved && "fill-[#C17A5A] text-[#C17A5A]")} />
          </button>
          <ShareButton
            iconOnly
            title={product.name}
            text={`${product.name} — ${formatRwf(product.price)} at DreamNest`}
            url={productUrl(product.slug)}
            label={`Share ${product.name}`}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/90 text-[#2C2C2A] shadow-sm backdrop-blur transition hover:bg-white"
          />
        </div>

        {soldOut && (
          <div className="absolute inset-x-0 bottom-0 bg-[#2C2C2A]/75 py-1.5 text-center font-brand text-[10px] uppercase tracking-[0.28em] text-white">
            Sold out
          </div>
        )}
        {lowStock && (
          <div className="absolute left-2.5 top-2.5 bg-background/90 px-2 py-1 font-brand text-[10px] uppercase tracking-[0.2em] text-foreground">
            Last few
          </div>
        )}
      </div>

      <div className="pt-3 space-y-1">
        {product.categories?.name && (
          <p className="font-brand text-[10px] uppercase tracking-[0.24em] text-muted-foreground">{product.categories.name}</p>
        )}
        <h3 className="font-serif text-base leading-snug sm:text-lg group-hover:text-warm-brown transition-colors">{product.name}</h3>
        <PriceTag size="sm" price={product.price} compareAtPrice={product.compare_at_price ?? null} format={formatPrice} />
      </div>
    </Link>
  );
}

export function ProductCardSkeleton() {
  return (
    <div className="animate-pulse space-y-3">
      <div className="aspect-[4/5] bg-muted" />
      <div className="h-3 w-1/3 bg-muted" />
      <div className="h-4 w-3/4 bg-muted" />
      <div className="h-4 w-1/2 bg-muted" />
    </div>
  );
}
