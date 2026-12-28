import { useEffect, useState } from "react";
import { visibleImages } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { adminProducts, adminVariants } from "@/lib/adminProducts";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { ProductThumb } from "@/components/ui/product-thumb";
import { Plus, Pencil, Trash2, Search, Sparkles, Loader2, Languages, Wand2, Scissors, Type, ClipboardPaste, X, Package, History } from "lucide-react";
import { ProductHistoryDrawer } from "@/components/admin/ProductHistoryDrawer";
import { BranchFilter } from "@/components/admin/BranchFilter";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { toast } from "@/hooks/use-toast";
import { ProductImageUpload } from "@/components/admin/ProductImageUpload";
import { ProductAutoFill } from "@/components/admin/ProductAutoFill";
import { guessCategory, listToText, matchCategoryName, textToList, type ProductDetails } from "@/lib/productDetails";
import { loadExistingSkus, nextSku } from "@/lib/sku";
import { slugify } from "@/lib/csv";
import { saveFormStock } from "@/lib/stock";
import { percentOff, regularPrice, applyPercentOff } from "@/lib/discount";
import { VariantManager, persistVariants, type OptionsSchema, type VariantRow, DEFAULT_OPTIONS } from "@/components/admin/VariantManager";
import type { Tables, TablesInsert } from "@/integrations/supabase/types";
import { LanguageSelector } from "@/components/admin/studio/LanguageSelector";
import {
  LANGUAGE_OPTIONS,
  StudioLanguage,
  useStudioLanguage,
} from "@/lib/studioLanguage";

type Product = Tables<"products">;
type Category = Tables<"categories">;
type StockLocation = Tables<"stock_locations">;

