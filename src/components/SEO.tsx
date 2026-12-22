import { Helmet } from "react-helmet-async";
import { useLocation } from "react-router-dom";
import { canonicalUrl, SEO_SITE_URL } from "@/lib/seo";

interface SEOProps {
  title: string;
  description: string;
  canonical?: string;
  image?: string;
  type?: string;
  jsonLd?: Record<string, any>;
  keywords?: string;
  /** Keep private pages (e.g. personal catalogue links) out of search engines. */
  noindex?: boolean;
}

export function SEO({ title, description, canonical, image, type = "website", jsonLd, keywords, noindex }: SEOProps) {
  const { pathname, search } = useLocation();
  const url = canonical ?? canonicalUrl(pathname, search);
  const img = image ?? `${SEO_SITE_URL}/og-image.jpg`;
  const truncDesc = description.length > 160 ? description.slice(0, 157) + "..." : description;
  const truncTitle = title.length > 60 ? title.slice(0, 57) + "..." : title;

  return (
    <Helmet>
      <title>{truncTitle}</title>
      <meta name="description" content={truncDesc} />
      {noindex && <meta name="robots" content="noindex, nofollow" />}
      {keywords && <meta name="keywords" content={keywords} />}
      <link rel="canonical" href={url} />

      <meta property="og:title" content={truncTitle} />
      <meta property="og:description" content={truncDesc} />
      <meta property="og:type" content={type} />
      <meta property="og:url" content={url} />
      <meta property="og:image" content={img} />

      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={truncTitle} />
      <meta name="twitter:description" content={truncDesc} />
      <meta name="twitter:image" content={img} />

      {jsonLd && <script type="application/ld+json">{JSON.stringify(jsonLd)}</script>}
    </Helmet>
  );
}
