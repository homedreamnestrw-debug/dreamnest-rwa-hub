import { useState } from "react";
import { Outlet } from "react-router-dom";
import { ExternalLink } from "lucide-react";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AdminShortcuts } from "./AdminShortcuts";
import { AdminSidebar } from "./AdminSidebar";
import { AdminBottomNav } from "./AdminBottomNav";
import { NotificationBell } from "@/components/NotificationBell";
import { TellCustomerProvider } from "./orders/TellCustomer";
import { AdminPushPrompt } from "./AdminPushPrompt";
import { Button } from "@/components/ui/button";
import { useCalendarAlerts } from "@/hooks/useCalendarAlerts";
import type { AdminOutletContext } from "@/hooks/useHideAdminBottomNav";
import { cn } from "@/lib/utils";

export function AdminLayout() {
  const { upcoming, overdueCount } = useCalendarAlerts();
  const [bottomNavHidden, setBottomNavHidden] = useState(false);

  return (
    <SidebarProvider>
      <div className={cn("admin-shell min-h-screen flex w-full clip-x", !bottomNavHidden && "admin-shell-nav")}>
        <AdminSidebar calendarOverdueCount={overdueCount} />
        <div className="flex-1 flex flex-col min-w-0">
          <header className="admin-header sticky top-0 z-30 flex shrink-0 items-center gap-2 border-b bg-card">
            <SidebarTrigger className="tap-target shrink-0 md:mr-1" />
            <AdminShortcuts calendarOverdueCount={overdueCount} />
            <div className="ml-auto flex shrink-0 items-center gap-2">
              <Button asChild variant="outline" size="sm" className="hidden lg:inline-flex">
                <a href="/" target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="h-4 w-4 mr-1.5" />
                  View Store
                </a>
              </Button>
              <Button asChild variant="outline" size="icon" className="lg:hidden h-9 w-9" aria-label="View Store">
                <a href="/" target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="h-4 w-4" />
                </a>
              </Button>
              <NotificationBell calendarAlerts={upcoming} />
            </div>
          </header>

          <main className="flex-1 overflow-auto scroll-touch admin-main bg-background min-w-0">
            <TellCustomerProvider><Outlet context={{ setBottomNavHidden } satisfies AdminOutletContext} /></TellCustomerProvider>
          </main>
        </div>
        {!bottomNavHidden && <AdminBottomNav calendarOverdueCount={overdueCount} />}
      </div>

      <AdminPushPrompt />
    </SidebarProvider>
  );
}