export default function Products() {
  const { canManageStock, isBranchLocked, assignedLocationId } = useAuth();

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [locations, setLocations] = useState<StockLocation[]>([]);
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<string>("name_asc");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [branch, setBranch] = useState<string>("all");
  const [branchQty, setBranchQty] = useState<Record<string, number>>({});
  useEffect(() => {
    if (isBranchLocked && assignedLocationId) setBranch(assignedLocationId);
  }, [isBranchLocked, assignedLocationId]);
  useEffect(() => {
    if (branch === "all") return;
    let active = true;
    (async () => {
      const [ps, vs] = await Promise.all([
        supabase.from("product_stock").select("product_id, quantity").eq("location_id", branch),
        supabase.from("variant_stock").select("quantity, product_variants!inner(product_id, is_active)").eq("location_id", branch),
      ]);
      if (!active) return;
      const map: Record<string, number> = {};
      const varTotals: Record<string, number> = {};
      ((vs.data as any[]) || []).forEach((r) => {
        if (r.product_variants?.is_active === false) return;
        const pid = r.product_variants?.product_id;
        if (pid) varTotals[pid] = (varTotals[pid] || 0) + (r.quantity || 0);
      });
      ((ps.data as any[]) || []).forEach((r) => { map[r.product_id] = r.quantity || 0; });
      Object.assign(map, varTotals); // products with variants use their variants' total
      setBranchQty(map);
    })();
    return () => { active = false; };
  }, [branch]);
  const [loading, setLoading] = useState(true);
  const [suppliers, setSuppliers] = useState<{ id: string; name: string }[]>([]);
  // The Dashboard opens this form with ?new=1.
  const [dialogOpen, setDialogOpen] = useState(() => new URLSearchParams(window.location.search).get("new") === "1");
  const [editing, setEditing] = useState<Product | null>(null);
  const [locationStock, setLocationStock] = useState<Record<string, number>>({});
  /** Stock when the form opened, so that saving sends only what was changed. */
  const [loadedStock, setLoadedStock] = useState<Record<string, number>>({});
  const [optionsSchema, setOptionsSchema] = useState<OptionsSchema>({ ...DEFAULT_OPTIONS });
  const [variantRows, setVariantRows] = useState<VariantRow[]>([]);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiBatchLoading, setAiBatchLoading] = useState(false);
  const { language: descLang, setLanguage: setDescLang } = useStudioLanguage();

  const generateDescription = async () => {
    if (!form.name) {
      toast({ title: "Enter a product name first", variant: "destructive" });
      return;
    }
    setAiLoading(true);
    try {
      const cat = categories.find((c) => c.id === form.category_id)?.name;
      const { data, error } = await supabase.functions.invoke("gemini-generate", {
        body: {
          mode: "description",
          product: { name: form.name, price: form.price, category: cat, attributes: form.ai_attributes },
          language: descLang,
        },
      });
      if (error) throw error;
      if (!data?.text) throw new Error("Empty response");
      setForm((f) => ({
        ...f,
        ...(descLang === "en" ? { description: data.text } : {}),
        ...(descLang === "fr" ? { description_fr: data.text } : {}),
        ...(descLang === "rw" ? { description_rw: data.text } : {}),
      }));
      toast({ title: `Description generated (${descLang.toUpperCase()})` });
    } catch (e: any) {
      toast({ title: "AI failed", description: e.message, variant: "destructive" });
    } finally {
      setAiLoading(false);
    }
  };

  const generateAllDescriptions = async () => {
    if (!form.name) {
      toast({ title: "Enter a product name first", variant: "destructive" });
      return;
    }
    setAiBatchLoading(true);
    try {
      const cat = categories.find((c) => c.id === form.category_id)?.name;
      const { data, error } = await supabase.functions.invoke("gemini-generate", {
        body: {
          mode: "description",
          product: { name: form.name, price: form.price, category: cat, attributes: form.ai_attributes },
          languages: ["en", "fr", "rw"],
        },
      });
      if (error) throw error;
      const texts = data?.texts as Partial<Record<StudioLanguage, string>> | undefined;
      if (!texts) throw new Error("Empty response");
      setForm((f) => ({
        ...f,
        description: texts.en ?? f.description,
        description_fr: texts.fr ?? f.description_fr,
        description_rw: texts.rw ?? f.description_rw,
      }));
      toast({ title: "Descriptions generated in 3 languages" });
    } catch (e: any) {
      toast({ title: "AI failed", description: e.message, variant: "destructive" });
    } finally {
      setAiBatchLoading(false);
    }
  };

  const currentDescField = (l: StudioLanguage) =>
    l === "fr" ? "description_fr" : l === "rw" ? "description_rw" : "description";

  const getCurrentDesc = () => {
    const key = currentDescField(descLang) as "description" | "description_fr" | "description_rw";
    return (form[key] as string) || "";
  };

  const transformDescription = async (mode: "polish" | "shorten") => {
    const text = getCurrentDesc();
    if (!text.trim()) {
      toast({ title: "No description to transform", description: "Generate or write one first.", variant: "destructive" });
      return;
    }
    setAiLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("gemini-generate", {
        body: { mode, text, language: descLang },
      });
      if (error) throw error;
      if (!data?.text) throw new Error("Empty response");
      const key = currentDescField(descLang);
      setForm((f) => ({ ...f, [key]: data.text }));
      toast({ title: mode === "polish" ? "Description polished" : "Description shortened" });
    } catch (e: any) {
      toast({ title: "AI failed", description: e.message, variant: "destructive" });
    } finally {
      setAiLoading(false);
    }
  };

  const generateNameFromDescription = async () => {
    const text = getCurrentDesc();
    if (!text.trim()) {
      toast({ title: "Write or generate a description first", variant: "destructive" });
      return;
    }
    setAiLoading(true);
    try {
      const cat = categories.find((c) => c.id === form.category_id)?.name;
      const { data, error } = await supabase.functions.invoke("gemini-generate", {
        body: { mode: "name", text, language: descLang, product: { category: cat } },
      });
      if (error) throw error;
      if (!data?.text) throw new Error("Empty response");
      const cleaned = String(data.text).replace(/^["'`]+|["'`.!?]+$/g, "").trim();
      setForm((f) => ({ ...f, name: cleaned }));
      toast({ title: "Name suggested", description: cleaned });
    } catch (e: any) {
      toast({ title: "AI failed", description: e.message, variant: "destructive" });
    } finally {
      setAiLoading(false);
    }
  };

  const [form, setForm] = useState({
    name: "",
    slug: "",
    description: "",
    description_fr: "",
    description_rw: "",
    price: 0,
    compare_at_price: null as number | null,
    cost_price: 0,
    sku: "",
    low_stock_threshold: 5,
    category_id: "",
    tax_enabled: true,
    is_active: true,
    is_online: false,
    country_of_origin: "",
    supplier_invoice: "",
    supplier_id: "",
    featured: false,
    images: [] as string[],
    hidden_images: [] as string[],
    ai_attributes: {} as Record<string, string>,
    // One item per line; saved as the key_features / whats_included lists.
    key_features_text: "",
    whats_included_text: "",
  });
  const [autoFillOpen, setAutoFillOpen] = useState(false);
  // The two list columns come from a migration; until it is applied, leave
  // them out of saves so products can still be created and edited.
  const [detailListsReady, setDetailListsReady] = useState(false);
  useEffect(() => {
    // Ask for the columns directly: an empty catalogue proves nothing.
    supabase
      .from("products")
      .select("key_features")
      .limit(1)
      .then(({ error }) => setDetailListsReady(!error));
  }, []);

  /** Fills the form; returns the category name it pre-selected, if any. */
  const applyAutoFill = (d: ProductDetails): string | null => {
    // Only choose a category when none is set, so an existing choice is kept.
    const categoryId = form.category_id
      ? null
      : matchCategoryName(d.category, categories) ?? guessCategory(d, categories);
    setForm((f) => ({
      ...f,
      name: d.title || f.name,
      description: d.description || f.description,
      key_features_text: d.key_features.length ? listToText(d.key_features) : f.key_features_text,
      whats_included_text: d.whats_included.length ? listToText(d.whats_included) : f.whats_included_text,
      category_id: f.category_id || categoryId || "",
    }));
    if (d.description) setDescLang("en");
    return categoryId ? categories.find((c) => c.id === categoryId)?.name ?? null : null;
  };

  // Admin edits "regular price" + "% off"; stored as price + compare_at_price.
  const productRegular = regularPrice(form.price, form.compare_at_price) ?? 0;
  const productPct = percentOff(form.price, form.compare_at_price);
  const setProductPricing = (regular: number, pct: number) => {
    const next = applyPercentOff(regular || 0, pct);
    setForm((f) => ({ ...f, price: next.price, compare_at_price: next.compare_at_price }));
    // The product discount applies to every variant that has its own price.
    if (pct !== productPct) {
      setVariantRows((rows) =>
        rows.map((r) => {
          const reg = regularPrice(r.price_override, r.compare_at_price);
          if (reg == null) return r;
          const v = applyPercentOff(reg, pct);
          return { ...r, price_override: v.price, compare_at_price: v.compare_at_price };
        })
      );
    }
  };

  const fetchData = async () => {
    const [prodRes, catRes, locRes] = await Promise.all([
      adminProducts("*").order("created_at", { ascending: false }),
      supabase.from("categories").select("*").order("name"),
      supabase.from("stock_locations").select("*").eq("is_active", true).order("name"),
    ]);
    setProducts(prodRes.data || []);
    setCategories(catRes.data || []);
    setLocations(locRes.data || []);
    setLoading(false);
  };

  useEffect(() => { fetchData(); }, []);
  useEffect(() => {
    if (canManageStock) void supabase.from("suppliers").select("id, name").order("name").then(({ data }) => setSuppliers(data ?? []));
  }, [canManageStock]);

  const resetForm = () => {
    setForm({ name: "", slug: "", description: "", description_fr: "", description_rw: "", price: 0, compare_at_price: null, cost_price: 0, sku: "", low_stock_threshold: 5, category_id: "", tax_enabled: true, is_active: true, is_online: false, country_of_origin: "", supplier_invoice: "", supplier_id: "", featured: false, images: [], hidden_images: [], ai_attributes: {}, key_features_text: "", whats_included_text: "" });
    setLocationStock({});
    setLoadedStock({});
    setOptionsSchema({ ...DEFAULT_OPTIONS });
    setVariantRows([]);
    setEditing(null);
  };

  const openEdit = async (p: Product) => {
    setEditing(p);
    setForm({
      name: p.name,
      slug: p.slug,
      description: p.description || "",
      description_fr: (p as any).description_fr || "",
      description_rw: (p as any).description_rw || "",
      price: p.price,
      compare_at_price: (p as any).compare_at_price ?? null,
      cost_price: p.cost_price,
      sku: p.sku || "",
      low_stock_threshold: p.low_stock_threshold,
      category_id: p.category_id || "",
      tax_enabled: p.tax_enabled,
      is_active: p.is_active,
      is_online: (p as any).is_online ?? false,
      country_of_origin: (p as any).country_of_origin || "",
      supplier_invoice: (p as any).supplier_invoice || "",
      supplier_id: (p as any).supplier_id || "",
      featured: p.featured,
      images: p.images || [],
      hidden_images: ((p as any).hidden_images ?? []) as string[],
      ai_attributes: ((p as any).ai_attributes ?? {}) as Record<string, string>,
      key_features_text: listToText((p as any).key_features),
      whats_included_text: listToText((p as any).whats_included),
    });
    // Load per-location stock
    const { data } = await supabase
      .from("product_stock")
      .select("location_id, quantity")
      .eq("product_id", p.id);
    const map: Record<string, number> = {};
    (data || []).forEach((r) => { map[r.location_id] = r.quantity; });
    setLocationStock(map);
    setLoadedStock(map);

    // Load variant schema + variants + variant stock
    const schema = ((p as any).variant_attributes ?? {}) as OptionsSchema;
    const { data: vData } = await adminVariants(
      "id, product_id, variant_name, attributes, sku, price_override, compare_at_price, cost_price, is_active, image_url, description",
      (q) => q.eq("product_id", p.id).eq("is_active", true),
    );
    // Make sure every option value used by an existing variant is in the
    // schema, so editing options can't orphan (and reset) existing variants.
    const merged: OptionsSchema = Object.fromEntries(Object.entries(schema).map(([k, vals]) => [k, [...vals]]));
    (vData ?? []).forEach((v: any) => {
      Object.entries((v.attributes ?? {}) as Record<string, string>).forEach(([k, val]) => {
        if (!val) return;
        merged[k] = merged[k] ?? [];
        if (!merged[k].includes(val)) merged[k].push(val);
      });
    });
    setOptionsSchema(Object.keys(merged).length > 0 ? merged : { ...DEFAULT_OPTIONS });
    const variantIds = (vData ?? []).map((v) => v.id);
    let stockByVariant: Record<string, Record<string, number>> = {};
    if (variantIds.length > 0) {
      const { data: vsData } = await supabase
        .from("variant_stock")
        .select("variant_id, location_id, quantity")
        .in("variant_id", variantIds);
      (vsData ?? []).forEach((r: any) => {
        stockByVariant[r.variant_id] = stockByVariant[r.variant_id] || {};
        stockByVariant[r.variant_id][r.location_id] = r.quantity;
      });
    }
    setVariantRows(
      (vData ?? []).map((v: any) => ({
        id: v.id,
        variant_name: v.variant_name,
        attributes: (v.attributes ?? {}) as Record<string, string>,
        sku: v.sku ?? "",
        price_override: v.price_override,
        compare_at_price: v.compare_at_price ?? null,
        cost_price: v.cost_price ?? null,
        is_active: v.is_active,
        image_url: v.image_url ?? null,
        description: v.description ?? null,
        stock: stockByVariant[v.id] ?? {},
        loadedStock: stockByVariant[v.id] ?? {},
      }))
    );
    setDialogOpen(true);
  };

  const totalStock = Object.values(locationStock).reduce((a, b) => a + (b || 0), 0);

  const handleSave = async () => {
    if (!form.category_id || !categories.some((c) => c.id === form.category_id)) {
      toast({ title: "Choose a category", description: "Every product needs a category before it can be saved.", variant: "destructive" });
      return;
    }
    const slug = form.slug || slugify(form.name);
    const { images, hidden_images, key_features_text, whats_included_text, ...rest } = form;
    const hasVariants = variantRows.length > 0;
    // Keep hidden_images in sync with current images (drop any that no longer exist)
    const cleanedHidden = (hidden_images || []).filter((u) => images.includes(u));
    let sku = (form.sku || "").trim();
    if (!sku) {
      const taken = await loadExistingSkus();
      sku = nextSku(categories.find((c) => c.id === form.category_id)?.name, taken);
    }
    const payload: any = {
      ...rest,
      sku,
      slug,
      category_id: form.category_id || null,
      images: images.length > 0 ? images : null,
      hidden_images: cleanedHidden,
      // Option groups with no values (e.g. an unused default Size) aren't saved.
      variant_attributes: Object.fromEntries(Object.entries(optionsSchema).filter(([, vals]) => vals.length > 0)) as any,
      description_fr: form.description_fr || null,
      description_rw: form.description_rw || null,
      ai_attributes: form.ai_attributes as any,
      country_of_origin: form.country_of_origin.trim() || null,
      supplier_invoice: form.supplier_invoice.trim() || null,
      compare_at_price: form.compare_at_price || null,
    };
    if (detailListsReady) {
      payload.key_features = textToList(key_features_text);
      payload.whats_included = textToList(whats_included_text);
    } else if (key_features_text.trim() || whats_included_text.trim()) {
      toast({
        title: "Key Features / What's Included not saved",
        description: "The database update for these sections has not been applied yet.",
        variant: "destructive",
      });
    }
    // Sent only when changed, so that products can be saved before the database knows the column.
    if (form.supplier_id === ((editing as any)?.supplier_id ?? "")) delete payload.supplier_id;
    else payload.supplier_id = form.supplier_id || null;
    if (editing) { delete payload.is_active; delete payload.is_online; }

    let productId: string;
    if (editing) {
      const { error } = await supabase.from("products").update(payload).eq("id", editing.id);
      if (error) { toast({ title: "Error", description: error.message, variant: "destructive" }); return; }
      productId = editing.id;
      toast({ title: "Product updated" });
    } else {
      const { data, error } = await supabase.from("products").insert(payload).select("id").single();
      if (error || !data) { toast({ title: "Error", description: error?.message, variant: "destructive" }); return; }
      productId = data.id;
      toast({ title: "Product created" });
    }

    // Persist variants (and their per-location stock) when defined
    if (hasVariants) {
      const { error: vErr } = await persistVariants(productId, variantRows, sku);
      if (vErr) { toast({ title: "Variants save failed", description: vErr, variant: "destructive" }); }
      // Zero out per-product stock so it doesn't conflict with variant totals
      await supabase
        .from("product_stock")
        .update({ quantity: 0 })
        .eq("product_id", productId)
        .gt("quantity", 0);
    } else {
      // No variants: regular per-product per-location stock
      const stockErr = await saveFormStock({ productId }, locationStock, loadedStock);
      if (stockErr) { toast({ title: "Stock save failed", description: stockErr, variant: "destructive" }); }
    }

    setDialogOpen(false);
    resetForm();
    fetchData();
  };

  const [historyProduct, setHistoryProduct] = useState<Product | null>(null);

  const toggleFlag = async (p: Product, field: "is_active" | "is_online", value: boolean) => {
    const patch: any = { [field]: value };
    if (field === "is_active" && !value) patch.is_online = false;
    setProducts((prev) => prev.map((x) => (x.id === p.id ? { ...x, ...patch } : x)));
    const { error } = await supabase.from("products").update(patch).eq("id", p.id);
    if (error) {
      setProducts((prev) => prev.map((x) => (x.id === p.id ? p : x)));
      toast({ title: "Could not update", description: error.message, variant: "destructive" });
      return;
    }
    toast({
      title: field === "is_active"
        ? (value ? "Product activated" : "Product deactivated")
        : (value ? "Published to Online Shop" : "Removed from Online Shop"),
    });
  };

  const renderToggles = (p: Product) => {
    const online = !!(p as any).is_online;
    return (
      <div className="flex flex-col gap-1 text-xs">
        <label className="flex items-center gap-2 whitespace-nowrap">
          <Switch className="scale-75 origin-left" checked={p.is_active} disabled={!canManageStock} onCheckedChange={(v) => toggleFlag(p, "is_active", v)} />
          <span className={p.is_active ? "" : "text-muted-foreground"}>{p.is_active ? "Active" : "Inactive"}</span>
        </label>
        <label className="flex items-center gap-2 whitespace-nowrap" title={p.is_active ? "" : "Requires Active status"}>
          <Switch className="scale-75 origin-left" checked={online && p.is_active} disabled={!canManageStock || !p.is_active} onCheckedChange={(v) => toggleFlag(p, "is_online", v)} />
          <span className={online && p.is_active ? "" : "text-muted-foreground"}>{online && p.is_active ? "Online" : "Offline"}</span>
        </label>
      </div>
    );
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Delete this product?")) return;
    const { error } = await supabase.from("products").delete().eq("id", id);
    if (error) {
      toast({ title: "Could not delete product", description: error.message, variant: "destructive" });
      return;
    }
    // Clean up cached PhotoRoom cutouts (only on permanent delete)
    supabase.functions.invoke("image-polish", { body: { action: "cleanup", productId: id } }).catch(() => {});
    toast({ title: "Product deleted" });
    fetchData();
  };

  const formatRWF = (n: number) => new Intl.NumberFormat("en-RW", { style: "currency", currency: "RWF", minimumFractionDigits: 0 }).format(n);

  const qtyOf = (p: Product) => (branch === "all" ? p.stock_quantity ?? 0 : branchQty[p.id] ?? 0);

  const categoryName = (p: Product) => categories.find((c) => c.id === p.category_id)?.name;
  const uncategorizedCount = products.filter((p) => !categoryName(p)).length;
  const isOnline = (p: Product) => !!(p as any).is_online;
  const statusCounts = {
    online: products.filter(isOnline).length,
    offline: products.filter((p) => !isOnline(p)).length,
    active: products.filter((p) => p.is_active).length,
    inactive: products.filter((p) => !p.is_active).length,
  };

  const filtered = products
    .filter((p) => p.name.toLowerCase().includes(search.toLowerCase()))
    .filter((p) => {
      if (categoryFilter === "all") return true;
      if (categoryFilter === "none") return !categoryName(p);
      return p.category_id === categoryFilter;
    })
    .filter((p) => {
      switch (statusFilter) {
        case "online": return isOnline(p);
        case "offline": return !isOnline(p);
        case "active": return p.is_active;
        case "inactive": return !p.is_active;
        default: return true;
      }
    })
    .sort((a, b) => {
      switch (sortBy) {
        case "name_desc": return b.name.localeCompare(a.name);
        case "price_asc": return Number(a.price) - Number(b.price);
        case "price_desc": return Number(b.price) - Number(a.price);
        case "stock_asc": return qtyOf(a) - qtyOf(b);
        case "stock_desc": return qtyOf(b) - qtyOf(a);
        case "newest": return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        case "oldest": return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
        default: return a.name.localeCompare(b.name);
      }
    });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="font-serif text-2xl font-semibold">Products</h1>
        <Dialog open={dialogOpen} onOpenChange={(o) => { setDialogOpen(o); if (!o) resetForm(); }}>
          {canManageStock && (
            <DialogTrigger asChild>
              <Button><Plus className="h-4 w-4 mr-2" /> Add Product</Button>
            </DialogTrigger>
          )}
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{editing ? "Edit Product" : "New Product"}</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <div className="flex flex-col gap-2 rounded-md border border-dashed p-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-muted-foreground">
                  Paste a product write-up or let the AI read a photo to fill the name, description and sections.
                </p>
                <Button type="button" size="sm" variant="secondary" className="shrink-0" onClick={() => setAutoFillOpen(true)}>
                  <ClipboardPaste className="h-3.5 w-3.5 mr-1.5" /> Auto-fill
                </Button>
              </div>
              <ProductAutoFill
                open={autoFillOpen}
                onOpenChange={setAutoFillOpen}
                productImages={form.images}
                productName={form.name}
                category={categories.find((c) => c.id === form.category_id)?.name}
                categoryNames={categories.map((c) => c.name)}
                onApply={applyAutoFill}
              />
              <div>
                <div className="flex items-center justify-between gap-2">
                  <Label>Name</Label>
                  <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={generateNameFromDescription} disabled={aiLoading || aiBatchLoading}>
                    {aiLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Type className="h-3.5 w-3.5" />}
                    Suggest from description
                  </Button>
                </div>
                <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
              <div>
                <Label>Slug</Label>
                <Input value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} placeholder={slugify(form.name) || "auto-generated from name"} />
                <p className="text-xs text-muted-foreground mt-1">Leave blank to generate from the name.</p>
              </div>
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label>Description</Label>
                  <LanguageSelector value={descLang} onChange={setDescLang} size="xs" />
                </div>
                <div className="flex flex-wrap gap-2 my-2">
                  <Button type="button" size="sm" variant="outline" onClick={generateDescription} disabled={aiLoading || aiBatchLoading}>
                    {aiLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                    Generate ({descLang.toUpperCase()})
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => transformDescription("polish")} disabled={aiLoading || aiBatchLoading}>
                    {aiLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
                    Polish
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => transformDescription("shorten")} disabled={aiLoading || aiBatchLoading}>
                    {aiLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Scissors className="h-3.5 w-3.5" />}
                    Shorten
                  </Button>
                  <Button type="button" size="sm" variant="secondary" onClick={generateAllDescriptions} disabled={aiLoading || aiBatchLoading}>
                    {aiBatchLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Languages className="h-3.5 w-3.5" />}
                    Generate All Languages
                  </Button>
                </div>
                <Tabs value={descLang} onValueChange={(v) => setDescLang(v as StudioLanguage)}>
                  <TabsList className="grid grid-cols-3">
                    {LANGUAGE_OPTIONS.map((opt) => (
                      <TabsTrigger key={opt.value} value={opt.value} className="text-xs">
                        {opt.flag} {opt.value.toUpperCase()}
                      </TabsTrigger>
                    ))}
                  </TabsList>
                  <TabsContent value="en" className="mt-2">
                    <Textarea rows={5} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="English description" />
                  </TabsContent>
                  <TabsContent value="fr" className="mt-2">
                    <Textarea rows={5} value={form.description_fr} onChange={(e) => setForm({ ...form, description_fr: e.target.value })} placeholder="Description en français" />
                  </TabsContent>
                  <TabsContent value="rw" className="mt-2">
                    <Textarea rows={5} value={form.description_rw} onChange={(e) => setForm({ ...form, description_rw: e.target.value })} placeholder="Incamake mu Kinyarwanda" />
                  </TabsContent>
                </Tabs>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label>What's Included</Label>
                  <Textarea
                    rows={5}
                    className="mt-1.5 text-sm"
                    value={form.whats_included_text}
                    onChange={(e) => setForm({ ...form, whats_included_text: e.target.value })}
                    placeholder={"One item per line, e.g.\nSoap Dispenser: Chrome pump for liquid soap"}
                  />
                </div>
                <div>
                  <Label>Key Features</Label>
                  <Textarea
                    rows={5}
                    className="mt-1.5 text-sm"
                    value={form.key_features_text}
                    onChange={(e) => setForm({ ...form, key_features_text: e.target.value })}
                    placeholder={"One feature per line, e.g.\nDurable Construction: Thick, weighty glass"}
                  />
                </div>
                <p className="text-xs text-muted-foreground sm:col-span-2">
                  Shown on the product page under the description. Text before a colon shows in bold. Leave empty to hide a section.
                </p>
              </div>

              <div className="rounded-md border p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-sm font-medium">Product Attributes (for AI)</Label>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs"
                    onClick={() => {
                      const attrs = { ...form.ai_attributes };
                      let i = 1;
                      let key = "Attribute";
                      while (attrs[key]) { key = `Attribute ${++i}`; }
                      attrs[key] = "";
                      setForm({ ...form, ai_attributes: attrs });
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" /> Add
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Key facts (Size, Material, Color, etc.) that the AI must always include in descriptions.
                </p>
                {Object.keys(form.ai_attributes).length === 0 ? (
                  <p className="text-xs text-muted-foreground italic">No attributes yet.</p>
                ) : (
                  <div className="space-y-1.5">
                    {Object.entries(form.ai_attributes).map(([k, v]) => (
                      <div key={k} className="flex items-center gap-2">
                        <Input
                          className="h-8 text-xs w-32"
                          value={k}
                          placeholder="Size"
                          onChange={(e) => {
                            const newKey = e.target.value;
                            const entries = Object.entries(form.ai_attributes);
                            const updated: Record<string, string> = {};
                            entries.forEach(([ek, ev]) => {
                              updated[ek === k ? newKey : ek] = ev;
                            });
                            setForm({ ...form, ai_attributes: updated });
                          }}
                        />
                        <Input
                          className="h-8 text-xs flex-1"
                          value={v}
                          placeholder="Queen"
                          onChange={(e) => setForm({ ...form, ai_attributes: { ...form.ai_attributes, [k]: e.target.value } })}
                        />
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 text-destructive"
                          onClick={() => {
                            const { [k]: _, ...rest } = form.ai_attributes;
                            setForm({ ...form, ai_attributes: rest });
                          }}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Regular price (RWF)</Label>
                  <Input
                    type="number"
                    min={0}
                    value={productRegular}
                    onChange={(e) => setProductPricing(+e.target.value, productPct)}
                  />
                </div>
                <div>
                  <Label>Discount (% off)</Label>
                  <Input
                    type="number"
                    min={0}
                    max={95}
                    placeholder="0 = no discount"
                    value={productPct || ""}
                    onChange={(e) => setProductPricing(productRegular, e.target.value === "" ? 0 : +e.target.value)}
                  />
                  {productPct > 0 && (
                    <p className="text-xs text-muted-foreground mt-1">
                      Customers pay {formatRWF(form.price)} (was {formatRWF(productRegular)}). Applies to all variants.
                    </p>
                  )}
                </div>
                {canManageStock && (
                  <div><Label>Cost Price</Label><Input type="number" value={form.cost_price} onChange={(e) => setForm({ ...form, cost_price: +e.target.value })} /></div>
                )}
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>SKU</Label>
                  <div className="flex gap-1">
                    <Input value={form.sku} placeholder="Auto on save" onChange={(e) => setForm({ ...form, sku: e.target.value })} />
                    <Button type="button" size="sm" variant="outline" title="Generate SKU" onClick={async () => {
                      const taken = await loadExistingSkus();
                      setForm((f) => ({ ...f, sku: nextSku(categories.find((c) => c.id === f.category_id)?.name, taken) }));
                    }}><Sparkles className="h-3.5 w-3.5" /></Button>
                  </div>
                </div>
                <div><Label>Low Stock Threshold</Label><Input type="number" value={form.low_stock_threshold} onChange={(e) => setForm({ ...form, low_stock_threshold: +e.target.value })} /></div>
              </div>
              {variantRows.length === 0 && (
                <div className="rounded-md border p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-sm font-medium">Stock per Location</Label>
                    <span className="text-xs text-muted-foreground">Total: <span className="font-semibold text-foreground">{totalStock}</span></span>
                  </div>
                  {locations.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No active locations. Create one in Locations first.</p>
                  ) : (
                    <div className="space-y-2">
                      {locations.map((l) => (
                        <div key={l.id} className="flex items-center gap-3">
                          <span className="text-sm flex-1 truncate">{l.name}</span>
                          <Input
                            type="number"
                            min={0}
                            className="w-28"
                            value={locationStock[l.id] ?? 0}
                            onChange={(e) => setLocationStock({ ...locationStock, [l.id]: +e.target.value })}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">Hidden when this product has variants — stock is then tracked per variant below.</p>
                </div>
              )}

              <VariantManager
                productId={editing?.id ?? null}
                basePrice={productRegular}
                locations={locations.map((l) => ({ id: l.id, name: l.name }))}
                options={optionsSchema}
                onOptionsChange={setOptionsSchema}
                variants={variantRows}
                onVariantsChange={setVariantRows}
                productImages={form.images}
                baseSku={form.sku}
                baseCost={form.cost_price}
                showCost={canManageStock}
              />

              <div>
                <Label>Category <span className="text-destructive">*</span></Label>
                <Select value={form.category_id} onValueChange={(v) => setForm({ ...form, category_id: v })}>
                  <SelectTrigger className={!form.category_id ? "border-destructive/60" : undefined}><SelectValue placeholder="Select category" /></SelectTrigger>
                  <SelectContent>{categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              {canManageStock && suppliers.length > 0 && (
                <div>
                  <Label>Supplier</Label>
                  <Select value={form.supplier_id || "none"} onValueChange={(v) => setForm({ ...form, supplier_id: v === "none" ? "" : v })}>
                    <SelectTrigger aria-label="Supplier"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No supplier yet</SelectItem>
                      {suppliers.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div><Label>Country of origin</Label><Input value={form.country_of_origin} onChange={(e) => setForm({ ...form, country_of_origin: e.target.value })} placeholder="e.g. Turkey" /></div>
                <div><Label>Supplier invoice #</Label><Input value={form.supplier_invoice} onChange={(e) => setForm({ ...form, supplier_invoice: e.target.value })} placeholder="e.g. INV-2026-014" /></div>
              </div>
              <div className="flex flex-wrap items-center gap-6">
                {!editing && (
                  <div className="flex items-center gap-2"><Switch checked={form.is_online} onCheckedChange={(v) => setForm({ ...form, is_online: v })} /><Label>Publish to Online Shop</Label></div>
                )}
                <div className="flex items-center gap-2"><Switch checked={form.featured} onCheckedChange={(v) => setForm({ ...form, featured: v })} /><Label>Featured</Label></div>
                <div className="flex items-center gap-2"><Switch checked={form.tax_enabled} onCheckedChange={(v) => setForm({ ...form, tax_enabled: v })} /><Label>Tax</Label></div>
              </div>
              {editing && <p className="text-xs text-muted-foreground">Active and Online Shop switches are on the product list.</p>}
              <div>
                <Label>Images</Label>
                <ProductImageUpload
                  images={form.images}
                  onChange={(imgs) => setForm({ ...form, images: imgs })}
                  hiddenImages={form.hidden_images}
                  onHiddenChange={(h) => setForm({ ...form, hidden_images: h })}
                  productId={editing?.id}
                />
              </div>
              <Button onClick={handleSave} className="w-full">{editing ? "Update" : "Create"} Product</Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      <div className="toolbar-row">
        <div className="relative min-w-0 flex-1 basis-48 sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Search products..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10" />
        </div>
        <BranchFilter value={branch} onChange={setBranch} />
        <Select value={categoryFilter} onValueChange={setCategoryFilter}>
          <SelectTrigger className="w-full sm:w-[200px]"><SelectValue placeholder="Category" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            <SelectItem value="none">Uncategorized only ({uncategorizedCount})</SelectItem>
            {categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full sm:w-[200px]"><SelectValue placeholder="Status" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="online">Online only ({statusCounts.online})</SelectItem>
            <SelectItem value="offline">Offline only ({statusCounts.offline})</SelectItem>
            <SelectItem value="active">Active only ({statusCounts.active})</SelectItem>
            <SelectItem value="inactive">Inactive only ({statusCounts.inactive})</SelectItem>
          </SelectContent>
        </Select>
        <Select value={sortBy} onValueChange={setSortBy}>
          <SelectTrigger className="w-full sm:w-[200px]"><SelectValue placeholder="Sort by" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="name_asc">Name (A → Z)</SelectItem>
            <SelectItem value="name_desc">Name (Z → A)</SelectItem>
            <SelectItem value="price_asc">Price (low → high)</SelectItem>
            <SelectItem value="price_desc">Price (high → low)</SelectItem>
            <SelectItem value="stock_asc">Stock (low → high)</SelectItem>
            <SelectItem value="stock_desc">Stock (high → low)</SelectItem>
            <SelectItem value="newest">Newest first</SelectItem>
            <SelectItem value="oldest">Oldest first</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Mobile card list */}
      <div className="space-y-2 md:hidden">
        {loading ? (
          <p className="py-8 text-center text-muted-foreground">Loading...</p>
        ) : filtered.length === 0 ? (
          <p className="py-8 text-center text-muted-foreground">No products found</p>
        ) : filtered.map((p) => (
          <div key={p.id} className="rounded-lg border bg-card p-3">
            <div className="flex items-start gap-3 min-w-0">
              <ProductThumb src={visibleImages(p)[0]} alt={p.name} className="h-14 w-14" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium break-words">{p.name}</span>
                  {(p as any).variant_attributes && Object.keys((p as any).variant_attributes).length > 0 && (
                    <Badge variant="outline" className="text-[10px] px-1.5 py-0">Variants</Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground truncate">
                  {p.sku || "—"} ·{" "}
                  {categoryName(p) ?? <span className="font-medium text-destructive">Uncategorized</span>}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                  <span className="tabular-nums">{formatRWF(p.price)}</span>
                  <span className={qtyOf(p) <= p.low_stock_threshold ? "text-destructive font-medium" : "text-muted-foreground"}>
                    Stock: {qtyOf(p)}
                  </span>
                </div>
                <div className="mt-2">{renderToggles(p)}
                </div>
              </div>
              {canManageStock && (
                <div className="flex shrink-0 gap-1">
                  <Button variant="ghost" size="icon" className="tap-target" onClick={() => setHistoryProduct(p)}><History className="h-4 w-4" /></Button>
                  <Button variant="ghost" size="icon" className="tap-target" onClick={() => openEdit(p)}><Pencil className="h-4 w-4" /></Button>
                  <Button variant="ghost" size="icon" className="tap-target" onClick={() => handleDelete(p.id)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      <ProductHistoryDrawer product={historyProduct} onClose={() => setHistoryProduct(null)} />

      <div className="hidden md:block rounded-md border overflow-x-auto scroll-touch">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>SKU</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>Price</TableHead>
              <TableHead>Stock</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-24">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow><TableCell colSpan={7} className="text-center py-8 text-muted-foreground">Loading...</TableCell></TableRow>
            ) : filtered.length === 0 ? (
              <TableRow><TableCell colSpan={7} className="text-center py-8 text-muted-foreground">No products found</TableCell></TableRow>
            ) : filtered.map((p) => (
              <TableRow key={p.id}>
                <TableCell className="font-medium">
                  <div className="flex items-center gap-3 min-w-0">
                    <ProductThumb src={visibleImages(p)[0]} alt={p.name} className="h-9 w-9" />
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="truncate">{p.name}</span>
                      {(p as any).variant_attributes && Object.keys((p as any).variant_attributes).length > 0 && (
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0">Variants</Badge>
                      )}
                    </div>
                  </div>
                </TableCell>
                <TableCell className="text-muted-foreground">{p.sku || "—"}</TableCell>
                <TableCell>
                  {categoryName(p) ? (
                    <span className="text-muted-foreground">{categoryName(p)}</span>
                  ) : (
                    <Badge variant="outline" className="border-destructive/50 text-destructive">Uncategorized</Badge>
                  )}
                </TableCell>
                <TableCell>{formatRWF(p.price)}</TableCell>
                <TableCell>
                  <span className={qtyOf(p) <= p.low_stock_threshold ? "text-destructive font-medium" : ""}>
                    {qtyOf(p)}
                  </span>
                </TableCell>
                <TableCell>
                  {renderToggles(p)}
                </TableCell>
                <TableCell>
                  <div className="flex gap-1">
                    {canManageStock ? (
                      <>
                        <Button variant="ghost" size="icon" title="History" onClick={() => setHistoryProduct(p)}><History className="h-4 w-4" /></Button>
                        <Button variant="ghost" size="icon" onClick={() => openEdit(p)}><Pencil className="h-4 w-4" /></Button>
                        <Button variant="ghost" size="icon" onClick={() => handleDelete(p.id)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                      </>
                    ) : (
                      <span className="text-xs text-muted-foreground">View only</span>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

    </div>
  );
}
