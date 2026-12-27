import type { StudioProduct } from "@/hooks/useStudioProducts";
import { type PostPurpose, withPurpose } from "./postPurpose";
import { posterPricing } from "./templates/posterPrice";
import { shortDay } from "./postDates";
import { emptyDraft, type PosterDraft } from "./posterDraft";

/** One row of studio_product_activity(): only products that are on the website. */
export interface ProductActivity {
  product_id: string;
  created_at: string;
  last_post: string | null;
  planned: boolean;
  /** Last time it came back after the whole shop had none, in the past 30 days. */
  restocked_at: string | null;
  /** Plenty in stock and few sold in the past 30 days. */
  slow: boolean;
}

export interface PostIdea {
  product: StudioProduct;
  purpose: PostPurpose;
  reason: string;
}

const DAY = 86_400_000;
/** A product rests this long after a post. */
const REST_DAYS = 14;
const NEW_DAYS = 30;
const MAX_PER_REASON = 2;

interface Options {
  now?: Date;
  max?: number;
  /** Also offer products without a special reason, once the others are used. */
  fill?: boolean;
}

/** Products worth a post now, with a mix of reasons. The longest without a post comes first within each reason. */
export function postIdeas(
  products: StudioProduct[],
  activity: ProductActivity[],
  { now = new Date(), max = 5, fill = false }: Options = {},
): PostIdea[] {
  const known = new Map(activity.map((a) => [a.product_id, a]));
  const daysSince = (at: string) => Math.floor((now.getTime() - new Date(at).getTime()) / DAY);

  const ideas = products.flatMap((product) => {
    const a = known.get(product.id);
    const { now: price, websitePct, upTo } = posterPricing(product.prices ?? [], { sale: true });
    if (!a || a.planned || !product.stock || !price) return [];
    const idea = (rank: number, purpose: PostPurpose, reason: string) => [
      { rank, waiting: a.last_post ?? "", idea: { product, purpose, reason } },
    ];
    const isNew = daysSince(a.created_at) < NEW_DAYS;
    const lastPost = a.last_post ? `no post for ${daysSince(a.last_post)} days` : "never posted";

    if (a.restocked_at && !isNew && (!a.last_post || a.last_post < a.restocked_at))
      return idea(0, "restock", `Back in stock since ${shortDay(a.restocked_at)}`);
    if (a.last_post && daysSince(a.last_post) < REST_DAYS) return [];
    if (isNew && !a.last_post) return idea(1, "new", "New and never posted");
    if (websitePct) return idea(2, "sale", `${upTo ? "Up to " : ""}${websitePct}% off on the website, ${lastPost}`);
    if (a.slow) return idea(3, "show", `Plenty of stock, few sales, ${lastPost}`);
    if (fill) return idea(4, "show", lastPost[0].toUpperCase() + lastPost.slice(1));
    return [];
  });
  ideas.sort((a, b) => a.rank - b.rank || a.waiting.localeCompare(b.waiting));

  const used: Record<number, number> = {};
  const first = ideas.filter(({ rank }) => (used[rank] = (used[rank] ?? 0) + 1) <= MAX_PER_REASON);
  return [...first, ...ideas.filter((i) => !first.includes(i))].slice(0, max).map(({ idea }) => idea);
}

/** The poster to start from for an idea. */
export function draftForIdea({ product, purpose }: PostIdea): PosterDraft {
  const empty = emptyDraft();
  return {
    ...empty,
    productId: product.id,
    mainImageUrl: product.images?.[0] ?? null,
    purpose,
    overlays: withPurpose(empty.overlays, purpose),
  };
}
