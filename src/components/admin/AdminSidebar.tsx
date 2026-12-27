import {
  LayoutDashboard,
  Package,
  ShoppingCart,
  Users,
  FolderTree,
  BarChart3,
  Settings,
  Warehouse,
  FileText,
  DollarSign,
  Truck,
  LogOut,
  Monitor,
  MessageSquare,
  Gift,
  Sparkles,
  CreditCard,
  CalendarDays,
  Megaphone,
  MessageCircle,
  Star,
  Home,
} from "lucide-react";
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { loadMenuCounts } from "@/lib/dayBoard";
import { NavLink } from "@/components/NavLink";
import { useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarFooter,
  useSidebar,
} from "@/components/ui/sidebar";

/** "team" is for everyone but admins, who have the Dashboard. "sales" pages hold orders and customers, which someone who is only a stock manager cannot open. */
type Visibility = "admin" | "sales" | "both" | "stockPlus" | "team";

type NavItem = {
  title: string;
  url: string;
  icon: typeof LayoutDashboard;
  visibility: Visibility;
};

const homeItems: NavItem[] = [
  { title: "Home", url: "/admin/home", icon: Home, visibility: "team" },
  { title: "Dashboard", url: "/admin/dashboard", icon: LayoutDashboard, visibility: "admin" },
];

const studioItems: NavItem[] = [
  { title: "Creative Studio", url: "/admin/creative-studio", icon: Sparkles, visibility: "sales" },
];

const salesItems: NavItem[] = [
  { title: "POS Terminal", url: "/admin/pos", icon: Monitor, visibility: "sales" },
  { title: "Orders", url: "/admin/orders", icon: ShoppingCart, visibility: "sales" },
  { title: "WhatsApp Orders", url: "/admin/whatsapp-orders", icon: MessageCircle, visibility: "sales" },
  { title: "Invoices", url: "/admin/invoices", icon: FileText, visibility: "sales" },
  { title: "Gift Vouchers", url: "/admin/gift-vouchers", icon: Gift, visibility: "sales" },
];

const catalogItems: NavItem[] = [
  { title: "Stock", url: "/admin/stock", icon: Warehouse, visibility: "both" },
];

const peopleItems: NavItem[] = [
  { title: "Customers", url: "/admin/customers", icon: Users, visibility: "sales" },
  { title: "Messages", url: "/admin/messages", icon: MessageSquare, visibility: "sales" },
  { title: "Reviews", url: "/admin/reviews", icon: Star, visibility: "sales" },
  { title: "Campaigns", url: "/admin/campaigns", icon: Megaphone, visibility: "admin" },
  { title: "Staff", url: "/admin/staff", icon: Users, visibility: "admin" },
];

const operationsItems: NavItem[] = [
  { title: "Calendar", url: "/admin/calendar", icon: CalendarDays, visibility: "both" },
  { title: "Suppliers", url: "/admin/suppliers", icon: Truck, visibility: "stockPlus" },
  { title: "Purchase Orders", url: "/admin/purchase-orders", icon: FileText, visibility: "stockPlus" },
  { title: "Expenses", url: "/admin/expenses", icon: DollarSign, visibility: "admin" },
];


const insightsItems: NavItem[] = [
  { title: "Analytics", url: "/admin/analytics", icon: BarChart3, visibility: "admin" },
  { title: "Payment Approvals", url: "/admin/finance", icon: DollarSign, visibility: "admin" },
  { title: "Credit Management", url: "/admin/credit", icon: CreditCard, visibility: "admin" },
];

function VisibilityTag({ visibility }: { visibility: Visibility }) {
  const label =
    visibility === "admin" ? "Ad"
    : visibility === "both" ? "All"
    : visibility === "stockPlus" ? "Ad+SM"
    : "Ad+St";
  const cls =
    visibility === "admin"
      ? "bg-primary/15 text-primary"
      : visibility === "stockPlus"
      ? "bg-primary/10 text-primary"
      : "bg-muted text-muted-foreground";
  return (
    <span
      className={`ml-auto rounded px-1 py-0.5 text-[9px] font-medium uppercase tracking-wide ${cls}`}
    >
      {label}
    </span>
  );
}

