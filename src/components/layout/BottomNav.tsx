import { Link, useLocation } from "react-router-dom";
import { Home, Store, Heart, ShoppingBag, User } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useCart } from "@/hooks/useCart";
import { useShopEnabled } from "@/hooks/useShopEnabled";
import { cn } from "@/lib/utils";

type NavItem = {
  to: string;
  label: string;
  icon: LucideIcon;
  isActive: (path: string) => boolean;
  badge?: number;
};

/**
 * App-style tab bar shown only on phones (below the md breakpoint).
 * PublicLayout adds bottom padding so page content and the footer stay
 * visible above it.
 */
export function BottomNav() {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const { itemCount } = useCart();
  const { shopEnabled } = useShopEnabled();

  const items: NavItem[] = [
    { to: "/", label: "Home", icon: Home, isActive: (p) => p === "/" },
  ];

  if (shopEnabled) {
    items.push(
      {
        to: "/shop",
        label: "Shop",
        icon: Store,
        isActive: (p) => p.startsWith("/shop") || p.startsWith("/product/"),
      },
      {
        to: "/wishlist",
        label: "Wishlist",
        icon: Heart,
        isActive: (p) => p === "/wishlist",
      },
      {
        to: "/cart",
        label: "Cart",
        icon: ShoppingBag,
        isActive: (p) => p === "/cart" || p === "/checkout",
        badge: itemCount,
      },
    );
  }

  items.push({
    to: user ? "/account" : "/auth/login",
    label: user ? "Account" : "Sign in",
    icon: User,
    isActive: (p) => p === "/account" || p.startsWith("/auth/"),
  });

  return (
    <nav
      aria-label="Main"
      className="md:hidden fixed inset-x-0 bottom-0 z-50 border-t bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80 safe-bottom safe-x"
    >
      <ul className="flex h-16 items-stretch justify-around">
        {items.map(({ to, label, icon: Icon, isActive, badge }) => {
          const active = isActive(pathname);
          return (
            <li key={label} className="flex-1">
              <Link
                to={to}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-full flex-col items-center justify-center gap-1 font-brand text-[11px] font-normal tracking-wide transition-colors",
                  active ? "text-primary" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span className="relative">
                  <Icon className="h-[22px] w-[22px]" strokeWidth={active ? 2.25 : 1.75} />
                  {!!badge && badge > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-none text-primary-foreground">
                      {badge > 9 ? "9+" : badge}
                    </span>
                  )}
                </span>
                <span>{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
