// Link previews for product pages.
// WhatsApp, Instagram and Facebook don't run JavaScript, so they only see index.html
// and show the generic DreamNest card. vercel.json sends those link-preview bots
// (only them) here, and we answer with the product's own photo, name and price.
// Shoppers in a browser never reach this function (in-app browsers such as
// Instagram's are not matched), so the page has no redirect.

const SITE = "https://www.dreamnestrw.com";
// Public (publishable) values, the same ones shipped in the website bundle.
const SUPABASE_URL = process.env.VITE_SUPABASE_URL || "https://mreuawvrjanwcolbathu.supabase.co";
const SUPABASE_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1yZXVhd3ZyamFud2NvbGJhdGh1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU2Njk5ODcsImV4cCI6MjA5MTI0NTk4N30.grwdXAyaTc-uY-vAUpIJ8y2L3clk0CxZQZbO4Do5GEI";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const rwf = (n: number) => `RWF ${Math.round(n).toLocaleString("en-US")}`;

interface ProductRow {
  name: string;
  slug: string;
  price: number;
  compare_at_price: number | null;
  description: string | null;
  images: string[] | null;
  hidden_images: string[] | null;
  variant_attributes: Record<string, unknown> | null;
  product_variants: { price_override: number | null; is_active: boolean | null }[] | null;
}

/** Lowest and highest price across the options, as on the product page (src/lib/priceRange.ts). */
function priceRange(p: ProductRow): { min: number; max: number } {
  const hasOptions = Object.values(p.variant_attributes ?? {}).some((v) => Array.isArray(v) && v.length > 0);
  const prices = (hasOptions ? p.product_variants ?? [] : [])
    .filter((v) => v.is_active !== false)
    .map((v) => Number(v.price_override ?? p.price))
    .filter((n) => n > 0);
  return prices.length ? { min: Math.min(...prices), max: Math.max(...prices) } : { min: p.price, max: p.price };
}

function page(opts: { title: string; description: string; image: string; url: string; price?: number }) {
  const { title, description, image, url, price } = opts;
  return `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:site_name" content="DreamNest">
<meta property="og:type" content="${price != null ? "product" : "website"}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(image)}">
<meta property="og:image:alt" content="${esc(title)}">
${price != null ? `<meta property="product:price:amount" content="${price}">
<meta property="product:price:currency" content="RWF">` : ""}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${esc(image)}">
</head><body><a href="${esc(url)}">${esc(title)}</a></body></html>`;
}

export async function GET(request: Request): Promise<Response> {
  const reqUrl = new URL(request.url);
  const slug = (reqUrl.searchParams.get("slug") || "").slice(0, 200);
  const url = `${SITE}/product/${encodeURIComponent(slug)}`;
  const fallback = {
    title: "DreamNest — Premium Bedding & Home Decor in Kigali",
    description: "Premium bedding and home décor, delivered across Kigali.",
    image: `${SITE}/og-image.jpg`,
    url,
  };

  let html = page(fallback);
  try {
    const api =
      `${SUPABASE_URL}/rest/v1/products?select=name,slug,price,compare_at_price,description,images,hidden_images,variant_attributes,product_variants(price_override,is_active)` +
      `&slug=eq.${encodeURIComponent(slug)}&is_active=eq.true&is_online=eq.true&limit=1`;
    const res = await fetch(api, { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` } });
    if (res.ok) {
      const rows = (await res.json()) as ProductRow[];
      const p = rows[0];
      if (p) {
        const hidden = new Set(p.hidden_images ?? []);
        const image = (p.images ?? []).find((u) => !hidden.has(u)) || fallback.image;
        const { min, max } = priceRange(p);
        const shown = max > min ? `${rwf(min)} – ${Math.round(max).toLocaleString("en-US")}` : rwf(min);
        const onSale = min === p.price && max === p.price && p.compare_at_price != null && p.compare_at_price > p.price;
        const priceText = onSale ? `${rwf(p.price)} (was ${rwf(p.compare_at_price!)})` : shown;
        const blurb = (p.description || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 140);
        html = page({
          title: `${p.name} · ${shown}`,
          description: [priceText, blurb || "Premium bedding & home décor · Delivery across Kigali"].join(" · "),
          image,
          url,
          price: min,
        });
      }
    }
  } catch {
    // keep the generic card
  }

  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, s-maxage=600, stale-while-revalidate=86400",
    },
  });
}
