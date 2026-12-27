import { useEffect, useState, useCallback, Fragment } from "react";
import { visibleImages } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { adminProducts } from "@/lib/adminProducts";
import { useAuth } from "@/contexts/AuthContext";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { ProductThumb } from "@/components/ui/product-thumb";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Search, Package, AlertTriangle, ArrowRightLeft, Plus, Warehouse, ChevronRight, ChevronDown } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import type { Tables as DbTables } from "@/integrations/supabase/types";

type Product = DbTables<"products">;
type StockMovement = DbTables<"stock_movements">;
type StockLocation = DbTables<"stock_locations">;
type Variant = Pick<DbTables<"product_variants">, "id" | "product_id" | "variant_name" | "sku" | "stock_quantity" | "is_active">;

type ProductStock = { product_id: string; location_id: string; quantity: number };
type VariantStock = { variant_id: string; location_id: string; quantity: number };

export default function StockManagement() {
  const { user, isBranchLocked, assignedLocationId } = useAuth();
  const [products, setProducts] = useState<Product[]>([]);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [variantStock, setVariantStock] = useState<VariantStock[]>([]);
  const [movements, setMovements] = useState<(StockMovement & { product_name?: string; variant_name?: string; location_name?: string })[]>([]);
  const [locations, setLocations] = useState<StockLocation[]>([]);
  const [productStock, setProductStock] = useState<ProductStock[]>([]);
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<string>("name_asc");
  const [loading, setLoading] = useState(true);
  const [overviewLocation, setOverviewLocation] = useState<string>("all");
  useEffect(() => {
    if (assignedLocationId) setOverviewLocation(assignedLocationId);
  }, [assignedLocationId]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  // Someone tied to one branch counts the stock of that branch only.
  const myLocations = isBranchLocked ? locations.filter((l) => l.id === assignedLocationId) : locations;

  // Adjust dialog (works for product OR variant)
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustProduct, setAdjustProduct] = useState<Product | null>(null);
  const [adjustVariant, setAdjustVariant] = useState<Variant | null>(null);
  const [adjustNewQty, setAdjustNewQty] = useState<number>(0);
  const [adjustType, setAdjustType] = useState<"restock" | "adjustment" | "return">("adjustment");
  const [adjustReason, setAdjustReason] = useState("");
  const [adjustLocation, setAdjustLocation] = useState("");

  // Transfer dialog
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferProduct, setTransferProduct] = useState("");
  const [transferVariant, setTransferVariant] = useState<string>(""); // "" = no variant
  const [transferFrom, setTransferFrom] = useState("");
  const [transferTo, setTransferTo] = useState("");
  const [transferQty, setTransferQty] = useState(1);

  const fetchAll = useCallback(async () => {
    const [prodRes, movRes, locRes, stockRes, varRes, vStockRes] = await Promise.all([
      adminProducts("*").order("name"),
      supabase.from("stock_movements").select("*").order("created_at", { ascending: false }).limit(100),
      supabase.from("stock_locations").select("*").eq("is_active", true).order("name"),
      supabase.from("product_stock").select("product_id, location_id, quantity"),
      supabase.from("product_variants").select("id, product_id, variant_name, sku, stock_quantity, is_active").eq("is_active", true),
      supabase.from("variant_stock").select("variant_id, location_id, quantity"),
    ]);
    const prods = prodRes.data || [];
    const locs = locRes.data || [];
    const vars = varRes.data || [];
    setProducts(prods);
    setLocations(locs);
    setProductStock(stockRes.data || []);
    setVariants(vars);
    setVariantStock(vStockRes.data || []);

    const userIds = Array.from(new Set((movRes.data || []).map((m: any) => m.performed_by).filter(Boolean)));
    let profileMap = new Map<string, string>();
    if (userIds.length > 0) {
      const { data: profs } = await supabase.from("profiles").select("id, full_name").in("id", userIds);
      profileMap = new Map((profs || []).map((p: any) => [p.id, p.full_name || "Staff"]));
    }

    const varMap = new Map(vars.map((v) => [v.id, v]));
    const movs = (movRes.data || []).map((m) => ({
      ...m,
      product_name: prods.find((p) => p.id === m.product_id)?.name || "Unknown",
      variant_name: m.variant_id ? varMap.get(m.variant_id)?.variant_name ?? "—" : undefined,
      location_name: locs.find((l) => l.id === m.location_id)?.name || "—",
      performed_by_name: m.performed_by ? (profileMap.get(m.performed_by) || "Staff") : "System",
    }));
    setMovements(movs);
    setLoading(false);
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const variantsForProduct = (pid: string) => variants.filter((v) => v.product_id === pid);
  const productHasVariants = (pid: string) => variantsForProduct(pid).length > 0;

  // Stock for the table column (depends on overviewLocation filter)
  const productStockForView = (pid: string): number => {
    if (productHasVariants(pid)) {
      const vIds = variantsForProduct(pid).map((v) => v.id);
      if (overviewLocation === "all") {
        return vIds.reduce((acc, vid) => acc + (variants.find((v) => v.id === vid)?.stock_quantity ?? 0), 0);
      }
      return variantStock
        .filter((s) => vIds.includes(s.variant_id) && s.location_id === overviewLocation)
        .reduce((a, s) => a + s.quantity, 0);
    }
    if (overviewLocation === "all") {
      return products.find((p) => p.id === pid)?.stock_quantity ?? 0;
    }
    return productStock.find((s) => s.product_id === pid && s.location_id === overviewLocation)?.quantity ?? 0;
  };

  const variantStockForView = (vid: string): number => {
    if (overviewLocation === "all") {
      return variants.find((v) => v.id === vid)?.stock_quantity ?? 0;
    }
    return variantStock.find((s) => s.variant_id === vid && s.location_id === overviewLocation)?.quantity ?? 0;
  };

  const productStockAtLocation = (pid: string, lid: string): number =>
    productStock.find((s) => s.product_id === pid && s.location_id === lid)?.quantity ?? 0;

  const variantStockAtLocation = (vid: string, lid: string): number =>
    variantStock.find((s) => s.variant_id === vid && s.location_id === lid)?.quantity ?? 0;

  /** Per-branch quantities for a product (summing variants) or a single variant. */
  const breakdown = (pid: string, vid?: string) =>
    locations.map((l) => ({
      id: l.id,
      name: l.name,
      qty: vid
        ? variantStockAtLocation(vid, l.id)
        : productHasVariants(pid)
          ? variantsForProduct(pid).reduce((a, v) => a + variantStockAtLocation(v.id, l.id), 0)
          : productStockAtLocation(pid, l.id),
    }));

  const openRequestTransfer = (pid: string, vid: string | undefined, toLoc: string) => {
    const others = breakdown(pid, vid).filter((b) => b.id !== toLoc && b.qty > 0).sort((a, b) => b.qty - a.qty);
    setTransferProduct(pid);
    setTransferVariant(vid ?? "");
    setTransferTo(toLoc);
    setTransferFrom(others[0]?.id ?? "");
    setTransferQty(1);
    setTransferOpen(true);
  };

  const OtherBranches = ({ pid, vid }: { pid: string; vid?: string }) => {
    if (overviewLocation === "all" || locations.length < 2) return null;
    const others = breakdown(pid, vid).filter((b) => b.id !== overviewLocation && b.qty > 0);
    if (others.length === 0) return <span className="text-xs text-muted-foreground">None elsewhere</span>;
    const total = others.reduce((a, b) => a + b.qty, 0);
    return (
      <div className="flex flex-col gap-1">
        <span className="text-xs font-medium text-primary">{total} in {others.length} other branch{others.length > 1 ? "es" : ""}</span>
        <span className="text-[11px] text-muted-foreground leading-tight">
          {others.map((o) => `${o.name}: ${o.qty}`).join(" · ")}
        </span>
        <Button variant="outline" size="sm" className="h-7 w-fit text-xs" onClick={() => openRequestTransfer(pid, vid, overviewLocation)}>
          <ArrowRightLeft className="h-3 w-3 mr-1" /> Request transfer
        </Button>
      </div>
    );
  };

  // Each size and colour counts on its own: the total of a product hides an option that is sold out.
  const lowStockRows = products.filter((p) => p.is_active).flatMap((p) => {
    const options = variantsForProduct(p.id);
    return options.length
      ? options.map((v) => ({ product: p, variant: v as Variant | null, quantity: v.stock_quantity ?? 0 }))
      : [{ product: p, variant: null as Variant | null, quantity: p.stock_quantity }];
  }).filter((r) => r.quantity <= r.product.low_stock_threshold).sort((a, b) => a.quantity - b.quantity);
  const outOfStock = lowStockRows.filter((r) => r.quantity <= 0);
  const filtered = products
    .filter((p) =>
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      (p.sku || "").toLowerCase().includes(search.toLowerCase())
    )
    .sort((a, b) => {
      switch (sortBy) {
        case "name_desc": return b.name.localeCompare(a.name);
        case "stock_asc": return (a.stock_quantity ?? 0) - (b.stock_quantity ?? 0);
        case "stock_desc": return (b.stock_quantity ?? 0) - (a.stock_quantity ?? 0);
        case "low_stock":
          return (a.stock_quantity - a.low_stock_threshold) - (b.stock_quantity - b.low_stock_threshold);
        default: return a.name.localeCompare(b.name);
      }
    });

  const openAdjustProduct = (p: Product) => {
    setAdjustProduct(p);
    setAdjustVariant(null);
    setAdjustNewQty(productStockAtLocation(p.id, myLocations[0]?.id || ""));
    setAdjustType("adjustment");
    setAdjustReason("");
    setAdjustLocation(myLocations[0]?.id || "");
    setAdjustOpen(true);
  };

  const openAdjustVariant = (p: Product, v: Variant) => {
    setAdjustProduct(p);
    setAdjustVariant(v);
    setAdjustNewQty(variantStockAtLocation(v.id, myLocations[0]?.id || ""));
    setAdjustType("adjustment");
    setAdjustReason("");
    setAdjustLocation(myLocations[0]?.id || "");
    setAdjustOpen(true);
  };

  // When location changes inside the dialog, reset the new-qty field to that location's current stock
  useEffect(() => {
    if (!adjustOpen || !adjustLocation) return;
    if (adjustVariant) setAdjustNewQty(variantStockAtLocation(adjustVariant.id, adjustLocation));
    else if (adjustProduct) setAdjustNewQty(productStockAtLocation(adjustProduct.id, adjustLocation));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adjustLocation, adjustOpen]);

  const handleAdjust = async () => {
    if (!adjustProduct || !adjustLocation) {
      toast({ title: "Select a location", variant: "destructive" });
      return;
    }
    if (adjustNewQty < 0) {
      toast({ title: "Quantity cannot be negative", variant: "destructive" });
      return;
    }

    if (adjustVariant) {
      const { error } = await supabase.rpc("adjust_variant_stock", {
        p_variant_id: adjustVariant.id,
        p_location_id: adjustLocation,
        p_new_quantity: adjustNewQty,
        p_movement_type: adjustType,
        p_reason: adjustReason || null,
      });
      if (error) { toast({ title: "Error", description: error.message, variant: "destructive" }); return; }
      toast({ title: "Variant stock updated", description: `${adjustProduct.name} — ${adjustVariant.variant_name}` });
    } else {
      const prev = productStockAtLocation(adjustProduct.id, adjustLocation);
      const { error: upErr } = await supabase
        .from("product_stock")
        .upsert(
          { product_id: adjustProduct.id, location_id: adjustLocation, quantity: adjustNewQty },
          { onConflict: "product_id,location_id" }
        );
      if (upErr) { toast({ title: "Error", description: upErr.message, variant: "destructive" }); return; }
      await supabase.from("stock_movements").insert({
        product_id: adjustProduct.id,
        movement_type: adjustType,
        quantity: adjustNewQty - prev,
        previous_stock: prev,
        new_stock: adjustNewQty,
        reason: adjustReason || null,
        performed_by: user?.id || null,
        location_id: adjustLocation,
      });
      toast({ title: "Stock updated", description: `${adjustProduct.name}: ${prev} → ${adjustNewQty}` });
    }

    setAdjustOpen(false);
    setAdjustProduct(null);
    setAdjustVariant(null);
    fetchAll();
  };

  const handleTransfer = async () => {
    if (!transferProduct || !transferFrom || !transferTo || transferQty <= 0) return;
    if (transferFrom === transferTo) {
      toast({ title: "Error", description: "Source and destination must differ", variant: "destructive" });
      return;
    }

    if (transferVariant) {
      const { error } = await supabase.rpc("transfer_variant_stock", {
        p_variant_id: transferVariant,
        p_from_location: transferFrom,
        p_to_location: transferTo,
        p_quantity: transferQty,
      });
      if (error) { toast({ title: "Transfer failed", description: error.message, variant: "destructive" }); return; }
    } else {
      const { error } = await supabase.rpc("transfer_stock", {
        p_product_id: transferProduct,
        p_from_location: transferFrom,
        p_to_location: transferTo,
        p_quantity: transferQty,
      });
      if (error) { toast({ title: "Transfer failed", description: error.message, variant: "destructive" }); return; }
    }

    toast({ title: "Stock transferred" });
    setTransferOpen(false);
    setTransferQty(1);
    setTransferProduct("");
    setTransferVariant("");
    setTransferFrom("");
    setTransferTo("");
    fetchAll();
  };

  const stockBadge = (qty: number, threshold: number) => {
    if (qty <= 0) return <Badge variant="destructive">Out of Stock</Badge>;
    if (qty <= threshold) return <Badge className="bg-yellow-100 text-yellow-800 hover:bg-yellow-100">Low Stock</Badge>;
    return <Badge variant="secondary">In Stock</Badge>;
  };

  const movementBadge = (type: string) => {
    const colors: Record<string, string> = {
      sale: "bg-blue-100 text-blue-800",
      restock: "bg-green-100 text-green-800",
      adjustment: "bg-orange-100 text-orange-800",
      return: "bg-purple-100 text-purple-800",
      transfer: "bg-cyan-100 text-cyan-800",
    };
    return <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium capitalize ${colors[type] || ""}`}>{type}</span>;
  };

  if (loading) {
    return <div className="flex items-center justify-center h-64 text-muted-foreground">Loading stock data...</div>;
  }

  const transferVariants = transferProduct ? variantsForProduct(transferProduct) : [];

  return (
    <div className="space-y-6">
      <div className="toolbar-row justify-between">
        <h1 className="font-serif text-2xl font-semibold">Stock Management</h1>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setTransferOpen(true)}>
            <ArrowRightLeft className="h-4 w-4 mr-2" /> Transfer
          </Button>
        </div>
      </div>


      {/* Summary cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total Products</CardTitle>
            <Package className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent><div className="text-2xl font-bold">{products.length}</div></CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Locations</CardTitle>
            <Warehouse className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent><div className="text-2xl font-bold">{locations.length}</div></CardContent>
        </Card>
        <Card className={lowStockRows.length > 0 ? "border-yellow-300 bg-yellow-50/50" : ""}>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Low Stock</CardTitle>
            <AlertTriangle className="h-4 w-4 text-yellow-600" />
          </CardHeader>
          <CardContent><div className="text-2xl font-bold text-yellow-700">{lowStockRows.length}</div></CardContent>
        </Card>
        <Card className={outOfStock.length > 0 ? "border-destructive/50 bg-destructive/5" : ""}>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Out of Stock</CardTitle>
            <AlertTriangle className="h-4 w-4 text-destructive" />
          </CardHeader>
          <CardContent><div className="text-2xl font-bold text-destructive">{outOfStock.length}</div></CardContent>
        </Card>
      </div>

      <Tabs defaultValue={new URLSearchParams(window.location.search).get("view") === "low-stock" ? "low-stock" : "overview"}>
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="low-stock">Low Stock Alerts</TabsTrigger>
          <TabsTrigger value="movements">Movement Log</TabsTrigger>
        </TabsList>

        {/* Overview Tab */}
        <TabsContent value="overview" className="space-y-4">
          <div className="toolbar-row">
            <div className="relative min-w-0 flex-1 basis-48 sm:max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input placeholder="Search by name or SKU..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10" />
            </div>
            <Select value={overviewLocation} onValueChange={setOverviewLocation}>
              <SelectTrigger className="w-full sm:w-56"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Locations (total)</SelectItem>
                {locations.map((l) => <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={sortBy} onValueChange={setSortBy}>
              <SelectTrigger className="w-full sm:w-[180px]"><SelectValue placeholder="Sort by" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="name_asc">Name (A → Z)</SelectItem>
                <SelectItem value="name_desc">Name (Z → A)</SelectItem>
                <SelectItem value="stock_asc">Stock (low → high)</SelectItem>
                <SelectItem value="stock_desc">Stock (high → low)</SelectItem>
                <SelectItem value="low_stock">Below threshold first</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="rounded-md border overflow-x-auto scroll-touch">
            <Table>

              <TableHeader>
                <TableRow>
                  <TableHead className="w-8" />
                  <TableHead>Product / Variant</TableHead>
                  <TableHead>SKU</TableHead>
                  <TableHead>Stock {overviewLocation === "all" ? "(total)" : `at ${locations.find(l => l.id === overviewLocation)?.name || ""}`}</TableHead>
                  <TableHead>Threshold</TableHead>
                  <TableHead>Status</TableHead>
                  {overviewLocation !== "all" && <TableHead>Other branches</TableHead>}
                  <TableHead className="w-24">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.length === 0 ? (
                  <TableRow><TableCell colSpan={8} className="text-center py-8 text-muted-foreground">No products found</TableCell></TableRow>
                ) : filtered.map((p) => {
                  const qty = productStockForView(p.id);
                  const hasVar = productHasVariants(p.id);
                  const isOpen = !!expanded[p.id];
                  return (
                    <Fragment key={p.id}>
                      <TableRow className={hasVar ? "bg-muted/30" : ""}>
                        <TableCell>
                          {hasVar ? (
                            <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => setExpanded({ ...expanded, [p.id]: !isOpen })}>
                              {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                            </Button>
                          ) : null}
                        </TableCell>
                        <TableCell className="font-medium">
                          <div className="flex items-center gap-3 min-w-0">
                            <ProductThumb src={visibleImages(p)[0]} alt={p.name} className="h-9 w-9" />
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="truncate">{p.name}</span>
                              {hasVar && <Badge variant="outline" className="text-[10px] px-1.5 py-0 shrink-0">{variantsForProduct(p.id).length} variants</Badge>}
                            </div>
                          </div>
                        </TableCell>

                        <TableCell className="text-muted-foreground">{p.sku || "—"}</TableCell>
                        <TableCell className={qty <= p.low_stock_threshold ? "text-destructive font-semibold" : ""}>{qty}</TableCell>
                        <TableCell>{p.low_stock_threshold}</TableCell>
                        <TableCell>{stockBadge(qty, p.low_stock_threshold)}</TableCell>
                        {overviewLocation !== "all" && <TableCell>{hasVar ? <span className="text-xs text-muted-foreground">{breakdown(p.id).filter(b => b.id !== overviewLocation).reduce((a, b) => a + b.qty, 0)} elsewhere</span> : <OtherBranches pid={p.id} />}</TableCell>}
                        <TableCell>
                          {hasVar ? (
                            <span className="text-xs text-muted-foreground">expand →</span>
                          ) : (
                            <Button variant="outline" size="sm" onClick={() => openAdjustProduct(p)}>
                              <Plus className="h-3 w-3 mr-1" /> Adjust
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                      {hasVar && isOpen && variantsForProduct(p.id).map((v) => {
                        const vQty = variantStockForView(v.id);
                        return (
                          <TableRow key={v.id} className="bg-background">
                            <TableCell />
                            <TableCell className="pl-8 text-sm">↳ {v.variant_name}</TableCell>
                            <TableCell className="text-muted-foreground text-xs">{v.sku || "—"}</TableCell>
                            <TableCell className={vQty <= 0 ? "text-destructive font-medium" : ""}>{vQty}</TableCell>
                            <TableCell className="text-muted-foreground text-xs">—</TableCell>
                            <TableCell>{vQty <= 0 ? <Badge variant="destructive" className="text-[10px]">Out</Badge> : <Badge variant="secondary" className="text-[10px]">In stock</Badge>}</TableCell>
                            {overviewLocation !== "all" && <TableCell><OtherBranches pid={p.id} vid={v.id} /></TableCell>}
                            <TableCell>
                              <Button variant="outline" size="sm" onClick={() => openAdjustVariant(p, v)}>
                                <Plus className="h-3 w-3 mr-1" /> Adjust
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        {/* Low Stock Tab */}
        <TabsContent value="low-stock" className="space-y-4">
          {lowStockRows.length === 0 ? (
            <Card><CardContent className="py-8 text-center text-muted-foreground">All products are well stocked!</CardContent></Card>
          ) : (
            <div className="rounded-md border overflow-x-auto scroll-touch">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Product</TableHead>
                    <TableHead>SKU</TableHead>
                    <TableHead>Current Stock</TableHead>
                    <TableHead>Threshold</TableHead>
                    <TableHead>Deficit</TableHead>
                    <TableHead className="w-24">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lowStockRows.map(({ product: p, variant: v, quantity }) => (
                    <TableRow key={v?.id ?? p.id}>
                      <TableCell className="font-medium">
                        <div className="flex items-center gap-3 min-w-0">
                          <ProductThumb src={visibleImages(p)[0]} alt={p.name} className="h-9 w-9" />
                          <span className="min-w-0">
                            <span className="block truncate">{p.name}</span>
                            {v && <span className="block text-xs font-normal text-muted-foreground">{v.variant_name}</span>}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-muted-foreground">{v?.sku || p.sku || "—"}</TableCell>
                      <TableCell className="text-destructive font-semibold">{quantity}</TableCell>
                      <TableCell>{p.low_stock_threshold}</TableCell>
                      <TableCell className="text-destructive">{p.low_stock_threshold - quantity}</TableCell>
                      <TableCell>
                        <Button variant="outline" size="sm" onClick={() => { if (v) openAdjustVariant(p, v); else openAdjustProduct(p); setAdjustType("restock"); }}>
                          Restock
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        {/* Movement Log Tab */}
        <TabsContent value="movements" className="space-y-4">
          <div className="rounded-md border overflow-x-auto scroll-touch">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Product</TableHead>
                  <TableHead>Variant</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Qty</TableHead>
                  <TableHead>Before → After</TableHead>
                  <TableHead>Location</TableHead>
                  <TableHead>By</TableHead>
                  <TableHead>Reason</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {movements.length === 0 ? (
                  <TableRow><TableCell colSpan={9} className="text-center py-8 text-muted-foreground">No movements recorded</TableCell></TableRow>
                ) : movements.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="text-sm text-muted-foreground">{new Date(m.created_at).toLocaleString()}</TableCell>
                    <TableCell className="font-medium">{m.product_name}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{m.variant_name || "—"}</TableCell>
                    <TableCell>{movementBadge(m.movement_type)}</TableCell>
                    <TableCell className={m.quantity > 0 ? "text-green-600 font-medium" : "text-destructive font-medium"}>
                      {m.quantity > 0 ? `+${m.quantity}` : m.quantity}
                    </TableCell>
                    <TableCell className="text-sm">{m.previous_stock} → {m.new_stock}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{m.location_name}</TableCell>
                    <TableCell className="text-sm">{(m as any).performed_by_name || "—"}</TableCell>
                    <TableCell className="text-sm text-muted-foreground max-w-[200px] truncate">{m.reason || "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TabsContent>
      </Tabs>

      {/* Adjust Stock Dialog */}
      <Dialog open={adjustOpen} onOpenChange={setAdjustOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Adjust Stock — {adjustProduct?.name}
              {adjustVariant && <span className="text-muted-foreground font-normal"> · {adjustVariant.variant_name}</span>}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="text-sm text-muted-foreground">
              {adjustVariant ? (
                <>Variant total: <span className="font-semibold text-foreground">{adjustVariant.stock_quantity}</span></>
              ) : (
                <>Total stock: <span className="font-semibold text-foreground">{adjustProduct?.stock_quantity}</span></>
              )}
              {adjustLocation && (
                <span className="ml-2">· At {locations.find(l => l.id === adjustLocation)?.name}: <span className="font-semibold text-foreground">
                  {adjustVariant
                    ? variantStockAtLocation(adjustVariant.id, adjustLocation)
                    : adjustProduct ? productStockAtLocation(adjustProduct.id, adjustLocation) : 0}
                </span></span>
              )}
            </div>
            <div>
              <Label>Location *</Label>
              <Select value={adjustLocation} onValueChange={setAdjustLocation}>
                <SelectTrigger><SelectValue placeholder="Select location" /></SelectTrigger>
                <SelectContent>
                  {myLocations.map((l) => <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Movement Type</Label>
              <Select value={adjustType} onValueChange={(v) => setAdjustType(v as any)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="restock">Restock</SelectItem>
                  <SelectItem value="adjustment">Adjustment</SelectItem>
                  <SelectItem value="return">Return</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>New Quantity at this Location</Label>
              <Input type="number" min={0} value={adjustNewQty} onChange={(e) => setAdjustNewQty(+e.target.value)} />
              <p className="text-xs text-muted-foreground mt-1">
                Set the absolute on-hand count for this location. The difference will be logged.
              </p>
            </div>
            <div>
              <Label>Reason (optional)</Label>
              <Textarea value={adjustReason} onChange={(e) => setAdjustReason(e.target.value)} placeholder="e.g. Received from supplier" />
            </div>
            <Button onClick={handleAdjust} className="w-full">Confirm Adjustment</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Transfer Dialog */}
      <Dialog open={transferOpen} onOpenChange={setTransferOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Transfer Stock Between Locations</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>Product</Label>
              <Select value={transferProduct} onValueChange={(v) => { setTransferProduct(v); setTransferVariant(""); }}>
                <SelectTrigger><SelectValue placeholder="Select product" /></SelectTrigger>
                <SelectContent>
                  {products.map((p) => <SelectItem key={p.id} value={p.id}>{p.name} (Total: {p.stock_quantity})</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {transferVariants.length > 0 && (
              <div>
                <Label>Variant *</Label>
                <Select value={transferVariant} onValueChange={setTransferVariant}>
                  <SelectTrigger><SelectValue placeholder="Select variant" /></SelectTrigger>
                  <SelectContent>
                    {transferVariants.map((v) => <SelectItem key={v.id} value={v.id}>{v.variant_name} (Total: {v.stock_quantity})</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>From Location</Label>
                <Select value={transferFrom} onValueChange={setTransferFrom}>
                  <SelectTrigger><SelectValue placeholder="Source" /></SelectTrigger>
                  <SelectContent>
                    {locations.map((l) => (
                      <SelectItem key={l.id} value={l.id}>
                        {l.name}
                        {transferVariant
                          ? ` (${variantStockAtLocation(transferVariant, l.id)})`
                          : transferProduct ? ` (${productStockAtLocation(transferProduct, l.id)})` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>To Location</Label>
                <Select value={transferTo} onValueChange={setTransferTo}>
                  <SelectTrigger><SelectValue placeholder="Destination" /></SelectTrigger>
                  <SelectContent>
                    {locations.map((l) => (
                      <SelectItem key={l.id} value={l.id}>
                        {l.name}
                        {transferVariant
                          ? ` (${variantStockAtLocation(transferVariant, l.id)})`
                          : transferProduct ? ` (${productStockAtLocation(transferProduct, l.id)})` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label>Quantity</Label>
              <Input type="number" min={1} value={transferQty} onChange={(e) => setTransferQty(+e.target.value)} />
            </div>
            <Button onClick={handleTransfer} className="w-full" disabled={transferVariants.length > 0 && !transferVariant}>
              Confirm Transfer
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
