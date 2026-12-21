import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import { cn } from "@/lib/utils";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from "@/components/ui/resizable";
import { toast } from "sonner";
import {
  Search, Plus, Minus, Trash2, CreditCard, Smartphone, Banknote,
  Loader2, Receipt, X, Printer, Download, MapPin, Clock, Percent, Gift, Edit2,
  ArrowUpDown,
} from "lucide-react";
import { format } from "date-fns";
import { buildOrderInvoicePdfFromData } from "@/lib/receiptUtils";
import type { Database } from "@/integrations/supabase/types";
import { useIsMobile } from "@/hooks/use-mobile";
import { ProductThumb } from "@/components/ui/product-thumb";
import { OrderSourceDialog } from "@/components/admin/orders/OrderSourcePicker";
import { branchQuantity, primaryPOSLocation } from "@/lib/posStock";

type PaymentMethod = Database["public"]["Enums"]["payment_method"];

interface CartItem {
  product_id: string;
  variant_id: string | null;
  name: string;
  variant_label: string | null;
  price: number; // original price
  selling_price: number; // actual selling price (can be modified)
  quantity: number;
  stock: number;
}

interface VariantOption {
  id: string;
  variant_name: string;
  attributes: Record<string, string> | null;
  price_override: number | null;
  stock_quantity: number;
  sku: string | null;
  is_active: boolean;
}

interface CompletedOrder {
  order_number: number;
  items: CartItem[];
  subtotal: number;
  discount_amount: number;
  tax: number;
  total: number;
  payment_method: PaymentMethod;
  payment_status: string;
  created_at: string;
  customer_name?: string | null;
  customer_phone?: string | null;
  amount_paid?: number;
  served_by_name?: string | null;
}

// Stable mobile layout primitives (declared at module scope so the POS subtree
// is never remounted between renders — remounting steals input focus).
const MobileGroup = ({ children }: any) => (
  <div className="flex min-w-0 flex-col">{children}</div>
);
const MobilePanel = ({ children, className }: any) => (
  <div className={cn("min-w-0", className)}>{children}</div>
);
const NoHandle = () => null;
// On phones we let the page itself scroll instead of nesting scroll areas,
// so the full product grid and the checkout button stay reachable.
const Scroller = ({ mobile, className, children }: any) =>
  mobile ? (
    <div className={className}>{children}</div>
  ) : (
    <ScrollArea className={className}>{children}</ScrollArea>
  );



