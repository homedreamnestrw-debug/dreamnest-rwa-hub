import { Link, useNavigate } from "react-router-dom";
import { ShoppingCart, Heart, User, Menu, X, Search } from "lucide-react";
import logo from "@/assets/logo-dreamnest.png";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/contexts/AuthContext";
import { useCart } from "@/hooks/useCart";
import { useShopEnabled } from "@/hooks/useShopEnabled";
import { NotificationBell } from "@/components/NotificationBell";

import { useState } from "react";

export function Header() {
  const { user, isAdmin, isStaff, signOut } = useAuth();
  const { itemCount } = useCart();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const { shopEnabled, vouchersEnabled } = useShopEnabled();
  const navigate = useNavigate();

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;
    navigate(`/shop?search=${encodeURIComponent(q)}`);
    setSearchOpen(false);
    setSearchQuery("");
  };

  return (
    <header className="sticky top-0 z-50 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 border-b safe-top safe-x">
      <div className="container mx-auto px-4">
        <div className="flex items-center justify-between h-20 lg:h-24">
          <Link to="/" className="flex items-center">
            <img src={logo} alt="DreamNest — Beddings, Literie, Home Décor" className="h-9 sm:h-11 lg:h-14 w-auto" />
          </Link>

          <nav className="hidden md:flex items-center gap-8">
            <Link to="/" className="font-brand text-[13px] font-normal uppercase tracking-[0.18em] text-foreground/80 hover:text-foreground transition-colors">Home</Link>
            {shopEnabled && <Link to="/shop" className="font-brand text-[13px] font-normal uppercase tracking-[0.18em] text-foreground/80 hover:text-foreground transition-colors">Shop</Link>}
            {vouchersEnabled && <Link to="/egift" className="font-brand text-[13px] font-normal uppercase tracking-[0.18em] text-foreground/80 hover:text-foreground transition-colors">eGift Cards</Link>}
          </nav>

          <div className="flex items-center gap-2">
            <Button variant="ghost" size="icon" className="hidden md:flex" onClick={() => setSearchOpen((v) => !v)} aria-label="Search">
              <Search className="h-5 w-5" />
            </Button>
            {user && <NotificationBell />}
            {shopEnabled && (
              <Link to="/wishlist" className="hidden md:block" aria-label="Wishlist">
                <Button variant="ghost" size="icon"><Heart className="h-5 w-5" /></Button>
              </Link>
            )}

            <Link to="/cart" className="relative hidden md:block">
              <Button variant="ghost" size="icon">
                <ShoppingCart className="h-5 w-5" />
              </Button>
              {itemCount > 0 && (
                <Badge className="absolute -top-1 -right-1 h-5 w-5 flex items-center justify-center p-0 text-xs">
                  {itemCount > 9 ? "9+" : itemCount}
                </Badge>
              )}
            </Link>
            {user ? (
              <div className="hidden md:flex items-center gap-2">
                {(isAdmin || isStaff) && (
                  <Link to={isAdmin ? "/admin/dashboard" : "/admin"}>
                    <Button variant="outline" size="sm" className="font-brand font-normal uppercase tracking-[0.18em] text-[12px]">Dashboard</Button>
                  </Link>
                )}
                <Link to="/account">
                  <Button variant="ghost" size="icon"><User className="h-5 w-5" /></Button>
                </Link>
              </div>
            ) : (
              <Link to="/auth/login" className="hidden md:block">
                <Button variant="outline" size="sm" className="font-brand font-normal uppercase tracking-[0.18em] text-[12px]">Sign In</Button>
              </Link>
            )}
            <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setMobileOpen(!mobileOpen)}>
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </Button>
          </div>
        </div>

        {searchOpen && (
          <form onSubmit={handleSearch} className="hidden md:flex border-t py-3 gap-2 items-center">
            <Search className="h-4 w-4 text-muted-foreground ml-2" />
            <input
              autoFocus
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search products..."
              className="flex-1 bg-transparent outline-none text-sm px-2"
            />
            <Button type="submit" size="sm">Search</Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setSearchOpen(false)}>Cancel</Button>
          </form>
        )}

        {mobileOpen && (
          <div className="md:hidden border-t py-4 space-y-3">
            <Link to="/" className="block py-2 font-brand text-[13px] uppercase tracking-[0.18em]" onClick={() => setMobileOpen(false)}>Home</Link>
            {shopEnabled && <Link to="/shop" className="block py-2 font-brand text-[13px] uppercase tracking-[0.18em]" onClick={() => setMobileOpen(false)}>Shop</Link>}
            {vouchersEnabled && <Link to="/egift" className="block py-2 font-brand text-[13px] uppercase tracking-[0.18em]" onClick={() => setMobileOpen(false)}>eGift Cards</Link>}
            {user ? (
              <>
                <Link to="/account" className="block py-2 font-brand text-[13px] uppercase tracking-[0.18em]" onClick={() => setMobileOpen(false)}>My Account</Link>
                {(isAdmin || isStaff) && <Link to={isAdmin ? "/admin/dashboard" : "/admin"} className="block py-2 font-brand text-[13px] uppercase tracking-[0.18em]" onClick={() => setMobileOpen(false)}>Dashboard</Link>}
                <button className="block py-2 font-brand text-[13px] uppercase tracking-[0.18em] text-destructive" onClick={() => { signOut(); setMobileOpen(false); }}>Sign Out</button>
              </>
            ) : (
              <Link to="/auth/login" className="block py-2 font-brand text-[13px] uppercase tracking-[0.18em]" onClick={() => setMobileOpen(false)}>Sign In</Link>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
