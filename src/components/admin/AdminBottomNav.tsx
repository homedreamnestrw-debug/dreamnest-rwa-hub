import { CalendarDays, Home, LayoutDashboard, Menu, Monitor, Sparkles } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useSidebar } from "@/components/ui/sidebar";
import { TabBar, type TabItem } from "@/components/layout/TabBar";

/** One-tap access on phones, where the side menu is closed. Shows only the pages this person can open. */
export function AdminBottomNav({ calendarOverdueCount = 0 }: { calendarOverdueCount?: number }) {
  const { isAdmin, canSell } = useAuth();
  const { toggleSidebar } = useSidebar();
  const under = (url: string) => (path: string) => path.startsWith(url);

  const items: TabItem[] = [
    isAdmin
      ? { to: "/admin/dashboard", label: "Dashboard", icon: LayoutDashboard, isActive: under("/admin/dashboard") }
      : { to: "/admin/home", label: "Home", icon: Home, isActive: under("/admin/home") },
  ];
  if (canSell) {
    items.push({ to: "/admin/pos", label: "POS", icon: Monitor, isActive: (p) => p === "/admin" || p.startsWith("/admin/pos") });
  }
  items.push({
    to: "/admin/calendar",
    label: "Calendar",
    icon: CalendarDays,
    isActive: under("/admin/calendar"),
    badge: calendarOverdueCount,
    badgeLabel: `${calendarOverdueCount} late in the calendar`,
  });
  if (canSell) {
    items.push({ to: "/admin/creative-studio", label: "Studio", icon: Sparkles, isActive: under("/admin/creative-studio") });
  }
  items.push({ label: "Menu", icon: Menu, onSelect: toggleSidebar });

  return <TabBar label="Quick access" items={items} />;
}
