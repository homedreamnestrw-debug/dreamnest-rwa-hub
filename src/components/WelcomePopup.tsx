import { useEffect, useState, useCallback } from "react";
import { X, ShoppingBag, Instagram, MapPin, Gift } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { useVisitShopInfo } from "@/components/VisitShopContent";
import { useShopEnabled } from "@/hooks/useShopEnabled";

// Bumped from "dreamnest-welcome-popup" when the message changed to the online-shop news,
// so visitors who closed the old "launching soon" popup see the new one once.
const STORAGE_KEY = "dreamnest-welcome-popup-v2";
const SHOW_DELAY_MS = 3000;
const DISMISS_FOR_DAYS = 7;

export function WelcomePopup() {
  const [isOpen, setIsOpen] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const { address, mapsUrl, instagramUrl } = useVisitShopInfo();
  const { shopEnabled } = useShopEnabled();
  const instagramHandle = "@" + (instagramUrl.replace(/\/+$/, "").split("/").pop() || "dreamnest_rw");
  const { pathname } = useLocation();
  // Business clients opening their personal catalogue link (or unsubscribing) shouldn't get the shop popup,
  // and neither should someone already buying an eGift card.
  const suppressed =
    pathname.startsWith("/c/") ||
    // The team works here; the popup is for shoppers.
    pathname.startsWith("/admin") ||
    // Never cover the checkout, or the pay code shown after ordering.
    pathname.startsWith("/checkout") ||
    pathname.startsWith("/order-confirmation") ||
    pathname.startsWith("/unsubscribe") ||
    pathname.startsWith("/egift") ||
    pathname.startsWith("/gift-vouchers");


  useEffect(() => {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      try {
        const { dismissedAt } = JSON.parse(stored) as { dismissedAt?: number };
        const ttl = DISMISS_FOR_DAYS * 24 * 60 * 60 * 1000;
        if (dismissedAt && Date.now() - dismissedAt < ttl) return;
      } catch {
        // Ignore invalid JSON and continue to show the popup.
      }
    }

    const timer = window.setTimeout(() => {
      setIsOpen(true);
      // Allow a paint frame so the enter transition can run.
      requestAnimationFrame(() => setIsVisible(true));
    }, SHOW_DELAY_MS);

    return () => window.clearTimeout(timer);
  }, []);

  const close = useCallback(() => {
    setIsVisible(false);
    window.setTimeout(() => {
      setIsOpen(false);
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ dismissedAt: Date.now() }));
    }, 300);
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, close]);

  if (!isOpen || suppressed) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6 safe-x">
      {/* Backdrop */}
      <div
        aria-hidden="true"
        className={cn(
          "absolute inset-0 bg-black/50 backdrop-blur-sm transition-opacity duration-300",
          isVisible ? "opacity-100" : "opacity-0"
        )}
        onClick={close}
      />

      {/* Modal */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="welcome-popup-title"
        className={cn(
          "relative w-full max-w-md sm:max-w-lg bg-card text-card-foreground rounded-2xl shadow-2xl border border-border p-6 sm:p-8 transition-all duration-300 ease-out",
          isVisible ? "opacity-100 scale-100 translate-y-0" : "opacity-0 scale-95 translate-y-4"
        )}
      >
        <button
          onClick={close}
          className="absolute right-3 top-3 inline-flex items-center justify-center rounded-full p-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 tap-target"
          aria-label="Close welcome popup"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="space-y-4">
          <p className="text-[11px] font-medium uppercase tracking-[0.22em] text-[#A9824A]">
            New products added every day
          </p>
          <h2
            id="welcome-popup-title"
            className="font-serif text-2xl sm:text-3xl font-bold text-foreground leading-tight pr-8"
          >
            Our shop is now online
          </h2>

          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            We are adding our bedding, pillows, throws and home decor to the website, a little more every day.
            Browse what is already online, and follow us on Instagram{" "}
            <span className="font-medium text-foreground">{instagramHandle}</span> to see our full range and the
            newest arrivals.
          </p>
          <a
            href={mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={close}
            className="flex items-start gap-3 rounded-xl border border-border bg-muted/40 p-3 sm:p-4 transition-colors hover:bg-muted"
          >
            <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-[#A9824A]" />
            <span className="text-sm leading-relaxed">
              <span className="block font-medium text-foreground">Visit our showroom</span>
              <span className="block text-muted-foreground">{address}</span>
              <span className="mt-1 block text-xs font-medium uppercase tracking-[0.14em] text-[#A9824A]">
                Get directions
              </span>
            </span>
          </a>
        </div>

        <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {shopEnabled ? (
            <Button asChild className="w-full h-11" onClick={close}>
              <Link to="/shop">
                <ShoppingBag className="h-4 w-4" />
                Shop Online
              </Link>
            </Button>
          ) : (
            <Button asChild className="w-full h-11" onClick={close}>
              <Link to="/egift">
                <Gift className="h-4 w-4" />
                Buy an eGift Card
              </Link>
            </Button>
          )}

          <Button asChild variant="outline" className="w-full h-11" onClick={close}>
            <a href={instagramUrl} target="_blank" rel="noopener noreferrer">
              <Instagram className="h-4 w-4" />
              Follow on Instagram
            </a>
          </Button>
        </div>
      </div>
    </div>
  );
}
