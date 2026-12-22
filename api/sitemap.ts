// The list of pages we ask Google to show: main pages, shop categories that have
// products online, and every product that is online. Served at /sitemap.xml (and the older
// /sitemap-dynamic.xml), so new products are listed without a website update.

const SITE = "https://www.dreamnestrw.com";
// Public (publishable) values, the same ones shipped in the website bundle.
const SUPABASE_URL = process.env.VITE_SUPABASE_URL || "https://mreuawvrjanwcolbathu.supabase.co";
const SUPABASE_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1yZXVhd3ZyamFud2NvbGJhdGh1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU2Njk5ODcsImV4cCI6MjA5MTI0NTk4N30.grwdXAyaTc-uY-vAUpIJ8y2L3clk0CxZQZbO4Do5GEI";

// Leave out anything robots.txt blocks (cart, checkout, account, sign-in).
const PAGES = ["/", "/shop", "/egift", "/about", "/contact", "/terms", "/privacy"];

interface ProductRow {
  slug: string;
  updated_at: string | null;
  categories?: { slug: string; is_active: boolean } | null;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function buildSitemap(products: ProductRow[]): string {
  // Only categories with something online: Google skips empty pages.
  const categories = [...new Set(products.flatMap((p) => (p.categories?.is_active ? [p.categories.slug] : [])))].sort();
  const entry = (path: string, lastmod?: string | null) =>
    `  <url><loc>${esc(SITE + path)}</loc>${lastmod ? `<lastmod>${lastmod.slice(0, 10)}</lastmod>` : ""}</url>`;
  const urls = [
    ...PAGES.map((p) => entry(p)),
    ...categories.map((slug) => entry(`/shop?category=${encodeURIComponent(slug)}`)),
    ...products.map((p) => entry(`/product/${encodeURIComponent(p.slug)}`, p.updated_at)),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
}

async function onlineProducts(): Promise<ProductRow[]> {
  const query = "products?select=slug,updated_at,categories(slug,is_active)&is_active=eq.true&is_online=eq.true&order=slug";
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${query}`, {
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
  });
  if (!res.ok) throw new Error(`Supabase ${res.status}`);
  return (await res.json()) as ProductRow[];
}

export async function GET(): Promise<Response> {
  try {
    return new Response(buildSitemap(await onlineProducts()), {
      headers: {
        "content-type": "application/xml; charset=utf-8",
        "cache-control": "public, s-maxage=3600, stale-while-revalidate=86400",
      },
    });
  } catch {
    // An error makes Google keep its last copy and retry; a short list would look like removed products.
    return new Response("Sitemap temporarily unavailable", { status: 503, headers: { "retry-after": "3600" } });
  }
}
