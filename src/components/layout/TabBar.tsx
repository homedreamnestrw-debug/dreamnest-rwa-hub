import { Link, useLocation } from "react-router-dom";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type TabItem = {
  label: string;
  icon: LucideIcon;
  badge?: number;
  /** What the badge counts, for screen readers. */
  badgeLabel?: string;
} & ({ to: string; isActive: (path: string) => boolean } | { onSelect: () => void });

/**
 * App-style tab bar shown only on phones (below the md breakpoint).
 * It covers the bottom 4rem plus the safe area, so the layout using it must leave that room.
 */
export function TabBar({ label, items }: { label: string; items: TabItem[] }) {
  const { pathname } = useLocation();

  return (
    <nav
      aria-label={label}
      className="md:hidden print:hidden fixed inset-x-0 bottom-0 z-50 border-t bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80 safe-bottom safe-x"
    >
      <ul className="flex h-16 items-stretch justify-around">
        {items.map((item) => {
          const { label, icon: Icon, badge, badgeLabel } = item;
          const active = "to" in item && item.isActive(pathname);
          const className = cn(
            "flex h-full w-full flex-col items-center justify-center gap-1 font-brand text-[11px] font-normal tracking-wide transition-colors",
            active ? "text-primary" : "text-muted-foreground hover:text-foreground",
          );
          const content = (
            <>
              <span className="relative">
                <Icon className="h-[22px] w-[22px]" strokeWidth={active ? 2.25 : 1.75} />
                {!!badge && badge > 0 && (
                  <span
                    aria-label={badgeLabel}
                    className="absolute -top-1.5 -right-2.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-none text-primary-foreground"
                  >
                    {badge > 9 ? "9+" : badge}
                  </span>
                )}
              </span>
              <span>{label}</span>
            </>
          );
          return (
            <li key={label} className="flex-1">
              {"to" in item ? (
                <Link to={item.to} aria-current={active ? "page" : undefined} className={className}>{content}</Link>
              ) : (
                <button type="button" onClick={item.onSelect} className={className}>{content}</button>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
