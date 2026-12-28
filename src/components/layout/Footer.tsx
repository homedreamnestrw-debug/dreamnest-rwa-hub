import { Link } from "react-router-dom";
import { Instagram, Facebook } from "lucide-react";
import logo from "@/assets/logo-dreamnest-on-dark.png";
import { BUILT_IN } from "@/lib/websiteTexts";
import { useWebsiteContent } from "@/hooks/useWebsiteContent";
import { useAuth } from "@/contexts/AuthContext";
import { OpeningHoursText } from "@/components/OpeningHoursText";
import { useShopDetails } from "@/hooks/useShopDetails";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { WhatsAppGlyph } from "@/components/product/WhatsAppActions";
import { whatsappChatUrl } from "@/lib/whatsapp";

// TikTok icon (not in lucide) — simple inline SVG
const TikTokIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5.8 20.1a6.34 6.34 0 0 0 10.86-4.43V8.45a8.16 8.16 0 0 0 4.77 1.52V6.55a4.85 4.85 0 0 1-1.84-.14z"/>
  </svg>
);

const CAPS = "font-brand text-[11px] uppercase tracking-[0.26em]";

function FooterNewsletter({ title }: { title?: string }) {
  const subscribe = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const email = (form.elements.namedItem("email") as HTMLInputElement).value;
    const { error } = await supabase.from("newsletter_subscribers").insert({ email });
    if (error && error.code !== "23505") toast.error("Could not subscribe. Please try again.");
    else toast.success("Welcome to the inner circle.");
    form.reset();
  };
  const { whatsapp } = useShopDetails();
  const joinWhatsApp = whatsappChatUrl(whatsapp, "Hello DreamNest! Please add me to your WhatsApp list for new arrivals and offers.");

  return (
    <div className="max-w-xs space-y-3">
      <div>
        <p className="font-serif text-base">{title ?? BUILT_IN.newsletter_title}</p>
        <p className="text-xs text-primary-foreground/60">New arrivals and private offers.</p>
      </div>
      <form onSubmit={subscribe} className="flex">
        <input
          name="email"
          type="email"
          placeholder="Your email"
          required
          aria-label="Your email"
          className="h-10 min-w-0 flex-1 border border-r-0 border-primary-foreground/25 bg-transparent px-3 text-sm text-primary-foreground placeholder:text-primary-foreground/45 outline-none focus:border-[#D4AC6A]"
        />
        <button type="submit" className={`${CAPS} h-10 whitespace-nowrap bg-[#D4AC6A] px-4 font-medium text-[#3A2216] transition-colors hover:bg-[#E2C07F]`}>
          Join
        </button>
      </form>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-primary-foreground/55">
        <a
          href={joinWhatsApp}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-primary-foreground/80 underline-offset-4 hover:underline"
        >
          <WhatsAppGlyph className="h-3.5 w-3.5 text-[#25D366]" /> Join on WhatsApp
        </a>
        <span>·</span>
        <Link to="/unsubscribe" className="underline-offset-2 hover:underline">Unsubscribe</Link>
      </p>
    </div>
  );
}

export function Footer() {
  const { content: c } = useWebsiteContent();
  const shop = useShopDetails();
  const { user } = useAuth();
  const accountHref = user ? "/account" : "/auth/login";

  return (
    <footer className="bg-primary text-primary-foreground">
      <div className="container mx-auto px-4 py-16">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-10">
          {/* Brand */}
          <div className="md:col-span-1 space-y-4">
            <img src={logo} alt="DreamNest" className="h-12 w-auto max-w-full" />
            <FooterNewsletter title={c.newsletter_title} />
          </div>

          {/* Quick Links */}
          <div className="space-y-4">
            <h4 className="font-serif text-lg">Quick Links</h4>
            <div className="flex flex-col gap-2 font-brand text-sm text-primary-foreground/70">
              <Link to="/shop" className="hover:text-primary-foreground transition-colors">Shop All</Link>
              <Link to="/about" className="hover:text-primary-foreground transition-colors">About Us</Link>
              <Link to="/contact" className="hover:text-primary-foreground transition-colors">Contact</Link>
            </div>
          </div>

          {/* Customer Service */}
          <div className="space-y-4">
            <h4 className="font-serif text-lg">Customer Care</h4>
            <div className="flex flex-col gap-2 font-brand text-sm text-primary-foreground/70">
              <Link to={accountHref} className="hover:text-primary-foreground transition-colors">My Account</Link>
              <Link to={accountHref} className="hover:text-primary-foreground transition-colors">Track Orders</Link>
              <Link to="/terms#returns" className="hover:text-primary-foreground transition-colors">Returns & Exchanges</Link>
            </div>
          </div>

          {/* Contact */}
          <div className="space-y-4">
            <h4 className="font-serif text-lg">Get in Touch</h4>
            <div className="flex flex-col gap-2 font-brand text-sm text-primary-foreground/70">
              <span>{shop.address}</span>
              <span>{shop.phone}</span>
              <span>{shop.email}</span>
              <OpeningHoursText className="space-y-0.5 pt-1" />
            </div>
            {(c.social_instagram || c.social_tiktok || c.social_facebook) && (
              <div className="flex items-center gap-3 pt-2">
                {c.social_instagram && (
                  <a
                    href={c.social_instagram}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Instagram"
                    className="text-primary-foreground/70 hover:text-primary-foreground transition-colors"
                  >
                    <Instagram className="h-5 w-5" />
                  </a>
                )}
                {c.social_tiktok && (
                  <a
                    href={c.social_tiktok}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="TikTok"
                    className="text-primary-foreground/70 hover:text-primary-foreground transition-colors"
                  >
                    <TikTokIcon className="h-5 w-5" />
                  </a>
                )}
                {c.social_facebook && (
                  <a
                    href={c.social_facebook}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Facebook"
                    className="text-primary-foreground/70 hover:text-primary-foreground transition-colors"
                  >
                    <Facebook className="h-5 w-5" />
                  </a>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="border-t border-primary-foreground/20 mt-12 pt-8 flex flex-col sm:flex-row items-center justify-center gap-2 sm:gap-4 text-sm text-primary-foreground/50">
          <span>© {new Date().getFullYear()} DreamNest. All rights reserved.</span>
          <span className="hidden sm:inline">·</span>
          <Link to="/terms" className="hover:text-primary-foreground transition-colors">Terms & Conditions</Link>
          <span className="hidden sm:inline">·</span>
          <Link to="/privacy" className="hover:text-primary-foreground transition-colors">Privacy Policy</Link>
        </div>
      </div>
    </footer>
  );
}