interface AdminSidebarProps {
  calendarOverdueCount?: number;
}

export function AdminSidebar({ calendarOverdueCount = 0 }: AdminSidebarProps) {
  const { state } = useSidebar();
  const collapsed = state === "collapsed";
  const location = useLocation();
  const { signOut, isAdmin, canSell, canManageStock } = useAuth();

  const { data: counts = {}, refetch } = useQuery({ queryKey: ["admin-menu-counts"], queryFn: loadMenuCounts, refetchInterval: 60_000 });
  // Work is often finished on the page just left, so count again on the next one.
  useEffect(() => { void refetch(); }, [location.pathname, refetch]);
  const badge = (url: string): { count: number; label: string } =>
    url === "/admin/calendar"
      ? { count: calendarOverdueCount, label: `${calendarOverdueCount} late in the calendar` }
      : { count: counts[url] ?? 0, label: `${counts[url] ?? 0} waiting` };

  const isActive = (path: string) => {
    if (path === "/admin/pos") {
      return location.pathname === "/admin" || location.pathname.startsWith("/admin/pos");
    }
    return location.pathname.startsWith(path);
  };

  const filterItems = (items: NavItem[]) =>
    items.filter((item) => {
      if (item.visibility === "admin") return isAdmin;
      if (item.visibility === "team") return !isAdmin;
      if (item.visibility === "sales") return canSell;
      if (item.visibility === "stockPlus") return canManageStock;
      return true;
    });


  const renderGroup = (label: string, items: NavItem[]) => {
    const visible = filterItems(items);
    if (visible.length === 0) return null;
    return (
      <SidebarGroup>
        {label && <SidebarGroupLabel>{label}</SidebarGroupLabel>}
        <SidebarGroupContent>
          <SidebarMenu>
            {visible.map((item) => {
              const { count, label: countLabel } = badge(item.url);
              return (
              <SidebarMenuItem key={item.title}>
                <SidebarMenuButton asChild isActive={isActive(item.url)}>
                  <NavLink to={item.url}>
                    <item.icon className="h-4 w-4" />
                    {!collapsed && (
                      <>
                        <span>{item.title}</span>
                        {count > 0 ? (
                          <span
                            className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-destructive-foreground"
                            aria-label={countLabel}
                          >
                            {count > 99 ? "99+" : count}
                          </span>
                        ) : item.visibility !== "team" && (
                          <VisibilityTag visibility={item.visibility} />
                        )}
                      </>
                    )}
                    {collapsed && count > 0 && (
                      <span
                        className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-0.5 text-[9px] font-semibold text-destructive-foreground"
                        aria-label={countLabel}
                      >
                        {count > 9 ? "9+" : count}
                      </span>
                    )}
                  </NavLink>
                </SidebarMenuButton>
              </SidebarMenuItem>
              );
            })}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    );
  };

  return (
    <Sidebar collapsible="icon">
      <SidebarContent>
        <div className="p-4">
          {!collapsed && (
            <h2 className="font-serif text-lg font-semibold text-sidebar-foreground">
              DreamNest
            </h2>
          )}
        </div>

        {renderGroup("", homeItems)}
        {renderGroup("Studio", studioItems)}
        {renderGroup("Sales", salesItems)}
        {renderGroup("Catalog", catalogItems)}
        {renderGroup("People", peopleItems)}
        {renderGroup("Operations", operationsItems)}
        {renderGroup("Insights", insightsItems)}
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          {isAdmin && (
            <SidebarMenuItem>
              <SidebarMenuButton asChild isActive={isActive("/admin/settings")}>
                <NavLink to="/admin/settings">
                  <Settings className="h-4 w-4" />
                  {!collapsed && (
                    <>
                      <span>Settings</span>
                      <VisibilityTag visibility="admin" />
                    </>
                  )}
                </NavLink>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
          <SidebarMenuItem>
            <SidebarMenuButton onClick={signOut}>
              <LogOut className="h-4 w-4" />
              {!collapsed && <span>Sign Out</span>}
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
