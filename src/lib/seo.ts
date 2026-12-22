/** The one web address search engines should use. The address without "www" forwards here (set in Vercel). */
export const SEO_SITE_URL = "https://www.dreamnestrw.com";

/**
 * The official address of a page for search engines. The same page can be opened
 * with or without "www" and with tracking codes (fbclid, utm_...); Google treats
 * each as a separate page unless they all name one address. Only the shop's
 * category is kept, because it changes what the page shows.
 */
export function canonicalUrl(pathname: string, search = ""): string {
  let path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/gift-vouchers") path = "/egift"; // old address of the same page
  const category = path === "/shop" ? new URLSearchParams(search).get("category") : null;
  return `${SEO_SITE_URL}${path}${category ? `?category=${encodeURIComponent(category)}` : ""}`;
}
