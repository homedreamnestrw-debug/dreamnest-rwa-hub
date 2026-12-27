import { Outlet } from "react-router-dom";
import { ExternalLink } from "lucide-react";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AdminSidebar } from "./AdminSidebar";
import { NotificationBell } from "@/components/NotificationBell";
import { AdminPushPrompt } from "./AdminPushPrompt";
import { Button } from "@/components/ui/button";
import { useCalendarAlerts } from "@/hooks/useCalendarAlerts";

export function AdminLayout() {
  const { upcoming, overdueCount } = useCalendarAlerts();

  return (
    <SidebarProvider>
      <div className="min-h-screen flex w-full clip-x">
        <AdminSidebar calendarOverdueCount={overdueCount} />
        <div className="flex-1 flex flex-col min-w-0">
          <header className="admin-header sticky top-0 z-30 flex shrink-0 items-center gap-2 border-b bg-card">
            <SidebarTrigger className="mr-3 tap-target" />
            <span className="text-sm text-muted-foreground truncate">Admin Panel</span>
            <div className="ml-auto flex items-center gap-2">
              <Button asChild variant="outline" size="sm" className="hidden sm:inline-flex">
                <a href="/" target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="h-4 w-4 mr-1.5" />
                  View Store
                </a>
              </Button>
              <Button asChild variant="outline" size="icon" className="sm:hidden h-9 w-9" aria-label="View Store">
                <a href="/" target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="h-4 w-4" />
                </a>
              </Button>
              <NotificationBell calendarAlerts={upcoming} />
            </div>
          </header>

          <main className="flex-1 overflow-auto scroll-touch admin-main bg-background min-w-0">
            <Outlet />
          </main>
        </div>
      </div>

      <AdminPushPrompt />
    </SidebarProvider>
  );
}
