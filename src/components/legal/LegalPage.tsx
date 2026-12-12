import { useEffect, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { PublicLayout } from "@/components/layout/PublicLayout";
import { SEO } from "@/components/SEO";

export interface LegalSection {
  id: string;
  heading: string;
  body: ReactNode;
}

interface LegalPageProps {
  title: string;
  seoTitle: string;
  seoDescription: string;
  canonical: string;
  lastUpdated: string;
  intro?: ReactNode;
  sections: LegalSection[];
}

/** Shared layout for the Terms and Privacy pages. */
export function LegalPage({ title, seoTitle, seoDescription, canonical, lastUpdated, intro, sections }: LegalPageProps) {
  const { hash } = useLocation();

  // Jump to a section when linked with #id (e.g. /terms#returns from the footer).
  useEffect(() => {
    if (!hash) return;
    const t = setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: "smooth" }), 50);
    return () => clearTimeout(t);
  }, [hash]);

  return (
    <PublicLayout>
      <SEO title={seoTitle} description={seoDescription} canonical={canonical} />
      <section className="container mx-auto px-4 py-16 max-w-3xl">
        <h1 className="font-serif text-4xl font-semibold mb-2">{title}</h1>
        <p className="text-sm text-muted-foreground mb-8">Last updated: {lastUpdated}</p>
        {intro && <div className="text-foreground/80 leading-relaxed mb-10 space-y-3">{intro}</div>}
        <div className="space-y-8">
          {sections.map((s, i) => (
            <div key={s.id} id={s.id} className="scroll-mt-24">
              <h2 className="font-serif text-2xl font-semibold mb-3">
                {i + 1}. {s.heading}
              </h2>
              <div className="text-foreground/80 leading-relaxed space-y-3 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:space-y-1 [&_a]:underline [&_a]:underline-offset-2">
                {s.body}
              </div>
            </div>
          ))}
        </div>
      </section>
    </PublicLayout>
  );
}

/** Plain-text page used when staff write their own text in Admin > Settings. */
export function CustomLegalPage({ title, body, seoTitle, seoDescription, canonical }: { title: string; body: string; seoTitle: string; seoDescription: string; canonical: string }) {
  return (
    <PublicLayout>
      <SEO title={seoTitle} description={seoDescription} canonical={canonical} />
      <section className="container mx-auto px-4 py-16 max-w-3xl">
        <h1 className="font-serif text-4xl font-semibold mb-8">{title}</h1>
        <div className="prose prose-neutral max-w-none whitespace-pre-wrap text-foreground/80 leading-relaxed">{body}</div>
      </section>
    </PublicLayout>
  );
}

export const LEGAL_CONTACT = {
  company: "DreamNest Ltd",
  address: "Kigali City Tower, KN 81 St, Kigali, Rwanda",
  phone: "+250 788 742 122",
  phoneHref: "tel:+250788742122",
  whatsappHref: "https://wa.me/250788742122",
  email: "sales@dreamnestrw.com",
};

export function LegalContactBlock() {
  return (
    <ul>
      <li>{LEGAL_CONTACT.company}, {LEGAL_CONTACT.address}</li>
      <li>
        Email: <a href={`mailto:${LEGAL_CONTACT.email}`}>{LEGAL_CONTACT.email}</a>
      </li>
      <li>
        Phone / WhatsApp: <a href={LEGAL_CONTACT.phoneHref}>{LEGAL_CONTACT.phone}</a>
      </li>
    </ul>
  );
}