export default function POS() {
  const { user, isBranchLocked, assignedLocationId } = useAuth();
  const queryClient = useQueryClient();
  const checkoutPending = useRef(false);
  const isMobileView = useIsMobile();
  const [search, setSearch] = useState("");
  const [sortMode, setSortMode] = useState<"default" | "az" | "za" | "price_asc" | "price_desc">("default");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [submitting, setSubmitting] = useState(false);
  const [receiptOrder, setReceiptOrder] = useState<CompletedOrder | null>(null);
  const [sourcePrompt, setSourcePrompt] = useState<{ id: string; total: number; customerId: string | null; source?: string } | null>(null);
  // WhatsApp order request opened from Admin > WhatsApp Orders (/admin/pos?wa=DN-XXXXXX)
  const [waRequest, setWaRequest] = useState<{ id: string; ref: string } | null>(null);
  const waLoadedRef = useRef<string | null>(null);
  const [receiptFormat, setReceiptFormat] = useState<"thermal" | "a4">("thermal");
  const [customerNote, setCustomerNote] = useState("");
  const [selectedLocation, setSelectedLocation] = useState<string>("");
  const [isCredit, setIsCredit] = useState(false);
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerAddress, setCustomerAddress] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerTin, setCustomerTin] = useState("");
  const [selectedCustomer, setSelectedCustomer] = useState<{ id: string; full_name: string | null; phone: string | null; user_id?: string; shipping_address?: string | null; email?: string | null; tin?: string | null; source?: string } | null>(null);
  const [customerSearchResults, setCustomerSearchResults] = useState<any[]>([]);
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const [customerResolved, setCustomerResolved] = useState(false);
  const [amountPaid, setAmountPaid] = useState<string>("");
  const [editingPriceId, setEditingPriceId] = useState<string | null>(null);
  const [editPriceValue, setEditPriceValue] = useState<string>("");
  // Quantity prompt dialog
  const [qtyPromptProduct, setQtyPromptProduct] = useState<any | null>(null);
  const [qtyPromptVariant, setQtyPromptVariant] = useState<VariantOption | null>(null);
  const [qtyPromptValue, setQtyPromptValue] = useState<string>("1");
  // Variant picker dialog
  const [variantPickerProduct, setVariantPickerProduct] = useState<any | null>(null);
  const [variantPickerOptions, setVariantPickerOptions] = useState<VariantOption[]>([]);
  const [variantPickerSelections, setVariantPickerSelections] = useState<Record<string, string>>({});
  const [variantPickerQuantities, setVariantPickerQuantities] = useState<Record<string, number>>({});
  const [variantPickerLoading, setVariantPickerLoading] = useState(false);
  // VAT is always inclusive in displayed price (no toggle)
  // Discount
  const [discountType, setDiscountType] = useState<"none" | "percent" | "amount">("none");
  const [discountValue, setDiscountValue] = useState<string>("");
  // Voucher
  const [voucherCode, setVoucherCode] = useState("");
  const [voucherData, setVoucherData] = useState<{ id: string; code: string; balance: number; expires_at: string } | null>(null);
  const [voucherLoading, setVoucherLoading] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const customerSearchRef = useRef<HTMLInputElement>(null);

  const { data: products, isFetching: productsFetching, isError: productsError } = useQuery({
    queryKey: ["pos-products", selectedLocation],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("products")
        .select("id, name, price, stock_quantity, sku, images, category_id, variant_attributes, categories(name)")
        .eq("is_active", true)
        .order("name");
      if (error) throw error;
      if (!data?.length) return [];
      const { data: stockRows, error: stockError } = await supabase
        .from("product_stock")
        .select("product_id, quantity")
        .eq("location_id", selectedLocation)
        .in("product_id", data.map((product) => product.id));
      if (stockError) throw stockError;
      const stock = new Map((stockRows ?? []).map((row) => [row.product_id, row.quantity]));
      return data.map((product) => ({ ...product, stock_quantity: branchQuantity(stock, product.id) }));
    },
    enabled: !!selectedLocation,
    refetchInterval: 30000,
  });

  const { data: locations } = useQuery({
    queryKey: ["stock-locations"],
    queryFn: async () => {
      const { data, error } = await supabase.from("stock_locations").select("*").eq("is_active", true).order("created_at");
      if (error) throw error;
      return data ?? [];
    },
  });

  const fetchVariantsForLocation = useCallback(async (productId?: string) => {
    if (!selectedLocation) return [];
    let query = supabase
      .from("product_variants")
      .select("id, product_id, variant_name, attributes, price_override, stock_quantity, sku, is_active")
      .eq("is_active", true);

    if (productId) query = query.eq("product_id", productId);

    const { data, error } = await query.order("variant_name");
    if (error) throw error;

    let variants = (data ?? []) as (VariantOption & { product_id: string })[];
    if (selectedLocation && variants.length > 0) {
      const { data: stockRows, error: stockError } = await supabase
        .from("variant_stock")
        .select("variant_id, quantity")
        .eq("location_id", selectedLocation)
        .in("variant_id", variants.map((v) => v.id));
      if (stockError) throw stockError;
      const stockByVariant = new Map((stockRows ?? []).map((s: any) => [s.variant_id, Number(s.quantity ?? 0)]));
      variants = variants.map((v) => ({ ...v, stock_quantity: branchQuantity(stockByVariant, v.id) }));
    }

    return variants;
  }, [selectedLocation]);

  const { data: posVariants = [], isFetching: variantsFetching, isError: variantsError } = useQuery({
    queryKey: ["pos-product-variants", selectedLocation],
    queryFn: () => fetchVariantsForLocation(),
    enabled: !!selectedLocation,
    refetchInterval: 30000,
  });
  const stockReady = !!selectedLocation && !!products && !productsFetching && !variantsFetching && !productsError && !variantsError;

  // Recheck cart limits when the branch changes or stock is refreshed after another sale.
  useEffect(() => {
    if (!stockReady) return;
    const productStock = new Map((products ?? []).map((product) => [product.id, product.stock_quantity]));
    const variantStock = new Map(posVariants.map((variant) => [variant.id, variant.stock_quantity]));
    setCart((previous) => previous.map((item) => ({
      ...item,
      stock: branchQuantity(item.variant_id ? variantStock : productStock, item.variant_id ?? item.product_id),
    })));
  }, [products, posVariants, stockReady]);

  const variantsByProduct = useMemo(() => {
    const map = new Map<string, (VariantOption & { product_id: string })[]>();
    posVariants.forEach((variant) => {
      const list = map.get(variant.product_id) ?? [];
      list.push(variant);
      map.set(variant.product_id, list);
    });
    return map;
  }, [posVariants]);

  const { data: settings } = useQuery({
    queryKey: ["business-settings-public"],
    queryFn: async () => {
      const { data } = await supabase.rpc("get_public_business_settings");
      return data?.[0] ?? null;
    },
  });

  // Get current user's profile name for receipt
  const { data: sellerProfile } = useQuery({
    queryKey: ["seller-profile", user?.id],
    queryFn: async () => {
      if (!user?.id) return null;
      const { data } = await supabase.from("profiles").select("full_name").eq("user_id", user.id).single();
      return data;
    },
    enabled: !!user?.id,
  });

  useEffect(() => {
    if (isBranchLocked && assignedLocationId) {
      if (selectedLocation !== assignedLocationId) setSelectedLocation(assignedLocationId);
      return;
    }
    if (locations && locations.length > 0 && !selectedLocation) {
      setSelectedLocation(primaryPOSLocation(locations, null));
    }
  }, [locations, selectedLocation, isBranchLocked, assignedLocationId]);

  const searchCustomer = useCallback(async (query: string) => {
    setCustomerPhone(query);
    setCustomerResolved(false);
    setSelectedCustomer(null);
    if (query.length < 3) {
      setCustomerSearchResults([]);
      setShowCustomerDropdown(false);
      return;
    }
    const [profilesRes, contactsRes] = await Promise.all([
      supabase
        .from("profiles")
        .select("id, user_id, full_name, phone, shipping_address")
        .or(`phone.ilike.%${query}%,full_name.ilike.%${query}%`)
        .limit(5),
      supabase
        .from("contacts")
        .select("id, full_name, phone, email, shipping_address, tin")
        .or(`phone.ilike.%${query}%,full_name.ilike.%${query}%,tin.ilike.%${query}%`)
        .limit(5),
    ]);
    const profiles = (profilesRes.data ?? []).map((p: any) => ({ ...p, source: "registered" }));
    const contacts = (contactsRes.data ?? []).map((c: any) => ({ ...c, source: "guest" }));
    const combined = [...profiles, ...contacts];
    setCustomerSearchResults(combined);
    setShowCustomerDropdown(combined.length > 0);
  }, []);

  const selectCustomer = (customer: any) => {
    setSelectedCustomer(customer);
    setCustomerPhone(customer.phone || "");
    setCustomerName(customer.full_name || "");
    setCustomerAddress(customer.shipping_address || "");
    setCustomerEmail(customer.email || "");
    setCustomerTin(customer.tin || "");
    setShowCustomerDropdown(false);
    setCustomerResolved(true);
  };

  const clearCustomer = () => {
    setSelectedCustomer(null);
    setCustomerPhone("");
    setCustomerName("");
    setCustomerAddress("");
    setCustomerEmail("");
    setCustomerTin("");
    setCustomerSearchResults([]);
    setCustomerResolved(false);
  };

  const vatRate = settings?.vat_percentage ? Number(settings.vat_percentage) / 100 : 0.18;
  const businessName = settings?.business_name ?? "DreamNest";
  const receiptLogoUrl = (settings as any)?.receipt_logo_url || settings?.logo_url || "";
  const receiptHeader = (settings as any)?.receipt_header || "";
  const receiptFooter = (settings as any)?.receipt_footer || "";
  const sellerName = sellerProfile?.full_name || user?.email || "Staff";

  const filtered = products?.filter((p: any) => {
    const term = search.toLowerCase();
    const variants = variantsByProduct.get(p.id) ?? [];
    return (
      p.name.toLowerCase().includes(term) ||
      (p.sku && p.sku.toLowerCase().includes(term)) ||
      variants.some((v) =>
        v.variant_name.toLowerCase().includes(term) ||
        (v.sku && v.sku.toLowerCase().includes(term))
      )
    );
  }) ?? [];

  const sortedProducts = useMemo(() => {
    const list = [...filtered];
    const getStock = (p: any) => {
      const variants = variantsByProduct.get(p.id) ?? [];
      return variants.length > 0
        ? variants.reduce((sum, v) => sum + Number(v.stock_quantity ?? 0), 0)
        : Number(p.stock_quantity ?? 0);
    };
    switch (sortMode) {
      case "az":
        return list.sort((a, b) => a.name.localeCompare(b.name));
      case "za":
        return list.sort((a, b) => b.name.localeCompare(a.name));
      case "price_asc":
        return list.sort((a, b) => Number(a.price ?? 0) - Number(b.price ?? 0));
      case "price_desc":
        return list.sort((a, b) => Number(b.price ?? 0) - Number(a.price ?? 0));
      default:
        return list.sort((a, b) => {
          const stockA = getStock(a);
          const stockB = getStock(b);
          if ((stockA > 0) !== (stockB > 0)) return stockB > 0 ? 1 : -1;
          return a.name.localeCompare(b.name);
        });
    }
  }, [filtered, sortMode, variantsByProduct]);

  const cartKey = (productId: string, variantId: string | null) => `${productId}::${variantId ?? ""}`;

  const addToCart = useCallback((product: any, qty: number = 1, variant: VariantOption | null = null) => {
    if (!stockReady) return;
    const stockMax = variant ? (variant.stock_quantity ?? 0) : product.stock_quantity;
    if (stockMax <= 0) {
      toast.error("Out of stock");
      return;
    }
    const variantId = variant?.id ?? null;
    const unitPrice = variant?.price_override ?? product.price;
    const variantLabel = variant?.variant_name ?? null;
    const displayName = variant ? `${product.name} — ${variant.variant_name}` : product.name;
    setCart((prev) => {
      const existing = prev.find((i) => cartKey(i.product_id, i.variant_id) === cartKey(product.id, variantId));
      if (existing) {
        const newQty = existing.quantity + qty;
        if (newQty > stockMax) {
          toast.error("Not enough stock");
          return prev;
        }
        return prev.map((i) =>
          cartKey(i.product_id, i.variant_id) === cartKey(product.id, variantId) ? { ...i, quantity: newQty } : i
        );
      }
      if (qty > stockMax) {
        toast.error("Not enough stock");
        return prev;
      }
      return [...prev, {
        product_id: product.id,
        variant_id: variantId,
        name: displayName,
        variant_label: variantLabel,
        price: unitPrice,
        selling_price: unitPrice,
        quantity: qty,
        stock: stockMax,
      }];
    });
    setSearch("");
    searchRef.current?.focus();
  }, [stockReady]);

  // Load a WhatsApp request into the cart once stock for the branch is ready.
  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get("wa");
    if (!ref || !stockReady || !products || waLoadedRef.current === ref) return;
    waLoadedRef.current = ref;
    (async () => {
      const { data, error } = await (supabase.from as any)("whatsapp_order_requests")
        .select("id, ref, items, status")
        .eq("ref", ref)
        .maybeSingle();
      const url = new URL(window.location.href);
      url.searchParams.delete("wa");
      window.history.replaceState(window.history.state, "", url.toString());
      if (error || !data) { toast.error(`WhatsApp request ${ref} not found`); return; }
      if (data.status !== "new") toast.info(`${ref} is already ${data.status}`);
      const missing: string[] = [];
      for (const item of (data.items ?? []) as { product_id: string; variant_id: string | null; name: string; quantity: number }[]) {
        const product = products.find((p: any) => p.id === item.product_id);
        const variant = item.variant_id ? (variantsByProduct.get(item.product_id) ?? []).find((v) => v.id === item.variant_id) ?? null : null;
        if (!product || (item.variant_id && !variant)) { missing.push(item.name); continue; }
        addToCart(product, item.quantity, variant);
      }
      setWaRequest({ id: data.id, ref: data.ref });
      setCustomerNote((note) => note || `WhatsApp ${data.ref}`);
      if (missing.length) toast.warning(`Not available at this branch: ${missing.join(", ")}`);
      else toast.success(`${data.ref} loaded. Add the customer and payment to finish.`);
    })();
  }, [stockReady, products, variantsByProduct, addToCart]);

  const productHasVariantSchema = useCallback((product: any): boolean => {
    const attrs = product?.variant_attributes;
    return attrs && typeof attrs === "object" && Object.keys(attrs).length > 0;
  }, []);

  const getProductAvailableStock = useCallback((product: any): number => {
    const variants = variantsByProduct.get(product.id) ?? [];
    return variants.length > 0
      ? variants.reduce((sum, variant) => sum + Number(variant.stock_quantity ?? 0), 0)
      : Number(product.stock_quantity ?? 0);
  }, [variantsByProduct]);

  // Detect imported variants from product_variants, not only products.variant_attributes
  const productHasVariants = useCallback((product: any): boolean => {
    return productHasVariantSchema(product) || (variantsByProduct.get(product.id)?.length ?? 0) > 0;
  }, [productHasVariantSchema, variantsByProduct]);

  const openProduct = useCallback(async (product: any) => {
    if (!stockReady) return;
    let variants = variantsByProduct.get(product.id) ?? [];
    if (variants.length === 0 && !productHasVariantSchema(product)) {
      try {
        variants = await fetchVariantsForLocation(product.id);
      } catch {
        toast.error("Could not load branch stock. Please try again.");
        return;
      }
    }

    if (variants.length > 0 || productHasVariantSchema(product)) {
      setVariantPickerProduct(product);
      setVariantPickerSelections({});
      setVariantPickerQuantities({});
      setVariantPickerOptions(variants);
      if (variants.length === 0) {
        setVariantPickerLoading(true);
        try {
          setVariantPickerOptions(await fetchVariantsForLocation(product.id));
        } catch {
          toast.error("Could not load variants");
          setVariantPickerProduct(null);
        } finally {
          setVariantPickerLoading(false);
        }
      }
      return;
    }
    if (getProductAvailableStock(product) <= 0) {
      toast.error("Out of stock");
      return;
    }
    setQtyPromptProduct(product);
    setQtyPromptVariant(null);
    setQtyPromptValue("1");
  }, [fetchVariantsForLocation, getProductAvailableStock, productHasVariantSchema, variantsByProduct, stockReady]);

  const confirmQtyPrompt = () => {
    if (!qtyPromptProduct) return;
    const qty = Math.max(1, Math.floor(Number(qtyPromptValue) || 1));
    addToCart(qtyPromptProduct, qty, qtyPromptVariant);
    setQtyPromptProduct(null);
    setQtyPromptVariant(null);
  };

  // Variant picker helpers
  const productVariantGroups = (variantPickerProduct?.variant_attributes ?? {}) as Record<string, unknown>;
  const derivedVariantGroups = variantPickerOptions.reduce<Record<string, string[]>>((acc, variant) => {
    Object.entries(variant.attributes ?? {}).forEach(([name, value]) => {
      const text = String(value ?? "").trim();
      if (!text) return;
      acc[name] = acc[name] ?? [];
      if (!acc[name].includes(text)) acc[name].push(text);
    });
    return acc;
  }, {});
  const variantOptionGroups: Record<string, string[]> = Object.keys(productVariantGroups).length > 0
    ? Object.fromEntries(Object.entries(productVariantGroups).map(([name, values]) => [
      name,
      Array.isArray(values) ? values.map(String) : String(values ?? "").split(",").map((v) => v.trim()).filter(Boolean),
    ]))
    : derivedVariantGroups;
  const variantOptionNames = Object.keys(variantOptionGroups);
  const matchedPickerVariant: VariantOption | null = (() => {
    if (!variantPickerProduct) return null;
    if (variantOptionNames.length === 0) {
      return variantPickerOptions.find((v) => v.id === variantPickerSelections.__variantId) ?? null;
    }
    return (
      variantPickerOptions.find((v) =>
        variantOptionNames.every((n) => variantPickerSelections[n] && (v.attributes ?? {})[n] === variantPickerSelections[n])
      ) ?? null
    );
  })();

  const confirmVariantPick = () => {
    if (!variantPickerProduct || !matchedPickerVariant) return;
    if ((matchedPickerVariant.stock_quantity ?? 0) <= 0) {
      toast.error("Selected variant is out of stock");
      return;
    }
    // Hand off to qty prompt for quantity entry
    setQtyPromptProduct(variantPickerProduct);
    setQtyPromptVariant(matchedPickerVariant);
    setQtyPromptValue("1");
    setVariantPickerProduct(null);
    setVariantPickerOptions([]);
    setVariantPickerSelections({});
  };

  const closeVariantPicker = () => {
    setVariantPickerProduct(null);
    setVariantPickerOptions([]);
    setVariantPickerSelections({});
    setVariantPickerQuantities({});
  };

  const confirmVariantMultiPick = () => {
    if (!variantPickerProduct) return;
    const entries = Object.entries(variantPickerQuantities).filter(([, q]) => q > 0);
    if (entries.length === 0) {
      toast.error("Select at least one variant");
      return;
    }
    let added = 0;
    for (const [vid, qty] of entries) {
      const v = variantPickerOptions.find((opt) => opt.id === vid);
      if (!v) continue;
      const stock = v.stock_quantity ?? 0;
      if (stock <= 0) continue;
      const useQty = Math.min(qty, stock);
      addToCart(variantPickerProduct, useQty, v);
      added += 1;
    }
    if (added > 0) toast.success(`Added ${added} variant${added > 1 ? "s" : ""} to cart`);
    closeVariantPicker();
  };

  const updateQty = (key: string, delta: number) => {
    setCart((prev) =>
      prev.map((i) => {
        if (cartKey(i.product_id, i.variant_id) !== key) return i;
        const newQty = i.quantity + delta;
        if (newQty <= 0) return null as any;
        if (newQty > i.stock) { toast.error("Not enough stock"); return i; }
        return { ...i, quantity: newQty };
      }).filter(Boolean)
    );
  };

  const updateSellingPrice = (key: string, newPrice: number) => {
    setCart((prev) =>
      prev.map((i) =>
        cartKey(i.product_id, i.variant_id) === key ? { ...i, selling_price: Math.max(0, newPrice) } : i
      )
    );
  };

  const startEditPrice = (item: CartItem) => {
    setEditingPriceId(cartKey(item.product_id, item.variant_id));
    setEditPriceValue(String(item.selling_price));
  };

  const commitEditPrice = () => {
    if (editingPriceId && editPriceValue) {
      updateSellingPrice(editingPriceId, Number(editPriceValue));
    }
    setEditingPriceId(null);
    setEditPriceValue("");
  };

  const removeFromCart = (key: string) => setCart((prev) => prev.filter((i) => cartKey(i.product_id, i.variant_id) !== key));
  const clearCart = () => { setWaRequest(null); setCart([]); setCustomerNote(""); setIsCredit(false); setAmountPaid(""); setDiscountType("none"); setDiscountValue(""); setVoucherCode(""); setVoucherData(null); clearCustomer(); searchRef.current?.focus(); };

  const subtotal = cart.reduce((s, i) => s + i.selling_price * i.quantity, 0);

  // Calculate discount
  let discountAmount = 0;
  if (discountType === "percent" && discountValue) {
    discountAmount = Math.round(subtotal * Number(discountValue) / 100);
  } else if (discountType === "amount" && discountValue) {
    discountAmount = Math.min(Number(discountValue), subtotal);
  }

  const afterDiscount = subtotal - discountAmount;
  // VAT included in price: extract VAT portion from the gross amount
  const taxAmount = Math.round(afterDiscount - afterDiscount / (1 + vatRate));
  const preVoucherTotal = afterDiscount;
  const voucherDiscount = voucherData ? Math.min(voucherData.balance, preVoucherTotal) : 0;
  const total = preVoucherTotal - voucherDiscount;
  const isFullyPaidByVoucher = voucherDiscount > 0 && total <= 0;

  // Credit sale eligibility: must be registered customer OR have full mandatory details
  const creditEligible = !!selectedCustomer?.user_id || (!!customerName && !!customerPhone);

  const applyVoucher = async () => {
    if (!voucherCode.trim()) return;
    setVoucherLoading(true);
    try {
      const { data, error } = await supabase.rpc("validate_voucher", { voucher_code: voucherCode.trim() });
      if (error) throw error;
      if (!data || data.length === 0) {
        toast.error("Invalid, expired, or already redeemed voucher");
        return;
      }
      setVoucherData(data[0] as any);
      toast.success(`Voucher applied! Balance: ${formatPrice(data[0].balance)}`);
    } catch {
      toast.error("Could not validate voucher");
    } finally {
      setVoucherLoading(false);
    }
  };

  const removeVoucher = () => { setVoucherData(null); setVoucherCode(""); };

  const formatPrice = (price: number) =>
    new Intl.NumberFormat("en-RW", { style: "currency", currency: "RWF", minimumFractionDigits: 0 }).format(price);

  const handleCheckout = async () => {
    if (cart.length === 0 || checkoutPending.current) return;
    if (!stockReady) {
      toast.error("Please wait for branch stock to load before completing the sale.");
      return;
    }
    const unavailable = cart.find((item) => item.quantity > item.stock);
    if (unavailable) {
      toast.error(`${unavailable.name}: only ${unavailable.stock} available at this branch. Update the cart or choose another branch.`);
      return;
    }

    // Credit sale validation
    if (isCredit && !creditEligible) {
      toast.error("Credit sale requires a registered customer or full customer details (name + phone).");
      return;
    }

    checkoutPending.current = true;
    setSubmitting(true);

    try {
      const paidAmount = isCredit && amountPaid ? Number(amountPaid) : 0;
      const effectivePaymentMethod = isFullyPaidByVoucher ? "voucher" as PaymentMethod : (isCredit && paidAmount <= 0 ? null : paymentMethod);
      const paymentStatus = isFullyPaidByVoucher ? "paid" : isCredit ? (paidAmount >= total ? "paid" : paidAmount > 0 ? "partial" : "unpaid") : "paid";
      const orderPayload = {
          customer_id: selectedCustomer?.user_id || null,
          guest_name: !selectedCustomer?.user_id && customerName ? customerName : null,
          guest_phone: !selectedCustomer?.user_id && customerPhone ? customerPhone : null,
          guest_email: !selectedCustomer?.user_id && customerEmail ? customerEmail : null,
          payment_status: paymentStatus as any,
          payment_method: effectivePaymentMethod,
          subtotal,
          tax_amount: taxAmount,
          discount_amount: discountAmount + voucherDiscount,
          total: Math.max(0, total),
          notes: customerNote || null,
          location_id: selectedLocation,
          shipping_address: customerAddress || null,
          customer_tin: customerTin || null,
          client_name: selectedCustomer?.full_name || customerName || null,
          client_phone: selectedCustomer?.phone || customerPhone || null,
          client_email: customerEmail || null,
      };
      const items = cart.map((i) => ({
        product_id: i.product_id,
        variant_id: i.variant_id,
        quantity: i.quantity,
        unit_price: i.selling_price,
        discount: (i.price - i.selling_price) * i.quantity,
        total: i.selling_price * i.quantity,
        description: i.name,
      }));
      const { data, error } = await supabase.rpc("complete_pos_sale", {
        p_order: orderPayload,
        p_items: items,
        p_tax_rate: Math.round(vatRate * 100),
        p_initial_payment: paidAmount,
        p_voucher_code: voucherData?.code ?? null,
        p_voucher_amount: voucherDiscount,
      });
      if (error) throw error;
      const order = data?.[0];
      if (!order) throw new Error("Sale confirmation was not returned. Check Orders before retrying.");

      setSourcePrompt({ id: order.id, total: Math.max(0, total), customerId: selectedCustomer?.user_id || null, source: waRequest ? "whatsapp" : undefined });
      if (waRequest) {
        const { error: waError } = await (supabase.from as any)("whatsapp_order_requests")
          .update({ status: "converted", order_id: order.id, updated_at: new Date().toISOString() })
          .eq("id", waRequest.id);
        if (waError) toast.error(`Sale saved, but ${waRequest.ref} was not marked as converted`);
        setWaRequest(null);
      }
      setReceiptOrder({
        order_number: order.order_number,
        items: [...cart],
        subtotal,
        discount_amount: discountAmount + voucherDiscount,
        tax: taxAmount,
        total: Math.max(0, total),
        payment_method: isFullyPaidByVoucher ? "voucher" as PaymentMethod : paymentMethod,
        payment_status: paymentStatus,
        created_at: new Date().toISOString(),
        customer_name: selectedCustomer?.full_name || customerName || null,
        customer_phone: selectedCustomer?.phone || customerPhone || null,
        amount_paid: paidAmount,
        served_by_name: sellerName,
      });

      toast.success(`Sale #${order.order_number} completed!${isCredit ? " (Credit)" : ""}${voucherDiscount > 0 ? " (Voucher applied)" : ""}`);
      setCart([]);
      setCustomerNote("");
      setIsCredit(false);
      setAmountPaid("");
      setDiscountType("none");
      setDiscountValue("");
      setVoucherCode("");
      setVoucherData(null);
      // VAT is always inclusive — no toggle to reset
      clearCustomer();
      void queryClient.invalidateQueries();
    } catch (err: any) {
      // The database rolls back every sale record and stock change together.
      void queryClient.invalidateQueries({ queryKey: ["pos-products"] });
      void queryClient.invalidateQueries({ queryKey: ["pos-product-variants"] });
      toast.error(err.message || "Failed to process sale");
    } finally {
      checkoutPending.current = false;
      setSubmitting(false);
    }
  };

  const printReceipt = () => window.print();

  const downloadReceipt = async () => {
    if (!receiptOrder) return;
    try {
      await buildOrderInvoicePdfFromData({
        documentType: "RECEIPT",
        documentNumber: String(receiptOrder.order_number),
        createdAt: new Date(receiptOrder.created_at),
        status: receiptOrder.payment_status,
        customerName: receiptOrder.customer_name || null,
        customerPhone: receiptOrder.customer_phone || null,
        paymentMethod: receiptOrder.payment_method,
        servedBy: receiptOrder.served_by_name || null,
        items: receiptOrder.items.map(i => ({
          description: i.name,
          quantity: i.quantity,
          unit_price: i.selling_price,
          total: i.selling_price * i.quantity,
        })),
        subtotal: receiptOrder.subtotal,
        discount: receiptOrder.discount_amount,
        taxRate: Math.round(vatRate * 100),
        taxAmount: receiptOrder.tax,
        total: receiptOrder.total,
        amountPaid: receiptOrder.amount_paid ?? null,
        notes: customerNote || null,
      });
    } catch (e: any) {
      toast.error(e?.message || "Failed to generate PDF");
    }
  };

  const paymentMethods: { value: PaymentMethod; label: string; icon: React.ReactNode }[] = [
    { value: "cash", label: "Cash", icon: <Banknote className="h-4 w-4" /> },
    { value: "mtn_momo", label: "MTN MoMo", icon: <Smartphone className="h-4 w-4" /> },
    { value: "airtel_money", label: "Airtel", icon: <Smartphone className="h-4 w-4" /> },
    { value: "card", label: "Card", icon: <CreditCard className="h-4 w-4" /> },
  ];

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "F2") { e.preventDefault(); searchRef.current?.focus(); }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  // A4 Receipt component
  const A4Receipt = ({ order }: { order: CompletedOrder }) => (
    <div className="p-8 max-w-[210mm] mx-auto bg-white text-black text-sm" style={{ fontFamily: "Inter, sans-serif" }}>
      <div className="flex items-start justify-between mb-6">
        <div className="flex items-center gap-4">
          {receiptLogoUrl && <img src={receiptLogoUrl} alt="Logo" className="h-28 object-contain" />}
          <div>
            <h1 className="text-2xl font-bold">{businessName}</h1>
            {settings?.tagline && <p className="text-gray-500 text-xs">{settings.tagline}</p>}
          </div>
        </div>
        <div className="text-right text-xs text-gray-600">
          {settings?.address && <p>{settings.address}</p>}
          {settings?.city && <p>{settings.city}, {(settings as any)?.country}</p>}
          {settings?.phone && <p>Tel: {settings.phone}</p>}
          {settings?.email && <p>{settings.email}</p>}
        </div>
      </div>

      {receiptHeader && <p className="text-center text-xs text-gray-600 mb-4 border-b pb-2">{receiptHeader}</p>}

      <div className="grid grid-cols-2 gap-4 mb-6 text-xs">
        <div>
          <p><span className="text-gray-500">Receipt #:</span> <strong>{order.order_number}</strong></p>
          <p><span className="text-gray-500">Date:</span> {format(new Date(order.created_at), "MMM d, yyyy h:mm a")}</p>
          <p><span className="text-gray-500">Payment:</span> {order.payment_status === "unpaid" ? "Credit" : order.payment_status === "partial" ? "Partial" : order.payment_method.replace("_", " ")}</p>
          {order.served_by_name && <p><span className="text-gray-500">Served by:</span> {order.served_by_name}</p>}
        </div>
        <div>
          {order.customer_name && <p><span className="text-gray-500">Customer:</span> {order.customer_name}</p>}
          {order.customer_phone && <p><span className="text-gray-500">Phone:</span> {order.customer_phone}</p>}
        </div>
      </div>

      <table className="w-full mb-6 text-xs">
        <thead>
          <tr className="border-b-2 border-gray-800">
            <th className="text-left py-2 font-semibold">#</th>
            <th className="text-left py-2 font-semibold">Item</th>
            <th className="text-center py-2 font-semibold">Qty</th>
            <th className="text-right py-2 font-semibold">Unit Price</th>
            <th className="text-right py-2 font-semibold">Total</th>
          </tr>
        </thead>
        <tbody>
          {order.items.map((item, idx) => (
            <tr key={item.product_id} className="border-b border-gray-200">
              <td className="py-2">{idx + 1}</td>
              <td className="py-2">
                {item.name}
                {item.selling_price < item.price && (
                  <span className="text-gray-400 line-through ml-1 text-[10px]">{formatPrice(item.price)}</span>
                )}
              </td>
              <td className="py-2 text-center">{item.quantity}</td>
              <td className="py-2 text-right">{formatPrice(item.selling_price)}</td>
              <td className="py-2 text-right">{formatPrice(item.selling_price * item.quantity)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="flex justify-end mb-6">
        <div className="w-64 text-xs space-y-1">
          <div className="flex justify-between"><span className="text-gray-500">Subtotal</span><span>{formatPrice(order.subtotal)}</span></div>
          {order.discount_amount > 0 && (
            <div className="flex justify-between text-red-600"><span>Discount</span><span>-{formatPrice(order.discount_amount)}</span></div>
          )}
          {order.tax > 0 && (
            <div className="flex justify-between"><span className="text-gray-500">VAT ({Math.round(vatRate * 100)}%)</span><span>{formatPrice(order.tax)}</span></div>
          )}
          <div className="flex justify-between border-t-2 border-gray-800 pt-2 text-base font-bold"><span>Total</span><span>{formatPrice(order.total)}</span></div>
          {order.amount_paid != null && order.amount_paid > 0 && (
            <div className="flex justify-between text-green-700 font-medium"><span>Amount Paid</span><span>{formatPrice(order.amount_paid)}</span></div>
          )}
          {(order.payment_status === "unpaid" || order.payment_status === "partial") && (
            <div className="flex justify-between text-red-600 font-bold"><span>Balance Due</span><span>{formatPrice(order.total - (order.amount_paid || 0))}</span></div>
          )}
        </div>
      </div>

      {receiptFooter && <p className="text-center text-xs text-gray-500 border-t pt-4 whitespace-pre-line">{receiptFooter}</p>}
      {!receiptFooter && <p className="text-center text-xs text-gray-500 border-t pt-4">Thank you for your purchase!</p>}
    </div>
  );

  // Thermal receipt component
  const ThermalReceipt = ({ order }: { order: CompletedOrder }) => (
    <div className="p-4 max-w-[300px] mx-auto text-sm">
      <div className="text-center mb-4">
        {receiptLogoUrl && <img src={receiptLogoUrl} alt="Logo" className="h-20 mx-auto mb-2 object-contain" />}
        <h2 className="font-bold text-lg">{businessName}</h2>
        {settings?.address && <p className="text-xs">{settings.address}, {settings?.city}</p>}
        {settings?.phone && <p className="text-xs">{settings.phone}</p>}
        {receiptHeader && <p className="text-xs mt-1">{receiptHeader}</p>}
      </div>
      <p>Receipt #{order.order_number}</p>
      <p>{format(new Date(order.created_at), "MMM d, yyyy h:mm a")}</p>
      {order.customer_name && <p>Customer: {order.customer_name}</p>}
      {order.customer_phone && <p>Phone: {order.customer_phone}</p>}
      {order.served_by_name && <p>Served by: {order.served_by_name}</p>}
      <p>Payment: {order.payment_status === "unpaid" ? "CREDIT" : order.payment_status === "partial" ? "PARTIAL" : order.payment_method.replace("_", " ")}</p>
      <hr className="my-2" />
      {order.items.map((item) => (
        <div key={item.product_id} className="flex justify-between">
          <span>{item.name} ×{item.quantity}</span>
          <span>{formatPrice(item.selling_price * item.quantity)}</span>
        </div>
      ))}
      <hr className="my-2" />
      <div className="flex justify-between"><span>Subtotal</span><span>{formatPrice(order.subtotal)}</span></div>
      {order.discount_amount > 0 && (
        <div className="flex justify-between text-red-600"><span>Discount</span><span>-{formatPrice(order.discount_amount)}</span></div>
      )}
      {order.tax > 0 && (
        <div className="flex justify-between"><span>VAT</span><span>{formatPrice(order.tax)}</span></div>
      )}
      <div className="flex justify-between font-bold"><span>Total</span><span>{formatPrice(order.total)}</span></div>
      {order.amount_paid != null && order.amount_paid > 0 && (
        <div className="flex justify-between mt-1"><span>PAID</span><span>{formatPrice(order.amount_paid)}</span></div>
      )}
      {(order.payment_status === "unpaid" || order.payment_status === "partial") && (
        <div className="flex justify-between font-bold mt-1"><span>BALANCE DUE</span><span>{formatPrice(order.total - (order.amount_paid || 0))}</span></div>
      )}
      <p className="text-center mt-4 text-xs">{receiptFooter || "Thank you for your purchase!"}</p>
    </div>
  );

  // On mobile the resizable panel group has no fixed height, which collapsed
  // the product grid to zero height. Use plain stacked blocks instead.
  // NOTE: these must be stable module-level components, otherwise the whole
  // subtree remounts on every render and inputs lose focus while typing.
  const Group: any = isMobileView ? MobileGroup : ResizablePanelGroup;
  const Panel: any = isMobileView ? MobilePanel : ResizablePanel;
  const Handle: any = isMobileView ? NoHandle : ResizableHandle;


  return (
    <>
      <div className="print:hidden lg:h-[calc(100dvh-8rem)]">
        <Group
          direction="horizontal"
          className="min-h-0 h-full min-w-0"
        >
          {/* Left: Product search + grid */}
          <Panel defaultSize={60} minSize={35}>

            <div className={cn("flex min-h-0 min-w-0 flex-col p-1", !isMobileView && "flex-1 h-full")}>
              <div className="toolbar-row mb-4">
                {locations && locations.length > 0 && (
                  <Select value={selectedLocation} onValueChange={(location) => {
                    setSelectedLocation(location);
                    closeVariantPicker();
                    setQtyPromptProduct(null);
                    setQtyPromptVariant(null);
                  }} disabled={isBranchLocked || submitting}>
                    <SelectTrigger className="w-full sm:w-48 h-11">
                      <MapPin className="h-4 w-4 mr-1 shrink-0 text-muted-foreground" />
                      <SelectValue placeholder="Location" />
                    </SelectTrigger>
                    <SelectContent>
                      {locations.map((loc: any) => (
                        <SelectItem key={loc.id} value={loc.id}>{loc.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                <div className="relative min-w-0 flex-1 basis-40">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    ref={searchRef}
                    placeholder="Search products by name or SKU... (F2)"
                    className="pl-9 h-11"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    autoFocus
                  />
                </div>
                <Select value={sortMode} onValueChange={(v: any) => setSortMode(v)}>
                  <SelectTrigger className="w-full sm:w-40 h-11">
                    <ArrowUpDown className="h-4 w-4 mr-1 shrink-0 text-muted-foreground" />
                    <SelectValue placeholder="Sort" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="default">Default</SelectItem>
                    <SelectItem value="az">Name A-Z</SelectItem>
                    <SelectItem value="za">Name Z-A</SelectItem>
                    <SelectItem value="price_asc">Price: Low to High</SelectItem>
                    <SelectItem value="price_desc">Price: High to Low</SelectItem>
                  </SelectContent>
                </Select>
              </div>


              <Scroller mobile={isMobileView} className={cn("scroll-touch", isMobileView ? "" : "flex-1")}>
                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2 sm:gap-3">
                  {sortedProducts.map((product: any) => {
                    const hasVar = productHasVariants(product);
                    const availableStock = getProductAvailableStock(product);
                    return (
                      <button
                        key={product.id}
                        onClick={() => openProduct(product)}
                        disabled={!stockReady || submitting || availableStock <= 0}
                        className="min-w-0 text-left p-2 sm:p-3 border rounded-lg hover:border-primary hover:bg-primary/5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <div className="relative mb-2">
                          <ProductThumb
                            src={product.images?.[0]}
                            alt={product.name}
                            className="aspect-square h-auto w-full"
                          />
                          {hasVar && (
                            <Badge variant="secondary" className="absolute top-1 left-1 text-[9px] px-1 py-0">Variants</Badge>
                          )}
                        </div>
                        <p className="font-medium text-sm leading-snug line-clamp-2 break-words">{product.name}</p>
                        <div className="flex flex-wrap items-center justify-between gap-1 mt-1">
                          <span className="text-sm font-medium tabular-nums">{formatPrice(product.price)}</span>
                          <Badge variant={availableStock <= 0 ? "destructive" : availableStock <= 5 ? "secondary" : "outline"} className="text-xs">
                            {availableStock}
                          </Badge>
                        </div>
                        {product.sku && <p className="text-xs text-muted-foreground mt-1 truncate">{product.sku}</p>}
                      </button>
                    );

                  })}
                  {sortedProducts.length === 0 && (
                    <div className="col-span-full text-center py-12 text-muted-foreground">
                      {search ? "No products found" : "No products available"}
                    </div>
                  )}
                </div>
              </Scroller>
            </div>
          </Panel>

          <Handle withHandle />

          {/* Right: Cart + Checkout */}
          <Panel defaultSize={40} minSize={28}>

            <Card className={cn("flex min-h-0 min-w-0 flex-col border-0 rounded-none", isMobileView ? "overflow-visible" : "h-full overflow-hidden")}>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <CardTitle className="font-serif text-lg">Current Sale</CardTitle>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">by {sellerName}</span>
                    {cart.length > 0 && (
                      <Button variant="ghost" size="sm" onClick={clearCart}>
                        <X className="h-4 w-4 mr-1" /> Clear
                      </Button>
                    )}
                  </div>
                </div>
              </CardHeader>

              <CardContent className={cn("min-h-0 flex-1 px-4 pb-4 pt-0", isMobileView ? "overflow-visible" : "overflow-hidden")}>
                <Scroller mobile={isMobileView} className={cn("min-h-0", isMobileView ? "" : "h-full")}>
                  <div className="space-y-4 pr-3">
                    {cart.length === 0 ? (
                      <div className="py-12 text-center text-sm text-muted-foreground">
                        <Receipt className="mx-auto mb-3 h-10 w-10 opacity-50" />
                        <p>No items in sale</p>
                        <p className="mt-1 text-xs">Search or click products to add</p>
                      </div>
                    ) : (
                      <>
                        <div className="space-y-2">
                          {cart.map((item) => {
                            const key = cartKey(item.product_id, item.variant_id);
                            return (
                            <div key={key} className="rounded-md bg-muted/50 p-2 space-y-1">
                              <div className="flex min-w-0 flex-wrap items-center gap-2">
                                <div className="min-w-0 flex-1 overflow-hidden">
                                  <p className="truncate text-sm font-medium">{item.name}</p>
                                  {item.variant_label && (
                                    <p className="truncate text-[10px] text-muted-foreground">{item.variant_label}</p>
                                  )}
                                </div>
                                <div className="flex shrink-0 items-center gap-1">
                                  <Button variant="outline" size="icon" className="h-7 w-7" onClick={() => updateQty(key, -1)}><Minus className="h-3 w-3" /></Button>
                                  <span className="w-6 text-center text-sm font-medium">{item.quantity}</span>
                                  <Button variant="outline" size="icon" className="h-7 w-7" onClick={() => updateQty(key, 1)}><Plus className="h-3 w-3" /></Button>
                                </div>
                                <span className="shrink-0 text-right text-sm font-medium">{formatPrice(item.selling_price * item.quantity)}</span>
                                <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0 text-destructive" onClick={() => removeFromCart(key)}><Trash2 className="h-3.5 w-3.5" /></Button>
                              </div>
                              {/* Price edit row */}
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                {editingPriceId === key ? (
                                  <div className="flex items-center gap-1">
                                    <Input
                                      type="number"
                                      value={editPriceValue}
                                      onChange={(e) => setEditPriceValue(e.target.value)}
                                      className="h-6 w-24 text-xs"
                                      min={0}
                                      autoFocus
                                      onKeyDown={(e) => { if (e.key === "Enter") commitEditPrice(); if (e.key === "Escape") { setEditingPriceId(null); setEditPriceValue(""); } }}
                                      onBlur={commitEditPrice}
                                    />
                                    <span className="text-muted-foreground">/ unit</span>
                                  </div>
                                ) : (
                                  <button
                                    className="flex flex-wrap items-center gap-1 text-muted-foreground hover:text-foreground transition-colors"
                                    onClick={() => startEditPrice(item)}
                                  >
                                    <Edit2 className="h-3 w-3" />
                                    <span>{formatPrice(item.selling_price)} / unit</span>
                                    {item.selling_price < item.price && (
                                      <span className="line-through text-[10px] ml-1">{formatPrice(item.price)}</span>
                                    )}
                                    {item.selling_price > item.price && (
                                      <Badge variant="secondary" className="text-[9px] px-1 py-0 ml-1">+{formatPrice(item.selling_price - item.price)}</Badge>
                                    )}
                                  </button>
                                )}
                              </div>
                            </div>
                          );})}
                        </div>

                        <div className="space-y-4 pb-1">
                          <div className="space-y-1.5">
                            <p className="text-xs font-medium text-muted-foreground">Customer</p>
                            <div className="relative">
                              <Input
                                ref={customerSearchRef}
                                placeholder="Search phone, name, or TIN..."
                                value={customerPhone}
                                onChange={(e) => searchCustomer(e.target.value)}
                                onFocus={() => customerSearchResults.length > 0 && setShowCustomerDropdown(true)}
                                onBlur={() => setTimeout(() => setShowCustomerDropdown(false), 200)}
                                className="h-8 text-sm"
                              />
                              {showCustomerDropdown && (
                                <div className="absolute top-full z-50 mt-1 w-full rounded-md border bg-popover shadow-lg max-h-48 overflow-y-auto">
                                  {customerSearchResults.map((c: any) => (
                                    <button
                                      key={`${c.source}-${c.id}`}
                                      className="w-full px-3 py-1.5 text-left text-sm hover:bg-muted flex items-center gap-2"
                                      onMouseDown={() => selectCustomer(c)}
                                    >
                                      <Badge variant={c.source === "registered" ? "default" : "outline"} className="text-[10px] px-1 py-0 shrink-0">
                                        {c.source === "registered" ? "Reg" : "Guest"}
                                      </Badge>
                                      <span className="truncate">{c.full_name || "—"}</span>
                                      <span className="text-muted-foreground text-xs ml-auto shrink-0">{c.phone || c.email || ""}</span>
                                    </button>
                                  ))}
                                </div>
                              )}
                              {selectedCustomer && (
                                <Button variant="ghost" size="icon" className="absolute right-1 top-1/2 h-5 w-5 -translate-y-1/2" onClick={clearCustomer}><X className="h-3 w-3" /></Button>
                              )}
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                              <Input placeholder="Name" value={customerName} onChange={(e) => setCustomerName(e.target.value)} className="h-8 text-sm" disabled={!!selectedCustomer} />
                              <Input placeholder="Email" value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} className="h-8 text-sm" disabled={!!selectedCustomer} />
                              <Input placeholder="Address" value={customerAddress} onChange={(e) => setCustomerAddress(e.target.value)} className="h-8 text-sm" disabled={!!selectedCustomer} />
                              <Input placeholder="TIN (optional)" value={customerTin} onChange={(e) => setCustomerTin(e.target.value)} className="h-8 text-sm" disabled={!!selectedCustomer} />
                            </div>
                            {selectedCustomer && <p className="text-[11px] text-green-600">✓ {selectedCustomer.source === "registered" ? "Registered" : "Guest"} customer</p>}
                            {!selectedCustomer && customerPhone.length >= 6 && <p className="text-[11px] text-muted-foreground">New — auto-saved on checkout</p>}
                          </div>

                          <Input placeholder="Sale note (optional)" className="h-8 text-sm" value={customerNote} onChange={(e) => setCustomerNote(e.target.value)} />

                          <div className="space-y-1.5 rounded-md border bg-muted/30 p-2">
                            <div className="flex items-center gap-2">
                              <Percent className="h-3.5 w-3.5 text-muted-foreground" />
                              <p className="text-xs font-medium">Discount</p>
                            </div>
                            <div className="flex gap-1.5">
                              <Select value={discountType} onValueChange={(v) => { setDiscountType(v as any); setDiscountValue(""); }}>
                                <SelectTrigger className="h-8 w-24 text-xs">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="none">None</SelectItem>
                                  <SelectItem value="percent">%</SelectItem>
                                  <SelectItem value="amount">Amt</SelectItem>
                                </SelectContent>
                              </Select>
                              {discountType !== "none" && (
                                <Input
                                  type="number"
                                  placeholder={discountType === "percent" ? "%" : "RWF"}
                                  value={discountValue}
                                  onChange={(e) => setDiscountValue(e.target.value)}
                                  className="h-8 flex-1 text-sm"
                                  min={0}
                                  max={discountType === "percent" ? 100 : subtotal}
                                />
                              )}
                            </div>
                            {discountAmount > 0 && (
                              <p className="text-[11px] text-red-600">-{formatPrice(discountAmount)}</p>
                            )}
                          </div>

                          {/* Voucher Code */}
                          <div className="space-y-1.5 rounded-md border bg-muted/30 p-2">
                            <div className="flex items-center gap-2">
                              <Gift className="h-3.5 w-3.5 text-muted-foreground" />
                              <p className="text-xs font-medium">Gift Voucher</p>
                            </div>
                            {voucherData ? (
                              <div className="flex items-center justify-between p-2 rounded-md bg-primary/5 border border-primary/20">
                                <div className="text-sm">
                                  <span className="font-mono font-bold">{voucherData.code}</span>
                                  <Badge variant="secondary" className="ml-2 text-xs">-{formatPrice(voucherDiscount)}</Badge>
                                </div>
                                <Button type="button" variant="ghost" size="sm" onClick={removeVoucher}>
                                  <X className="h-4 w-4" />
                                </Button>
                              </div>
                            ) : (
                              <div className="flex gap-2">
                                <Input
                                  placeholder="Enter voucher code"
                                  value={voucherCode}
                                  onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                                  className="font-mono text-sm h-8"
                                />
                                <Button type="button" variant="outline" size="sm" onClick={applyVoucher} disabled={voucherLoading}>
                                  {voucherLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Apply"}
                                </Button>
                              </div>
                            )}
                          </div>

                          {/* VAT included in price — no toggle */}

                          {!isFullyPaidByVoucher && (
                            <>
                              <div className="flex items-center justify-between rounded-md border bg-muted/30 p-2">
                                <div className="flex items-center gap-2">
                                  <Clock className="h-4 w-4 text-muted-foreground" />
                                  <div>
                                    <p className="text-xs font-medium">Sell on Credit</p>
                                    {!creditEligible && isCredit && (
                                      <p className="text-[10px] text-destructive">Requires registered customer or name + phone</p>
                                    )}
                                  </div>
                                </div>
                                <Switch checked={isCredit} onCheckedChange={(v) => { setIsCredit(v); if (!v) setAmountPaid(""); }} />
                              </div>

                              {isCredit && (
                                <div className="space-y-2 rounded-md border bg-muted/30 p-2">
                                  <p className="text-xs font-medium text-muted-foreground">Amount Paid Now (optional)</p>
                                  <Input type="number" placeholder="0" value={amountPaid} onChange={(e) => setAmountPaid(e.target.value)} className="h-8 text-sm" min={0} max={total} />
                                  {amountPaid && Number(amountPaid) > 0 && (
                                    <p className="text-xs text-muted-foreground">Balance remaining: {formatPrice(total - Number(amountPaid))}</p>
                                  )}
                                </div>
                              )}

                              {(!isCredit || (isCredit && amountPaid && Number(amountPaid) > 0)) && (
                                <div>
                                  <p className="mb-2 text-xs font-medium text-muted-foreground">Payment Method</p>
                                  <RadioGroup value={paymentMethod} onValueChange={(v) => setPaymentMethod(v as PaymentMethod)} className="grid grid-cols-2 gap-2">
                                    {paymentMethods.map((pm) => (
                                      <label key={pm.value} className={`flex items-center gap-2 rounded-md border p-2.5 text-sm transition-colors cursor-pointer ${paymentMethod === pm.value ? "border-primary bg-primary/5" : "border-border hover:border-primary/50"}`}>
                                        <RadioGroupItem value={pm.value} className="sr-only" />
                                        {pm.icon}
                                        <span className="font-medium">{pm.label}</span>
                                      </label>
                                    ))}
                                  </RadioGroup>
                                </div>
                              )}
                            </>
                          )}

                          {isFullyPaidByVoucher && (
                            <div className="flex items-center gap-3 p-3 rounded-lg border border-primary bg-primary/5">
                              <Gift className="h-5 w-5 text-primary" />
                              <div>
                                <span className="font-medium text-sm">Paid by Gift Voucher</span>
                                <p className="text-xs text-muted-foreground">Voucher covers the full amount</p>
                              </div>
                            </div>
                          )}

                          <Separator />
                          <div className="space-y-1 text-sm">
                            <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span>{formatPrice(subtotal)}</span></div>
                            {discountAmount > 0 && (
                              <div className="flex justify-between text-red-600"><span>Discount{discountType === "percent" ? ` (${discountValue}%)` : ""}</span><span>-{formatPrice(discountAmount)}</span></div>
                            )}
                            {taxAmount > 0 && (
                              <div className="flex justify-between text-xs text-muted-foreground"><span>VAT incl. ({Math.round(vatRate * 100)}%)</span><span>{formatPrice(taxAmount)}</span></div>
                            )}
                            {voucherDiscount > 0 && (
                              <div className="flex justify-between text-green-600"><span>Voucher</span><span>-{formatPrice(voucherDiscount)}</span></div>
                            )}
                            <Separator />
                            <div className="flex justify-between pt-1 text-lg font-medium"><span>Total</span><span className="tabular-nums">{formatPrice(Math.max(0, total))}</span></div>
                          </div>

                          <Button className="h-12 w-full text-base" onClick={handleCheckout} disabled={submitting || !stockReady || (isCredit && !creditEligible)} variant={isCredit ? "secondary" : "default"}>
                            {submitting ? (<><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Processing...</>) : isFullyPaidByVoucher ? `Pay with Voucher` : isCredit ? `Sell on Credit — ${formatPrice(total)}` : `Complete Sale — ${formatPrice(total)}`}
                          </Button>
                        </div>
                      </>
                    )}
                  </div>
                </Scroller>
              </CardContent>
            </Card>
          </Panel>
        </Group>

      </div>

      {/* Variant Picker Dialog — multi-select */}
      <Dialog
        open={!!variantPickerProduct}
        onOpenChange={(o) => { if (!o) closeVariantPicker(); }}
      >
        <DialogContent className="w-[calc(100vw-1rem)] max-w-lg max-h-[90dvh] grid-rows-[auto_minmax(0,1fr)] overflow-hidden p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle className="pr-6 text-left">Choose variants — {variantPickerProduct?.name}</DialogTitle>
          </DialogHeader>
          {variantPickerLoading ? (
            <div className="py-8 text-center text-sm text-muted-foreground"><Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" /> Loading variants…</div>
          ) : variantPickerOptions.length === 0 ? (
            <div className="py-6 text-center text-sm text-muted-foreground">No variants available for this product.</div>
          ) : (() => {
            const selectedEntries = Object.entries(variantPickerQuantities).filter(([, q]) => q > 0);
            const totalUnits = selectedEntries.reduce((s, [, q]) => s + q, 0);
            const setQty = (vid: string, qty: number, stock: number) => {
              const clamped = Math.max(0, Math.min(stock, Math.floor(qty)));
              setVariantPickerQuantities((prev) => {
                const next = { ...prev };
                if (clamped <= 0) delete next[vid]; else next[vid] = clamped;
                return next;
              });
            };
            return (
              <div className="flex min-h-0 flex-col gap-3">
                <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
                  <div className="space-y-2">
                    {variantPickerOptions.map((variant) => {
                      const stock = variant.stock_quantity ?? 0;
                      const inStock = stock > 0;
                      const qty = variantPickerQuantities[variant.id] ?? 0;
                      const isSelected = qty > 0;
                      const unitPrice = variant.price_override ?? variantPickerProduct?.price ?? 0;
                      return (
                        <div
                          key={variant.id}
                          className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border px-3 py-2 text-sm transition-colors ${isSelected ? "border-primary bg-primary/5" : ""} ${!inStock ? "opacity-60" : ""}`}
                        >
                          <Checkbox
                            checked={isSelected}
                            disabled={!inStock}
                            onCheckedChange={(checked) => {
                              if (checked) setQty(variant.id, Math.max(1, qty), stock);
                              else setQty(variant.id, 0, stock);
                            }}
                          />
                          <div className="flex-1 min-w-0">
                            <div className="font-medium truncate">{variant.variant_name}</div>
                            <div className="text-xs text-muted-foreground flex flex-wrap gap-x-3 gap-y-0.5">
                              <span>{formatPrice(unitPrice)}</span>
                              <span className={!inStock ? "text-destructive" : ""}>
                                {inStock ? `Stock ${stock}` : "Out of stock"}
                              </span>
                              {variant.sku && <span className="truncate max-w-full">SKU {variant.sku}</span>}
                            </div>
                          </div>
                          <div className="ml-auto flex shrink-0 items-center gap-1">
                            <Button
                              type="button"
                              size="icon"
                              variant="outline"
                              className="h-8 w-8"
                              disabled={!inStock || qty <= 0}
                              onClick={() => setQty(variant.id, qty - 1, stock)}
                            >
                              <Minus className="h-3 w-3" />
                            </Button>
                            <Input
                              type="number"
                              min={0}
                              max={stock}
                              value={qty}
                              disabled={!inStock}
                              onChange={(e) => setQty(variant.id, Number(e.target.value) || 0, stock)}
                              className="h-8 w-14 text-center"
                            />
                            <Button
                              type="button"
                              size="icon"
                              variant="outline"
                              className="h-8 w-8"
                              disabled={!inStock || qty >= stock}
                              onClick={() => setQty(variant.id, qty + 1, stock)}
                            >
                              <Plus className="h-3 w-3" />
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t pt-2">
                  <div className="text-xs text-muted-foreground">
                    {selectedEntries.length === 0
                      ? "Select one or more variants"
                      : `${selectedEntries.length} variant${selectedEntries.length > 1 ? "s" : ""}, ${totalUnits} unit${totalUnits > 1 ? "s" : ""}`}
                  </div>
                  <div className="ml-auto flex gap-2">
                    <Button variant="outline" onClick={closeVariantPicker}>Cancel</Button>
                    <Button onClick={confirmVariantMultiPick} disabled={selectedEntries.length === 0}>
                      Add {totalUnits > 0 ? `${totalUnits} item${totalUnits > 1 ? "s" : ""}` : "to cart"}
                    </Button>
                  </div>
                </div>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>


      {/* Quantity Prompt Dialog */}
      <Dialog open={!!qtyPromptProduct} onOpenChange={(o) => { if (!o) { setQtyPromptProduct(null); setQtyPromptVariant(null); } }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Add {qtyPromptProduct?.name}{qtyPromptVariant ? ` — ${qtyPromptVariant.variant_name}` : ""}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="text-sm text-muted-foreground">
              Available stock: <span className="font-medium text-foreground">{qtyPromptVariant ? (qtyPromptVariant.stock_quantity ?? 0) : (qtyPromptProduct?.stock_quantity ?? 0)}</span>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="qty-prompt">Quantity</Label>
              <Input
                id="qty-prompt"
                type="number"
                min={1}
                max={qtyPromptVariant ? (qtyPromptVariant.stock_quantity ?? 0) : (qtyPromptProduct?.stock_quantity ?? 0)}
                value={qtyPromptValue}
                autoFocus
                onChange={(e) => setQtyPromptValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") { e.preventDefault(); confirmQtyPrompt(); }
                  if (e.key === "Escape") setQtyPromptProduct(null);
                }}
                onFocus={(e) => e.currentTarget.select()}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setQtyPromptProduct(null)}>Cancel</Button>
              <Button onClick={confirmQtyPrompt}>Add to Sale</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Receipt Dialog */}
      <Dialog open={!!receiptOrder} onOpenChange={() => setReceiptOrder(null)}>
        <DialogContent className={receiptFormat === "a4" ? "max-w-3xl max-h-[90vh] overflow-y-auto" : "max-w-md"}>
          <DialogHeader>
            <DialogTitle className="font-serif text-xl flex items-center justify-between">
              <span>Sale Receipt</span>
              <div className="flex gap-2 print:hidden">
                <Button variant={receiptFormat === "thermal" ? "default" : "outline"} size="sm" onClick={() => setReceiptFormat("thermal")}>Thermal</Button>
                <Button variant={receiptFormat === "a4" ? "default" : "outline"} size="sm" onClick={() => setReceiptFormat("a4")}>A4</Button>
              </div>
            </DialogTitle>
          </DialogHeader>
          {receiptOrder && (
            <div id="receipt">
              {receiptFormat === "a4" ? (
                <A4Receipt order={receiptOrder} />
              ) : (
                <div className="space-y-4">
                  <div className="text-center border-b pb-4">
                    {receiptLogoUrl && <img src={receiptLogoUrl} alt="Logo" className="h-10 mx-auto mb-2 object-contain" />}
                    <h3 className="font-serif text-xl font-semibold">{businessName}</h3>
                    {settings?.address && <p className="text-xs text-muted-foreground">{settings.address}, {settings?.city}</p>}
                    {settings?.phone && <p className="text-xs text-muted-foreground">{settings.phone}</p>}
                    {receiptHeader && <p className="text-xs text-muted-foreground mt-1">{receiptHeader}</p>}
                  </div>

                  <div className="text-sm space-y-1">
                    <div className="flex justify-between"><span className="text-muted-foreground">Receipt #</span><span className="font-mono">{receiptOrder.order_number}</span></div>
                    <div className="flex justify-between"><span className="text-muted-foreground">Date</span><span>{format(new Date(receiptOrder.created_at), "MMM d, yyyy h:mm a")}</span></div>
                    {receiptOrder.customer_name && <div className="flex justify-between"><span className="text-muted-foreground">Customer</span><span>{receiptOrder.customer_name}</span></div>}
                    {receiptOrder.customer_phone && <div className="flex justify-between"><span className="text-muted-foreground">Phone</span><span>{receiptOrder.customer_phone}</span></div>}
                    {receiptOrder.served_by_name && <div className="flex justify-between"><span className="text-muted-foreground">Served by</span><span>{receiptOrder.served_by_name}</span></div>}
                    <div className="flex justify-between"><span className="text-muted-foreground">Payment</span><span className="capitalize">{receiptOrder.payment_status === "unpaid" ? "Credit (Unpaid)" : receiptOrder.payment_status === "partial" ? "Partial Payment" : receiptOrder.payment_method.replace("_", " ")}</span></div>
                    {(receiptOrder.payment_status === "unpaid" || receiptOrder.payment_status === "partial") && <Badge variant="secondary" className="mt-1">CREDIT SALE</Badge>}
                  </div>

                  <Separator />
                  <div className="space-y-2 text-sm">
                    {receiptOrder.items.map((item) => (
                      <div key={item.product_id} className="flex justify-between">
                        <span>
                          {item.name} × {item.quantity}
                          {item.selling_price < item.price && (
                            <span className="text-muted-foreground line-through text-xs ml-1">{formatPrice(item.price)}</span>
                          )}
                        </span>
                        <span>{formatPrice(item.selling_price * item.quantity)}</span>
                      </div>
                    ))}
                  </div>

                  <Separator />
                  <div className="space-y-1 text-sm">
                    <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span>{formatPrice(receiptOrder.subtotal)}</span></div>
                    {receiptOrder.discount_amount > 0 && <div className="flex justify-between text-red-600"><span>Discount</span><span>-{formatPrice(receiptOrder.discount_amount)}</span></div>}
                    {receiptOrder.tax > 0 && <div className="flex justify-between"><span className="text-muted-foreground">VAT</span><span>{formatPrice(receiptOrder.tax)}</span></div>}
                    <div className="flex justify-between font-medium text-base pt-1"><span>Total</span><span className="tabular-nums">{formatPrice(receiptOrder.total)}</span></div>
                    {receiptOrder.amount_paid != null && receiptOrder.amount_paid > 0 && <div className="flex justify-between text-green-600 font-medium"><span>Amount Paid</span><span>{formatPrice(receiptOrder.amount_paid)}</span></div>}
                    {(receiptOrder.payment_status === "unpaid" || receiptOrder.payment_status === "partial") && <div className="flex justify-between text-destructive font-medium"><span>Balance Due</span><span>{formatPrice(receiptOrder.total - (receiptOrder.amount_paid || 0))}</span></div>}
                  </div>

                  <Separator />
                  <p className="text-center text-xs text-muted-foreground">{receiptFooter || "Thank you for your purchase!"}</p>
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-4 print:hidden">
                <Button variant="outline" className="flex-1 min-w-[120px]" onClick={printReceipt}><Printer className="mr-2 h-4 w-4" /> Print</Button>
                <Button variant="outline" className="flex-1 min-w-[120px]" onClick={downloadReceipt}><Download className="mr-2 h-4 w-4" /> Download</Button>
                <Button className="flex-1 min-w-[120px]" onClick={() => { setReceiptOrder(null); searchRef.current?.focus(); }}>New Sale</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Print-only receipt */}
      {receiptOrder && (
        <div className="hidden print:block">
          {receiptFormat === "a4" ? (
            <A4Receipt order={receiptOrder} />
          ) : (
            <ThermalReceipt order={receiptOrder} />
          )}
        </div>
      )}
      <OrderSourceDialog
        open={!!sourcePrompt}
        onOpenChange={(o) => { if (!o) setSourcePrompt(null); }}
        orderId={sourcePrompt?.id ?? null}
        orderTotal={sourcePrompt?.total ?? 0}
        customerId={sourcePrompt?.customerId}
        initialSource={sourcePrompt?.source ?? null}
      />
    </>
  );
}
