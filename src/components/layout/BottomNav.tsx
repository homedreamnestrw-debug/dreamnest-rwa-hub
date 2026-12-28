import { Home, Store, Heart, ShoppingBag, User } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useCart } from "@/hooks/useCart";
import { useShopEnabled } from "@/hooks/useShopEnabled";
import { TabBar, type TabItem } from "./TabBar";

/**
 * The shop's tab bar on phones.
 * PublicLayout adds bottom padding so page content and the footer stay
 * visible above it.
 */
export function BottomNav() {
  const { user } = useAuth();
  const { itemCount } = useCart();
  const { shopEnabled } = useShopEnabled();

  const items: TabItem[] = [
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

  return <TabBar label="Main" items={items} />;
}
