import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { AdminLayout } from "@/components/admin/AdminLayout";
import ScrollToTop from "@/components/ScrollToTop";
import { SessionTimeoutWarning } from "@/components/SessionTimeoutWarning";
import { InstallPrompt } from "@/components/InstallPrompt";
import { WelcomePopup } from "@/components/WelcomePopup";

import Home from "./pages/Home";
import Shop from "./pages/Shop";
import ProductDetail from "./pages/ProductDetail";
import Cart from "./pages/Cart";
import About from "./pages/About";
import Contact from "./pages/Contact";
import Login from "./pages/auth/Login";
import Signup from "./pages/auth/Signup";
import ForgotPassword from "./pages/auth/ForgotPassword";
import ResetPassword from "./pages/auth/ResetPassword";
import NotFound from "./pages/NotFound";
import Checkout from "./pages/Checkout";
import OrderConfirmation from "./pages/OrderConfirmation";
import Account from "./pages/Account";
import Wishlist from "./pages/Wishlist";
import Terms from "./pages/Terms";
import Privacy from "./pages/Privacy";
import Unsubscribe from "./pages/Unsubscribe";
import Catalogue from "./pages/Catalogue";
import SharedDocument from "./pages/SharedDocument";

// Admin pages
import StaffHome from "./pages/admin/StaffHome";
import Dashboard from "./pages/admin/Dashboard";
import Orders from "./pages/admin/Orders";
import Customers from "./pages/admin/Customers";
import Analytics from "./pages/admin/Analytics";
import Stock from "./pages/admin/Stock";
import Suppliers from "./pages/admin/Suppliers";
import Invoices from "./pages/admin/Invoices";
import Expenses from "./pages/admin/Expenses";
import Settings from "./pages/admin/Settings";
import POS from "./pages/admin/POS";
import Staff from "./pages/admin/Staff";
import Finance from "./pages/admin/Finance";
import CreditManagement from "./pages/admin/CreditManagement";
import Reviews from "./pages/admin/Reviews";
import Messages from "./pages/admin/Messages";
import WhatsAppOrders from "./pages/admin/WhatsAppOrders";
import GiftVouchers from "./pages/GiftVouchers";
import GiftVoucherConfirmation from "./pages/GiftVoucherConfirmation";
import AdminGiftVouchers from "./pages/admin/GiftVouchers";
import CreativeStudio from "./pages/admin/CreativeStudio";
import AdminCalendar from "./pages/admin/Calendar";
import Campaigns from "./pages/admin/Campaigns";
import { Navigate } from "react-router-dom";

const queryClient = new QueryClient();

/** /admin opens the POS for an admin, as before, and the home page for the rest of the team. */
const AdminStart = () => (useAuth().isAdmin ? <POS /> : <Navigate to="/admin/home" replace />);

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <ScrollToTop />
        <AuthProvider>
          <SessionTimeoutWarning />
          <InstallPrompt />
          <WelcomePopup />

          <Routes>
            {/* Public */}
            <Route path="/" element={<Home />} />
            <Route path="/shop" element={<Shop />} />
            <Route path="/product/:slug" element={<ProductDetail />} />
            <Route path="/cart" element={<Cart />} />
            <Route path="/about" element={<About />} />
            <Route path="/contact" element={<Contact />} />
            <Route path="/terms" element={<Terms />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/unsubscribe" element={<Unsubscribe />} />
            <Route path="/c/:token" element={<Catalogue />} />
            <Route path="/document/:token" element={<SharedDocument />} />

            {/* Auth */}
            <Route path="/auth/login" element={<Login />} />
            <Route path="/auth/signup" element={<Signup />} />
            <Route path="/auth/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />

            {/* Checkout */}
            <Route path="/checkout" element={<Checkout />} />
            <Route path="/order-confirmation/:orderNumber" element={<OrderConfirmation />} />
            <Route path="/account" element={<Account />} />
            <Route path="/wishlist" element={<Wishlist />} />
            <Route path="/egift" element={<GiftVouchers />} />
            <Route path="/egift/confirmation/:code" element={<GiftVoucherConfirmation />} />
            {/* Old links (emails, bookmarks) keep working */}
            <Route path="/gift-vouchers" element={<GiftVouchers />} />
            <Route path="/gift-vouchers/confirmation/:code" element={<GiftVoucherConfirmation />} />
            <Route path="/creative-studio" element={<Navigate to="/admin/creative-studio" replace />} />

            {/* Admin */}
            <Route
              path="/admin"
              element={
                <ProtectedRoute requiredRole="staff">
                  <AdminLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<AdminStart />} />
              <Route path="home" element={<StaffHome />} />
              <Route path="pos" element={<ProtectedRoute requiredRole="sales"><POS /></ProtectedRoute>} />
              <Route path="orders" element={<ProtectedRoute requiredRole="sales"><Orders /></ProtectedRoute>} />
              <Route path="customers" element={<ProtectedRoute requiredRole="sales"><Customers /></ProtectedRoute>} />
              <Route path="stock" element={<Stock />} />
              <Route path="products" element={<Navigate to="/admin/stock?tab=products" replace />} />
              <Route path="categories" element={<Navigate to="/admin/stock?tab=categories" replace />} />
              <Route path="locations" element={<Navigate to="/admin/stock?tab=locations" replace />} />
              <Route path="invoices" element={<ProtectedRoute requiredRole="sales"><Invoices /></ProtectedRoute>} />
              <Route path="messages" element={<ProtectedRoute requiredRole="sales"><Messages /></ProtectedRoute>} />
              <Route path="reviews" element={<ProtectedRoute requiredRole="sales"><Reviews /></ProtectedRoute>} />
              <Route path="whatsapp-orders" element={<ProtectedRoute requiredRole="sales"><WhatsAppOrders /></ProtectedRoute>} />
              <Route path="gift-vouchers" element={<ProtectedRoute requiredRole="sales"><AdminGiftVouchers /></ProtectedRoute>} />
              <Route path="creative-studio" element={<ProtectedRoute requiredRole="sales"><CreativeStudio /></ProtectedRoute>} />
              <Route path="calendar" element={<AdminCalendar />} />

              {/* Admin-only */}
              <Route path="dashboard" element={<ProtectedRoute requiredRole="admin"><Dashboard /></ProtectedRoute>} />
              <Route path="analytics" element={<ProtectedRoute requiredRole="admin"><Analytics /></ProtectedRoute>} />
              <Route path="suppliers" element={<ProtectedRoute requiredRole="stock_or_admin"><Suppliers /></ProtectedRoute>} />
              <Route path="purchase-orders" element={<Navigate to="/admin/stock?tab=deliveries&list=orders" replace />} />

              <Route path="expenses" element={<ProtectedRoute requiredRole="admin"><Expenses /></ProtectedRoute>} />
              <Route path="campaigns" element={<ProtectedRoute requiredRole="admin"><Campaigns /></ProtectedRoute>} />
              <Route path="settings" element={<ProtectedRoute requiredRole="admin"><Settings /></ProtectedRoute>} />
              <Route path="staff" element={<ProtectedRoute requiredRole="admin"><Staff /></ProtectedRoute>} />
              <Route path="finance" element={<ProtectedRoute requiredRole="admin"><Finance /></ProtectedRoute>} />
              <Route path="credit" element={<ProtectedRoute requiredRole="admin"><CreditManagement /></ProtectedRoute>} />
            </Route>

            {/* Catch-all */}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
