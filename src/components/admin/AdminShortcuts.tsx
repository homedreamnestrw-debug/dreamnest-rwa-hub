import { Link, useLocation } from "react-router-dom";
import { CalendarDays, Monitor, Package, ShoppingCart, Sparkles, Truck, Wallet } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useMenuCounts } from "@/hooks/useMenuCounts";
import { cn } from "@/lib/utils";

const PRODUCTS = "/admin/stock?tab=products";

type Shortcut = {
  to: string;
  label: string;
  icon: LucideIcon;
  show: boolean;
  /** Already in the bottom bar on phones, so only shown on wider screens. */
  inBottomBar?: boolean;
  /** Dropped on very narrow phones. */
  optional?: boolean;
};

/** Shortcuts in the admin top bar. Shows only the pages this person can open. */
export function AdminShortcuts({ calendarOverdueCount = 0 }: { calendarOverdueCount?: number }) {
  const { pathname, search } = useLocation();
  const { isAdmin, canSell } = useAuth();
  const { counts } = useMenuCounts();

  const shortcuts: Shortcut[] = [
    { to: "/admin/pos", label: "POS", icon: Monitor, show: canSell, inBottomBar: true },
    { to: "/admin/calendar", label: "Calendar", icon: CalendarDays, show: true, inBottomBar: true },
    { to: "/admin/creative-studio", label: "Studio", icon: Sparkles, show: canSell, inBottomBar: true },
    { to: PRODUCTS, label: "Products", icon: Package, show: true },
    { to: "/admin/expenses", label: "Expenses", icon: Wallet, show: isAdmin },
    { to: "/admin/orders", label: "Orders", icon: ShoppingCart, show: canSell, optional: true },
    { to: "/admin/suppliers", label: "Suppliers", icon: Truck, show: !canSell },
  ];

  return (
    <nav aria-label="Shortcuts" className="min-w-0">
      <ul className="flex items-center gap-0.5 xl:gap-1">
        {shortcuts.filter((s) => s.show).map(({ to, label, icon: Icon, inBottomBar, optional }) => {
          const active =
            to === PRODUCTS ? pathname === "/admin/stock" && new URLSearchParams(search).get("tab") === "products"
            : to === "/admin/pos" ? pathname === "/admin" || pathname.startsWith(to)
            : pathname.startsWith(to);
          const count = to === "/admin/calendar" ? calendarOverdueCount : counts[to] ?? 0;
          return (
            <li key={to} className={cn(inBottomBar && "hidden md:block", optional && "max-[359px]:hidden")}>
              <Link
                to={to}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-12 min-w-[3.25rem] flex-col items-center justify-center gap-0.5 rounded-md px-1 text-[10px] transition-colors xl:h-9 xl:flex-row xl:gap-1.5 xl:px-2.5 xl:text-sm",
                  active ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <span className="relative xl:contents">
                  <Icon className="h-5 w-5 xl:h-4 xl:w-4" strokeWidth={1.75} />
                  {count > 0 && (
                    <span
                      aria-label={`${count} ${to === "/admin/calendar" ? "late" : "waiting"}`}
                      className="absolute -right-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-0.5 text-[9px] font-semibold leading-none text-destructive-foreground xl:static xl:order-last"
                    >
                      {count > 9 ? "9+" : count}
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
