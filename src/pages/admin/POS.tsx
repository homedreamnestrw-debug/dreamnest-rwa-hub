import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import { cn } from "@/lib/utils";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { usePublicSettings } from "@/hooks/usePublicSettings";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from "@/components/ui/resizable";
import { toast as sonner } from "sonner";
import {
  Search, Plus, Minus, Loader2, Receipt, X, Printer, Download, MapPin, ArrowUpDown, ArrowLeft,
  Gift, HandCoins, PauseCircle, ListOrdered, Lock, Wallet, List, Columns2, LayoutGrid,
} from "lucide-react";
import { format, parseISO } from "date-fns";
import { receiptLogo, shopBlock, totalLines, type Paper } from "@/lib/documentPaper";
import { documentPdf, pdfName } from "@/components/admin/documents/documentPdf";
import { useIsMobile } from "@/hooks/use-mobile";
import { useHideAdminBottomNav } from "@/hooks/useHideAdminBottomNav";
import { ProductThumb } from "@/components/ui/product-thumb";
import { ORDER_SOURCES, OrderSourceDialog, sourceLabel } from "@/components/admin/orders/OrderSourcePicker";
import { vatPercent } from "@/lib/vat";
import { branchQuantity, primaryPOSLocation } from "@/lib/posStock";
import { priceRange } from "@/lib/priceRange";
import {
  cartKey, formatRF as formatPrice, loadDraft, loadSalePayments, methodLabel, paymentsLabel, posTable, saveDraft, splitPayments, toAmount,
  type CartItem, type CounterMethod, type PaymentMethod, type PosDraft, type SalePayment,
} from "@/lib/pos";
import { DueChips } from "@/components/admin/credit/DueChips";
import { inDays, setFirstDue } from "@/lib/credit";
import { CREDIT_DAYS, creditDue } from "@/lib/dayBoard";
import { askDiscount, cancelDiscount, coversSale, isOverLimit, loadMyLimit, loadRequest, percentBelow } from "@/lib/discountLimit";
import { askCredit, cancelCredit, checkCredit, coversCredit, loadCreditRequest, needsAdmin } from "@/lib/creditLimit";
import { eGiftProblem, findEGift } from "@/lib/eGift";
import { whatsAppNumber } from "@/lib/purchasing";
import { CreditApproval, CreditSummary } from "@/components/admin/pos/CreditApproval";
import { EGiftCounterDialog } from "@/components/admin/pos/EGiftCounterDialog";
import { RepaymentDialog } from "@/components/admin/pos/RepaymentDialog";
import { DiscountApproval } from "@/components/admin/pos/DiscountApproval";
import { PaymentPanel, type PayMode } from "@/components/admin/pos/PaymentPanel";
import { PosCartItems, type CartView } from "@/components/admin/pos/PosCartItems";
import { HeldSalesDialog, type HeldSale } from "@/components/admin/pos/HeldSalesDialog";
import { TodaySalesDialog } from "@/components/admin/pos/TodaySalesDialog";
import { DrawerExpenseDialog } from "@/components/admin/expenses/DrawerExpenseDialog";
import { CloseDayDialog } from "@/components/admin/pos/CloseDayDialog";
import { useDrawerReady } from "@/lib/drawerExpenses";

// Messages show at the top so they never cover the payment buttons.
const top = { position: "top-center" } as const;
const toast = {
  success: (message: string) => sonner.success(message, top),
  error: (message: string) => sonner.error(message, top),
  info: (message: string) => sonner.info(message, top),
  warning: (message: string) => sonner.warning(message, top),
};

const CART_VIEW_KEY = "dreamnest-pos-cart-view";
const PRODUCT_VIEW_KEY = "dreamnest-pos-product-view";
type ProductView = "photos" | "compact";
type Extra = "customer" | "discount" | "voucher" | "credit" | "note" | "source";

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
  payments?: SalePayment[];
  cash_received?: number;
  notes?: string | null;
  credit_due?: string | null;
}

const payBy = (order: CompletedOrder) =>
  ["unpaid", "partial"].includes(order.payment_status) ? format(parseISO(creditDue(order)), "d MMM yyyy") : null;
const salePaymentLabel = (order: CompletedOrder) =>
  order.payments && order.payments.length > 0 ? paymentsLabel(order.payments) : methodLabel(order.payment_method);
const changeDue = (order: CompletedOrder) => (order.cash_received ? Math.max(0, order.cash_received - order.total) : 0);

export default function POS() {
  const { user, isBranchLocked, assignedLocationId } = useAuth();
  const queryClient = useQueryClient();
  const checkoutPending = useRef(false);
  // Phones and portrait tablets show products and checkout as two screens.
  const compact = useIsMobile(1024);
  const [savedDraft] = useState(() => {
    const draft = loadDraft(user?.id);
    return draft && !(isBranchLocked && draft.locationId !== assignedLocationId) ? draft : null;
  });
  const [search, setSearch] = useState("");
  const [sortMode, setSortMode] = useState<"default" | "az" | "za" | "price_asc" | "price_desc">("default");
  const [cart, setCart] = useState<CartItem[]>(savedDraft?.cart ?? []);
  const [payMode, setPayMode] = useState<PayMode>("cash");
  const [cashReceived, setCashReceived] = useState("");
  const [paymentReference, setPaymentReference] = useState("");
  const [splitAmounts, setSplitAmounts] = useState<Partial<Record<CounterMethod, string>>>({});
  const [category, setCategory] = useState("all");
  const [showCheckout, setShowCheckout] = useState(false); // compact screens only
  const checkoutOpen = compact && showCheckout && cart.length > 0;
  useHideAdminBottomNav(checkoutOpen);
  const [openExtras, setOpenExtras] = useState<Extra[]>(savedDraft?.voucherCode ? ["voucher"] : []);
  const [cartView, setCartView] = useState<CartView>(() => (localStorage.getItem(CART_VIEW_KEY) === "columns" ? "columns" : "list"));
  const [productView, setProductView] = useState<ProductView>(() => (localStorage.getItem(PRODUCT_VIEW_KEY) === "compact" ? "compact" : "photos"));
  const [orderSource, setOrderSource] = useState<string | null>(savedDraft?.source ?? null);
  const [dialog, setDialog] = useState<"held" | "today" | "close" | "expense" | "repay" | "egift" | null>(null);
  const [repayCustomer, setRepayCustomer] = useState<string | null>(null);
  const [heldBusy, setHeldBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [receiptOrder, setReceiptOrder] = useState<CompletedOrder | null>(null);
  const [sourcePrompt, setSourcePrompt] = useState<{ id: string; total: number; customerId: string | null; source?: string } | null>(null);
  // WhatsApp order request opened from Admin > WhatsApp Orders (/admin/pos?wa=DN-XXXXXX)
  const [waRequest, setWaRequest] = useState<{ id: string; ref: string } | null>(savedDraft?.waRequest ?? null);
  const waLoadedRef = useRef<string | null>(null);
  const [receiptFormat, setReceiptFormat] = useState<"thermal" | "a4">("thermal");
  const [customerNote, setCustomerNote] = useState(savedDraft?.note ?? "");
  const [selectedLocation, setSelectedLocation] = useState<string>(savedDraft?.locationId ?? "");
  const [isCredit, setIsCredit] = useState(savedDraft?.isCredit ?? false);
  const [customerPhone, setCustomerPhone] = useState(savedDraft?.customerPhone ?? "");
  const [customerName, setCustomerName] = useState(savedDraft?.customerName ?? "");
  const [customerAddress, setCustomerAddress] = useState(savedDraft?.customerAddress ?? "");
  const [customerEmail, setCustomerEmail] = useState(savedDraft?.customerEmail ?? "");
  const [customerTin, setCustomerTin] = useState(savedDraft?.customerTin ?? "");
  const [selectedCustomer, setSelectedCustomer] = useState<PosDraft["customer"]>(savedDraft?.customer ?? null);
  const [customerSearchResults, setCustomerSearchResults] = useState<any[]>([]);
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const [amountPaid, setAmountPaid] = useState<string>(savedDraft?.amountPaid ?? "");
  const [creditDay, setCreditDay] = useState<string | null>(savedDraft?.creditDue ?? null);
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
  const [discountType, setDiscountType] = useState<"none" | "percent" | "amount">(savedDraft?.discountType ?? "none");
  const [discountValue, setDiscountValue] = useState<string>(savedDraft?.discountValue ?? "");
  const [discountRequestId, setDiscountRequestId] = useState<string | null>(savedDraft?.discountRequestId ?? null);
  const [askingDiscount, setAskingDiscount] = useState(false);
  const [creditRequestId, setCreditRequestId] = useState<string | null>(savedDraft?.creditRequestId ?? null);
  const [askingCredit, setAskingCredit] = useState(false);
  // Voucher
  const [voucherCode, setVoucherCode] = useState(savedDraft?.voucherCode ?? "");
  const [voucherData, setVoucherData] = useState<{ id: string; code: string; balance: number; expires_at: string } | null>(null);
  const [voucherLoading, setVoucherLoading] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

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
  const withBranchStock = useCallback((items: CartItem[]) => {
    const productStock = new Map((products ?? []).map((product) => [product.id, product.stock_quantity]));
    const variantStock = new Map(posVariants.map((variant) => [variant.id, variant.stock_quantity]));
    return items.map((item) => ({
      ...item,
      stock: branchQuantity(item.variant_id ? variantStock : productStock, item.variant_id ?? item.product_id),
    }));
  }, [products, posVariants]);
  useEffect(() => {
    if (stockReady) setCart((previous) => withBranchStock(previous));
  }, [withBranchStock, stockReady]);

  const cartRef = useRef(cart);
  cartRef.current = cart;

  const variantsByProduct = useMemo(() => {
    const map = new Map<string, (VariantOption & { product_id: string })[]>();
    posVariants.forEach((variant) => {
      const list = map.get(variant.product_id) ?? [];
      list.push(variant);
      map.set(variant.product_id, list);
    });
    return map;
  }, [posVariants]);

  const { data: settings } = usePublicSettings();

  // Categories and best sellers for the quick filters above the products.
  const { data: bestSellerIds = [] } = useQuery({
    queryKey: ["pos-best-sellers"],
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<string[]> => {
      const { data, error } = await (supabase.rpc as any)("get_bestseller_ids", { p_days: 60, p_limit: 24 });
      if (error) throw error;
      return (data ?? []).map((row: any) => row.product_id).filter(Boolean);
    },
  });

  // Split payment, held sales and day closing need the December 2026 database update.
  const { isSuccess: cashToolsReady, isError: cashToolsMissing } = useQuery({
    queryKey: ["pos-cash-tools"],
    staleTime: Infinity,
    retry: false,
    queryFn: async () => {
      const { error } = await posTable("pos_day_closings").select("id").limit(1);
      if (error) throw error;
      return true;
    },
  });

  const drawerReady = useDrawerReady(cashToolsReady);

  // No limit until an admin chooses one, and before the discount database update.
  const { data: discountLimit = null } = useQuery({
    queryKey: ["pos-discount-limit", user?.id], queryFn: loadMyLimit, retry: false, refetchInterval: 5 * 60_000,
  });
  const { data: discountRequest = null } = useQuery({
    queryKey: ["pos-discount-request", discountRequestId],
    queryFn: () => loadRequest(discountRequestId!),
    enabled: !!discountRequestId,
    refetchInterval: (query) => (query.state.data && query.state.data.status !== "pending" ? false : 4000),
  });

  // What the customer owes already. The phone comes from the account for registered customers. Nothing shows before the credit limit database update.
  const creditCustomer = selectedCustomer?.user_id ?? null;
  const creditPhone = creditCustomer ? null : customerPhone;
  const { data: standing = null } = useQuery({
    queryKey: ["pos-credit-standing", creditCustomer, creditPhone, selectedLocation],
    queryFn: () => checkCredit(creditCustomer, creditPhone, selectedLocation),
    enabled: isCredit && !!selectedLocation && (!!creditCustomer || !!whatsAppNumber(creditPhone)),
    staleTime: 0, retry: false,
  });
  const { data: creditRequest = null } = useQuery({
    queryKey: ["pos-credit-request", creditRequestId],
    queryFn: () => loadCreditRequest(creditRequestId!),
    enabled: !!creditRequestId,
    refetchInterval: (query) => (query.state.data && query.state.data.status !== "pending" ? false : 4000),
  });

  const { data: heldSales = [] } = useQuery({
    queryKey: ["pos-held-sales", selectedLocation],
    enabled: cashToolsReady && !!selectedLocation,
    refetchInterval: 30000,
    queryFn: async (): Promise<HeldSale[]> => {
      const { data, error } = await posTable("pos_held_sales")
        .select("id, label, item_count, total, draft, created_at")
        .eq("location_id", selectedLocation).order("created_at");
      if (error) throw error;
      return data ?? [];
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
  };

  const clearCustomer = () => {
    setSelectedCustomer(null);
    setCustomerPhone("");
    setCustomerName("");
    setCustomerAddress("");
    setCustomerEmail("");
    setCustomerTin("");
    setCustomerSearchResults([]);
  };

  const vatRate = vatPercent(settings) / 100;
  const businessName = settings?.business_name ?? "DreamNest";
  const { logo: receiptLogoUrl, logoHasName } = receiptLogo(settings);
  const receiptHeader = (settings as any)?.receipt_header || "";
  const receiptFooter = (settings as any)?.receipt_footer || "";
  const sellerName = sellerProfile?.full_name || user?.email || "Staff";

  const filtered = products?.filter((p: any) => {
    const term = search.trim().toLowerCase();
    const variants = variantsByProduct.get(p.id) ?? [];
    // A search looks through every product, whatever category is picked.
    if (!term && category === "best" && !bestSellerIds.includes(p.id)) return false;
    if (!term && category !== "all" && category !== "best" && p.category_id !== category) return false;
    return (
      p.name.toLowerCase().includes(term) ||
      (p.sku && p.sku.toLowerCase().includes(term)) ||
      variants.some((v) =>
        v.variant_name.toLowerCase().includes(term) ||
        (v.sku && v.sku.toLowerCase().includes(term))
      )
    );
  }) ?? [];

  const categories = useMemo(() => {
    const names = new Map<string, string>();
    (products ?? []).forEach((p: any) => { if (p.category_id && p.categories?.name) names.set(p.category_id, p.categories.name); });
    return [...names].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [products]);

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
        if (category === "best" && !search.trim()) return list.sort((a, b) => bestSellerIds.indexOf(a.id) - bestSellerIds.indexOf(b.id));
        return list.sort((a, b) => {
          const stockA = getStock(a);
          const stockB = getStock(b);
          if ((stockA > 0) !== (stockB > 0)) return stockB > 0 ? 1 : -1;
          return a.name.localeCompare(b.name);
        });
    }
  }, [filtered, sortMode, variantsByProduct, category, bestSellerIds, search]);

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
    // On phones this would bring up the keyboard after every product.
    if (!compact) searchRef.current?.focus();
  }, [stockReady, compact]);

  // Load a WhatsApp request into the cart once stock for the branch is ready.
  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get("wa");
    if (!ref || !stockReady || !products || waLoadedRef.current === ref) return;
    waLoadedRef.current = ref;
    (async () => {
      if (cartRef.current.length > 0) {
        toast.error(`Finish, hold or clear the open sale first, then open ${ref} again from WhatsApp Orders`);
        const url = new URL(window.location.href);
        url.searchParams.delete("wa");
        window.history.replaceState(window.history.state, "", url.toString());
        return;
      }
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
      setShowCheckout(true);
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

  // Enter in the search box, or a barcode scanner, opens the product with that exact SKU (or the only match).
  const openFromSearch = () => {
    const term = search.trim().toLowerCase();
    if (!term || !stockReady) return;
    for (const product of products ?? []) {
      const variant = (variantsByProduct.get(product.id) ?? []).find((v) => v.sku?.toLowerCase() === term);
      if (variant) {
        if (variant.stock_quantity <= 0) { toast.error("Out of stock"); return; }
        setQtyPromptProduct(product);
        setQtyPromptVariant(variant);
        setQtyPromptValue("1");
        return;
      }
      if (product.sku?.toLowerCase() === term) { void openProduct(product); return; }
    }
    if (filtered.length === 1) void openProduct(filtered[0]);
    else if (filtered.length === 0) toast.error(`No product matches "${search.trim()}"`);
  };

  const confirmQtyPrompt = () => {
    if (!qtyPromptProduct) return;
    const qty = Math.max(1, Math.floor(Number(qtyPromptValue) || 1));
    const key = cartKey(qtyPromptProduct.id, qtyPromptVariant?.id ?? null);
    const inCart = cart.find((i) => cartKey(i.product_id, i.variant_id) === key)?.quantity ?? 0;
    const available = qtyPromptVariant ? qtyPromptVariant.stock_quantity : qtyPromptProduct.stock_quantity;
    if (inCart + qty > available) {
      toast.error(inCart ? `Only ${available} in stock, ${inCart} already in the sale` : `Only ${available} in stock`);
      return;
    }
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
        cartKey(i.product_id, i.variant_id) === key ? { ...i, selling_price: Math.max(0, Math.round(newPrice)) } : i
      )
    );
  };

  const removeFromCart = (key: string) => setCart((prev) => prev.filter((i) => cartKey(i.product_id, i.variant_id) !== key));
  const resetSale = () => {
    setWaRequest(null); setCart([]); setCustomerNote(""); setIsCredit(false); setAmountPaid(""); setCreditDay(null);
    setDiscountType("none"); setDiscountValue(""); setVoucherCode(""); setVoucherData(null); clearCustomer();
    setPayMode("cash"); setCashReceived(""); setPaymentReference(""); setSplitAmounts({});
    setOrderSource(null); setOpenExtras([]); setShowCheckout(false); setDiscountRequestId(null); setCreditRequestId(null);
  };
  const dropCreditRequest = () => {
    if (creditRequestId) cancelCredit(creditRequestId).catch(() => { /* it stops counting after a day */ });
    setCreditRequestId(null);
  };
  const dropDiscountRequest = () => {
    if (discountRequestId) cancelDiscount(discountRequestId).catch(() => { /* it stops counting after a day */ });
    setDiscountRequestId(null);
  };
  const clearCart = () => { dropDiscountRequest(); dropCreditRequest(); resetSale(); if (!compact) searchRef.current?.focus(); };

  const subtotal = cart.reduce((s, i) => s + i.selling_price * i.quantity, 0);

  // Calculate discount
  let discountAmount = 0;
  if (discountType === "percent" && discountValue) {
    discountAmount = Math.round(subtotal * Math.min(100, Math.max(0, Number(discountValue))) / 100);
  } else if (discountType === "amount" && discountValue) {
    discountAmount = Math.min(toAmount(discountValue), subtotal);
  }

  const afterDiscount = subtotal - discountAmount;
  // VAT included in price: extract VAT portion from the gross amount
  const taxAmount = Math.round(afterDiscount - afterDiscount / (1 + vatRate));
  const preVoucherTotal = afterDiscount;
  // Compared with today's normal prices, not with the prices from when the sale was started or put on hold.
  const normalTotal = cart.reduce((sum, i) => {
    const variant = i.variant_id ? posVariants.find((v) => v.id === i.variant_id) : undefined;
    return sum + i.quantity * Number(variant?.price_override ?? products?.find((p) => p.id === i.product_id)?.price ?? i.price);
  }, 0);
  const overLimit = isOverLimit(normalTotal, preVoucherTotal, discountLimit);
  const requestStatus = discountRequest && coversSale(discountRequest, selectedLocation, cart, preVoucherTotal) ? discountRequest.status : null;
  const discountBlocked = overLimit && requestStatus !== "approved";
  const askForDiscount = async (reason: string) => {
    setAskingDiscount(true);
    try {
      dropDiscountRequest(); // the sale changed since the earlier request
      setDiscountRequestId(await askDiscount(selectedLocation, cart, preVoucherTotal, reason));
    } catch (e: any) {
      toast.error(e.message || "Could not ask. Check the connection.");
    } finally {
      setAskingDiscount(false);
    }
  };
  const voucherDiscount = voucherData ? Math.min(voucherData.balance, preVoucherTotal) : 0;
  const total = preVoucherTotal - voucherDiscount;
  const isFullyPaidByVoucher = voucherDiscount > 0 && total <= 0;

  // What stays open on a credit sale, and if the customer may still have that.
  const openLater = isCredit ? Math.max(0, total - toAmount(amountPaid)) : 0;
  // A day from a sale that waited too long is over by now; the usual 30 days count then.
  const payLaterBy = creditDay && creditDay >= inDays(new Date(), 0) ? creditDay : inDays(new Date(), CREDIT_DAYS);
  const overCredit = !!standing?.asks && needsAdmin(standing, openLater);
  const creditStatus = standing && creditRequest && coversCredit(creditRequest, standing.key, selectedLocation, openLater, payLaterBy) ? creditRequest.status : null;
  const creditNeedsAdmin = overCredit && creditStatus !== "approved";
  const askForCredit = async (reason: string) => {
    setAskingCredit(true);
    try {
      dropCreditRequest(); // the sale changed since the earlier request
      setCreditRequestId(await askCredit({
        location: selectedLocation, customer: creditCustomer, phone: creditPhone, name: customerName, amount: openLater, due: payLaterBy, reason,
      }));
    } catch (e: any) {
      toast.error(e.message || "Could not ask. Check the connection.");
    } finally {
      setAskingCredit(false);
    }
  };

  const draft: PosDraft = {
    locationId: selectedLocation, cart, customer: selectedCustomer, customerName, customerPhone, customerEmail, customerAddress,
    customerTin, note: customerNote, discountType, discountValue, voucherCode, isCredit, amountPaid, creditDue: creditDay, source: orderSource, waRequest, discountRequestId, creditRequestId,
  };
  const draftJson = JSON.stringify(draft);
  useEffect(() => { saveDraft(user?.id, JSON.parse(draftJson)); }, [user?.id, draftJson]);

  const itemCount = cart.reduce((sum, i) => sum + i.quantity, 0);
  // What is paid now: part of a credit sale, or the whole total.
  const dueNow = isCredit ? toAmount(amountPaid) : Math.max(0, total);
  const mode: PayMode = payMode === "split" && (isCredit || !cashToolsReady) ? "cash" : payMode;
  const split = splitPayments(splitAmounts, dueNow, paymentReference);
  const payments: SalePayment[] = dueNow <= 0 ? [] : mode === "split" ? split.payments
    : [{ method: mode, amount: dueNow, reference: mode === "cash" ? null : paymentReference.trim() || null }];
  const mainMethod: PaymentMethod = payments.reduce((a, b) => (b.amount > a.amount ? b : a), payments[0] ?? { method: mode === "split" ? "cash" : mode, amount: 0 }).method;
  const cashShort = mode === "cash" && !isCredit && cashReceived !== "" && toAmount(cashReceived) < dueNow;
  const paidAmountTooHigh = isCredit && toAmount(amountPaid) > Math.max(0, total);
  const paymentReady = !(mode === "split" && dueNow > 0 && split.remaining !== 0) && !cashShort;

  /** Puts the open sale on hold for this branch. Returns false when it could not be saved. */
  const holdSale = async (): Promise<boolean> => {
    const label = (customerName || customerPhone || waRequest?.ref || cart[0]?.name || "Sale").slice(0, 100);
    const { error } = await posTable("pos_held_sales").insert({
      location_id: selectedLocation, label, item_count: itemCount, total: Math.max(0, total),
      // Everyone at the branch can open it, so the customer says the eGift Card code again.
      draft: { ...draft, voucherCode: "" },
    });
    if (error) { toast.error(`Could not hold the sale: ${error.message}`); return false; }
    resetSale();
    void queryClient.invalidateQueries({ queryKey: ["pos-held-sales"] });
    return true;
  };
  const holdCurrent = async () => {
    setHeldBusy(true);
    if (await holdSale()) toast.success("Sale on hold");
    setHeldBusy(false);
  };

  const resumeSale = async (sale: HeldSale) => {
    setHeldBusy(true);
    try {
      if (cart.length > 0 && !(await holdSale())) return;
      // Taking it off the list first means two sellers can never finish the same sale.
      const { data, error } = await posTable("pos_held_sales").delete().eq("id", sale.id).select("draft").maybeSingle();
      if (error) { toast.error(error.message); return; }
      if (!data) { toast.error("Someone already continued this sale"); return; }
      const held = data.draft as PosDraft;
      setCart(withBranchStock(held.cart));
      setSelectedCustomer(held.customer);
      setCustomerName(held.customerName); setCustomerPhone(held.customerPhone); setCustomerEmail(held.customerEmail);
      setCustomerAddress(held.customerAddress); setCustomerTin(held.customerTin); setCustomerNote(held.note);
      setDiscountType(held.discountType); setDiscountValue(held.discountValue);
      setVoucherCode(held.voucherCode); setVoucherData(null); setOpenExtras(held.voucherCode ? ["voucher"] : []);
      setIsCredit(held.isCredit); setAmountPaid(held.amountPaid); setCreditDay(held.creditDue ?? null); setOrderSource(held.source); setWaRequest(held.waRequest);
      setDiscountRequestId(held.discountRequestId ?? null);
      setCreditRequestId(held.creditRequestId ?? null);
      setDialog(null);
      setShowCheckout(true);
    } finally {
      setHeldBusy(false);
      void queryClient.invalidateQueries({ queryKey: ["pos-held-sales"] });
    }
  };

  const deleteHeld = async (sale: HeldSale) => {
    setHeldBusy(true);
    const { error } = await posTable("pos_held_sales").delete().eq("id", sale.id);
    if (error) toast.error(error.message);
    await queryClient.invalidateQueries({ queryKey: ["pos-held-sales"] });
    setHeldBusy(false);
  };

  /** Opens the receipt of an earlier sale, to print or download it again. */
  const openPastReceipt = async (orderId: string) => {
    const [{ data: order, error }, { data: invoice }, { data: credits }, salePayments] = await Promise.all([
      supabase.from("orders").select("*").eq("id", orderId).single(),
      supabase.from("invoices").select("client_name, client_phone, created_by, invoice_items(description, quantity, unit_price)").eq("order_id", orderId).eq("document_type", "receipt").limit(1).maybeSingle(),
      supabase.from("credit_payments").select("payment_method, amount").eq("order_id", orderId),
      loadSalePayments(orderId),
    ]);
    if (error || !order || !invoice) { toast.error("Could not load this receipt"); return; }
    const { data: seller } = order.served_by
      ? await supabase.from("profiles").select("full_name").eq("user_id", order.served_by).maybeSingle() : { data: null };
    setDialog(null);
    setReceiptOrder({
      order_number: order.order_number,
      items: ((invoice as any).invoice_items ?? []).map((i: any, index: number) => ({
        product_id: String(index), variant_id: null, variant_label: null, name: i.description,
        price: i.unit_price, selling_price: i.unit_price, quantity: i.quantity, stock: 0,
      })),
      subtotal: order.subtotal, discount_amount: order.discount_amount, tax: order.tax_amount, total: order.total,
      payment_method: order.payment_method ?? "cash", payment_status: order.payment_status, created_at: order.created_at,
      customer_name: (invoice as any).client_name ?? order.guest_name, customer_phone: (invoice as any).client_phone ?? order.guest_phone,
      amount_paid: (credits ?? []).reduce((sum, c) => sum + Number(c.amount), 0),
      served_by_name: seller?.full_name ?? null,
      payments: salePayments ?? undefined,
      notes: order.notes,
      credit_due: (order as { credit_due?: string | null }).credit_due,
    });
  };

  // Credit sale eligibility: must be registered customer OR have full mandatory details
  const creditEligible = !!selectedCustomer?.user_id || (!!customerName && !!customerPhone);

  const applyVoucher = async () => {
    if (!voucherCode.trim()) return;
    setVoucherLoading(true);
    try {
      const card = await findEGift(voucherCode);
      const problem = card ? eGiftProblem(card, new Date()) : "No eGift Card has this code. Check each letter";
      if (!card || problem) { toast.error(problem); return; }
      setVoucherData(card);
      toast.success(`eGift Card added, ${formatPrice(card.balance)} left on it`);
    } catch {
      toast.error("The eGift Card could not be checked. Please try again");
    } finally {
      setVoucherLoading(false);
    }
  };

  const removeVoucher = () => { setVoucherData(null); setVoucherCode(""); };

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

    if (discountBlocked) {
      toast.error("An admin has to approve this discount first.");
      return;
    }

    if (creditNeedsAdmin) {
      toast.error("Take a payment first, or ask an admin.");
      return;
    }

    if (!paymentReady) {
      toast.error(cashShort ? "The cash received is less than the total." : "The split payments do not add up to the total.");
      return;
    }
    if (paidAmountTooHigh) {
      toast.error("The amount paid now is more than the total.");
      return;
    }

    checkoutPending.current = true;
    setSubmitting(true);

    try {
      const paidAmount = isCredit ? toAmount(amountPaid) : 0;
      const effectivePaymentMethod = isFullyPaidByVoucher ? "voucher" as PaymentMethod : (isCredit && paidAmount <= 0 ? null : mainMethod);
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
          ...(cashToolsReady && { payments: payments.map((p) => ({ ...p })) }),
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

      let agreedDay = openLater > 0 ? payLaterBy : null;
      // With an approval the database already saved the day that the admin agreed to.
      if (agreedDay && creditDay === agreedDay && !(overCredit && creditStatus === "approved")) {
        try {
          await setFirstDue(order.id, agreedDay);
        } catch {
          agreedDay = null;
          toast.warning(`Sale saved, but not the pay-by date. It is due in ${CREDIT_DAYS} days.`);
        }
      }

      const sourceTarget = { id: order.id, total: Math.max(0, total), customerId: selectedCustomer?.user_id || null };
      const source = orderSource ?? (waRequest ? "whatsapp" : null);
      if (source === "referral") setSourcePrompt({ ...sourceTarget, source }); // who referred them is asked next
      else if (source) {
        const { error: sourceError } = await (supabase.rpc as any)("set_order_source", { p_order_id: order.id, p_source: source, p_referrer: null });
        if (sourceError) toast.warning("Sale saved, but how the customer found us was not");
      }
      if (waRequest) {
        const { error: waError } = await (supabase.from as any)("whatsapp_order_requests")
          .update({ status: "converted", order_id: order.id, updated_at: new Date().toISOString() })
          .eq("id", waRequest.id);
        if (waError) toast.error(`Sale saved, but ${waRequest.ref} was not marked as converted`);
      }
      setReceiptOrder({
        order_number: order.order_number,
        items: [...cart],
        subtotal,
        discount_amount: discountAmount + voucherDiscount,
        tax: taxAmount,
        total: Math.max(0, total),
        payment_method: isFullyPaidByVoucher ? "voucher" as PaymentMethod : mainMethod,
        payment_status: paymentStatus,
        created_at: new Date().toISOString(),
        customer_name: selectedCustomer?.full_name || customerName || null,
        customer_phone: selectedCustomer?.phone || customerPhone || null,
        amount_paid: paidAmount,
        served_by_name: sellerName,
        payments,
        cash_received: mode === "cash" && !isCredit ? toAmount(cashReceived) : 0,
        notes: customerNote || null,
        credit_due: agreedDay,
      });

      // The receipt that opens now is the confirmation.
      resetSale();
      void queryClient.invalidateQueries();
    } catch (err: any) {
      // The database rolls back every sale record and stock change together.
      void queryClient.invalidateQueries({ queryKey: ["pos-products"] });
      void queryClient.invalidateQueries({ queryKey: ["pos-product-variants"] });
      void queryClient.invalidateQueries({ queryKey: ["pos-discount-limit"] });
      void queryClient.invalidateQueries({ queryKey: ["pos-discount-request"] });
      void queryClient.invalidateQueries({ queryKey: ["pos-credit-standing"] });
      void queryClient.invalidateQueries({ queryKey: ["pos-credit-request"] });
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
      if (!settings) throw new Error("The shop details are not loaded yet. Please try again.");
      const o = receiptOrder;
      const owed = ["unpaid", "partial"].includes(o.payment_status) ? o.total - (o.amount_paid ?? 0) : 0;
      const by = payBy(o);
      const paper: Paper = {
        title: "Receipt", number: `#${o.order_number}`, shop: shopBlock(settings), forLabel: "Receipt for",
        customer: [o.customer_name, o.customer_phone].filter((t): t is string => !!t),
        facts: [
          { label: "Date", value: format(new Date(o.created_at), "d MMMM yyyy, HH:mm") },
          ...(owed > 0 && by ? [{ label: "Pay before", value: by, strong: true }] : []),
          ...(o.served_by_name ? [{ label: "Served by", value: o.served_by_name }] : []),
        ],
        items: o.items.map((i) => ({ description: i.name, quantity: String(i.quantity), price: i.selling_price.toLocaleString("en-US"), amount: (i.selling_price * i.quantity).toLocaleString("en-US") })),
        totals: [
          ...totalLines({ goods: o.subtotal, discount: o.discount_amount, delivery: 0, vatMode: "included", rate: Math.round(vatRate * 100), vat: o.tax, total: o.total }, "Total"),
          ...(owed < o.total ? [{ label: owed > 0 ? "Paid" : `Paid, ${salePaymentLabel(o)}`, amount: (o.total - owed).toLocaleString("en-US") }] : []),
          ...(owed > 0 ? [{ label: "Still to pay", amount: `${owed.toLocaleString("en-US")} RWF`, look: "owed" as const }] : []),
        ],
        howToPay: [], notes: o.notes ?? "", cancelled: "", footer: receiptFooter || "Thank you for your purchase!",
      };
      (await documentPdf(paper)).save(pdfName(paper));
    } catch (e: any) {
      toast.error(e?.message || "Failed to generate PDF");
    }
  };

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
          <img src={receiptLogoUrl} alt={businessName} className={logoHasName ? "h-auto w-72 max-w-full" : "h-28 object-contain"} />
          {!logoHasName && (
            <div>
              <h1 className="text-2xl font-bold">{businessName}</h1>
              {settings?.tagline && <p className="text-gray-500 text-xs">{settings.tagline}</p>}
            </div>
          )}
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
          <p><span className="text-gray-500">Payment:</span> {order.payment_status === "unpaid" ? "Credit" : order.payment_status === "partial" ? "Partial" : salePaymentLabel(order)}</p>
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
            <tr key={cartKey(item.product_id, item.variant_id)} className="border-b border-gray-200">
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
          {payBy(order) && <div className="flex justify-between"><span>Pay by</span><span>{payBy(order)}</span></div>}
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
        <img src={receiptLogoUrl} alt="" className={logoHasName ? "h-auto w-full mb-2" : "h-20 mx-auto mb-2 object-contain"} />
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
      <p>Payment: {order.payment_status === "unpaid" ? "CREDIT" : order.payment_status === "partial" ? "PARTIAL" : salePaymentLabel(order)}</p>
      <hr className="my-2" />
      {order.items.map((item) => (
        <div key={cartKey(item.product_id, item.variant_id)} className="flex justify-between">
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
      {payBy(order) && <div className="flex justify-between"><span>PAY BY</span><span>{payBy(order)}</span></div>}
      {changeDue(order) > 0 && (
        <div className="flex justify-between"><span>Cash received {formatPrice(order.cash_received ?? 0)}</span><span>Change {formatPrice(changeDue(order))}</span></div>
      )}
      <p className="text-center mt-4 text-xs">{receiptFooter || "Thank you for your purchase!"}</p>
    </div>
  );

  const locationName = locations?.find((l: any) => l.id === selectedLocation)?.name ?? "";
  const creditBlocked = isCredit && !creditEligible;

  const extraFilled: Record<Extra, string | null> = {
    customer: customerName || customerPhone || null,
    discount: discountAmount > 0 ? `-${discountAmount.toLocaleString("en-US")}` : null,
    voucher: voucherData?.code ?? null,
    credit: isCredit ? "on" : null,
    note: customerNote || null,
    source: orderSource ? sourceLabel(orderSource) : waRequest ? "WhatsApp" : null,
  };
  const extraLabels: [Extra, string][] = [
    ["customer", "Customer"], ["discount", "Discount"], ["voucher", "eGift Card"], ["credit", "Credit"], ["note", "Note"], ["source", "Source"],
  ];
  // A credit sale cannot be saved without the customer, so that part opens by itself.
  const extraOpen = (extra: Extra) => openExtras.includes(extra) || (extra === "customer" && creditBlocked);
  const toggleExtra = (extra: Extra) => {
    setOpenExtras((open) => (open.includes(extra) ? open.filter((e) => e !== extra) : [...open, extra]));
    // The fields open below the cart items, so bring them into view.
    if (!extraOpen(extra)) setTimeout(() => document.getElementById(`pos-extra-${extra}`)?.scrollIntoView({ block: "nearest" }), 0);
  };

  const changeCartView = (view: CartView) => {
    setCartView(view);
    try { localStorage.setItem(CART_VIEW_KEY, view); } catch { /* only a preference */ }
  };

  const changeProductView = (view: ProductView) => {
    setProductView(view);
    try { localStorage.setItem(PRODUCT_VIEW_KEY, view); } catch { /* only a preference */ }
  };

  const toolButton = "h-9 shrink-0 px-2.5 text-xs";
  const productsPane = (
    <div className={cn("flex min-h-0 min-w-0 flex-col", compact ? cn("px-2", cart.length > 0 && "pb-24") : "h-full pr-3")}>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        {locations && locations.length > 0 && (
          <Select value={selectedLocation} onValueChange={(location) => {
            setSelectedLocation(location);
            closeVariantPicker();
            setQtyPromptProduct(null);
            setQtyPromptVariant(null);
          }} disabled={isBranchLocked || submitting}>
            <SelectTrigger className="h-9 w-auto min-w-36 max-w-full text-sm" aria-label="Branch">
              <MapPin className="mr-1 h-4 w-4 shrink-0 text-muted-foreground" />
              <SelectValue placeholder="Location" />
            </SelectTrigger>
            <SelectContent>
              {locations.map((loc: any) => (
                <SelectItem key={loc.id} value={loc.id}>{loc.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {cashToolsReady && !!selectedLocation && (
          <div className="flex flex-wrap gap-2 sm:ml-auto">
            <Button variant="outline" size="sm" className={toolButton} onClick={() => setDialog("held")}>
              <PauseCircle className="mr-1 h-4 w-4" /> On hold{heldSales.length > 0 && ` (${heldSales.length})`}
            </Button>
            <Button variant="outline" size="sm" className={toolButton} onClick={() => setDialog("today")}>
              <ListOrdered className="mr-1 h-4 w-4" /> Today
            </Button>
            <Button variant="outline" size="sm" className={toolButton} onClick={() => { setRepayCustomer(null); setDialog("repay"); }}>
              <HandCoins className="mr-1 h-4 w-4" /> Repayment
            </Button>
            <Button variant="outline" size="sm" className={toolButton} onClick={() => setDialog("egift")}>
              <Gift className="mr-1 h-4 w-4" /> eGift Card
            </Button>
            {drawerReady && (
              <Button variant="outline" size="sm" className={toolButton} onClick={() => setDialog("expense")}>
                <Wallet className="mr-1 h-4 w-4" /> Cash expense
              </Button>
            )}
            <Button variant="outline" size="sm" className={toolButton} onClick={() => setDialog("close")}>
              <Lock className="mr-1 h-4 w-4" /> Close the day
            </Button>
          </div>
        )}
        {cashToolsMissing && <p className="text-xs text-muted-foreground">Run the POS database update to use split payment, sales on hold and day closing.</p>}
      </div>

      <div className="flex gap-2">
        <form className="relative min-w-0 flex-1" onSubmit={(e) => { e.preventDefault(); openFromSearch(); }}>
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={searchRef}
            placeholder={compact ? "Scan, name or SKU" : "Scan a barcode, or type a name or SKU (F2)"}
            aria-label="Search products"
            className="h-11 pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            enterKeyHint="search"
            autoFocus={!compact}
          />
        </form>
        <Select value={sortMode} onValueChange={(v: any) => setSortMode(v)}>
          <SelectTrigger className="h-11 w-11 shrink-0 justify-center px-0 max-sm:[&>span]:!hidden max-sm:[&>svg:last-child]:hidden sm:w-40 sm:justify-between sm:px-3" aria-label="Sort products">
            <ArrowUpDown className="h-4 w-4 shrink-0 text-muted-foreground" />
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
        <div className="flex h-11 shrink-0 items-center rounded-md border p-0.5" role="group" aria-label="Product view">
          {([["photos", LayoutGrid, "Photo view"], ["compact", Columns2, "Compact view in two columns"]] as const).map(([view, Icon, label]) => (
            <button key={view} type="button" aria-label={label} title={label} aria-pressed={productView === view} onClick={() => changeProductView(view)}
              className={cn("flex h-full w-9 items-center justify-center rounded", productView === view ? "bg-primary text-primary-foreground" : "text-muted-foreground")}>
              <Icon className="h-4 w-4" />
            </button>
          ))}
        </div>
      </div>

      <div className="-mx-1 my-2 flex shrink-0 gap-2 overflow-x-auto px-1 py-1 [scrollbar-width:none]" role="group" aria-label="Product categories">
        {[{ id: "all", name: "All" }, ...(bestSellerIds.length ? [{ id: "best", name: "Best sellers" }] : []), ...categories].map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={category === c.id}
            onClick={() => { setCategory(c.id); setSearch(""); }}
            className={cn("h-9 shrink-0 rounded-full border px-3.5 text-sm transition-colors", category === c.id ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary/50")}
          >
            {c.name}
          </button>
        ))}
      </div>

      <div className={cn(!compact && "min-h-0 flex-1 overflow-y-auto pr-1")}>
        <div className={cn("grid", productView === "compact" ? "grid-cols-2 gap-1.5" : "grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-2 sm:grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))]")}>
          {sortedProducts.map((product: any) => {
            const variants = variantsByProduct.get(product.id) ?? [];
            const availableStock = getProductAvailableStock(product);
            const range = priceRange(product.price, variants);
            const inSale = cart.reduce((sum, i) => (i.product_id === product.id ? sum + i.quantity : sum), 0);
            const priceText = `${formatPrice(range.min)}${range.max > range.min ? ` – ${range.max.toLocaleString("en-US")}` : ""}`;
            const stockText = availableStock <= 0 ? "Out of stock" : availableStock <= 5 ? `${availableStock} left` : `${availableStock} in stock`;
            const stockColor = availableStock <= 0 ? "text-destructive" : availableStock <= 5 ? "text-amber-700" : "text-muted-foreground";
            const optionsText = variants.length > 0 ? ` · ${variants.length} option${variants.length === 1 ? "" : "s"}` : "";
            const isCompact = productView === "compact";
            return (
              <button
                key={product.id}
                onClick={() => openProduct(product)}
                disabled={!stockReady || submitting || availableStock <= 0}
                className={cn(
                  "relative flex min-w-0 overflow-hidden rounded-lg border bg-card text-left transition-colors hover:border-primary disabled:cursor-not-allowed disabled:opacity-50",
                  isCompact ? "items-center gap-2 p-1.5" : "flex-col",
                  inSale > 0 && "border-primary ring-1 ring-primary",
                )}
              >
                <ProductThumb
                  src={product.images?.[0]}
                  alt={product.name}
                  className={isCompact ? "h-11 w-11" : "aspect-[4/3] h-auto w-full border-0 border-b"}
                  rounded={isCompact ? "rounded" : "rounded-none"}
                />
                {inSale > 0 && (
                  <span
                    className={cn("absolute flex items-center justify-center rounded-full bg-primary font-semibold text-primary-foreground",
                      isCompact ? "left-0.5 top-0.5 h-5 min-w-5 px-1 text-[11px]" : "right-1.5 top-1.5 h-6 min-w-6 px-1.5 text-xs")}
                    aria-label={`${inSale} in this sale`}
                  >{inSale}</span>
                )}
                {isCompact ? (
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-xs font-medium leading-tight sm:line-clamp-1 sm:text-sm">{product.name}</span>
                    <span className="flex flex-wrap items-baseline gap-x-2">
                      <span className="text-xs font-semibold tabular-nums">{priceText}</span>
                      <span className={cn("text-[11px]", stockColor)}>{stockText}{optionsText}</span>
                    </span>
                  </span>
                ) : (
                  <span className="flex flex-1 flex-col p-2">
                    <span className="line-clamp-2 text-xs font-medium leading-snug sm:text-sm">{product.name}</span>
                    <span className="mt-auto block pt-1 text-xs font-semibold tabular-nums sm:text-sm">{priceText}</span>
                    <span className={cn("block text-[11px]", stockColor)}>{stockText}{optionsText}</span>
                  </span>
                )}
              </button>
            );
          })}
          {sortedProducts.length === 0 && (
            <div className="col-span-full py-12 text-center text-sm text-muted-foreground">
              {productsError ? "Could not load products. Check the connection." : !products ? "Loading products..." : search ? "No products found" : "No products here"}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  const extrasBar = (
      <div className="flex gap-1 overflow-x-auto [scrollbar-width:none]">
        {extraLabels.map(([extra, label]) => (
          <button
            key={extra}
            type="button"
            aria-expanded={extraOpen(extra)}
            onClick={() => toggleExtra(extra)}
            className={cn(
              "max-w-44 shrink-0 truncate rounded-md border px-2 py-1.5 text-xs transition-colors",
              extraFilled[extra] ? "border-primary bg-primary/5 font-medium" : "border-dashed hover:border-primary",
              extraOpen(extra) && "bg-muted",
            )}
          >
            {extraFilled[extra] ? `${label}: ${extraFilled[extra]}` : `+ ${label}`}
          </button>
        ))}
      </div>
  );

  const extrasSection = (
    <div className="space-y-2 empty:hidden">
      {extraOpen("customer") && (
        <div id="pos-extra-customer" className="space-y-1.5 rounded-md bg-muted/40 p-2">
          <div className="relative">
            <Input
              placeholder="Search phone, name, or TIN..."
              value={customerPhone}
              onChange={(e) => searchCustomer(e.target.value)}
              onFocus={() => customerSearchResults.length > 0 && setShowCustomerDropdown(true)}
              onBlur={() => setTimeout(() => setShowCustomerDropdown(false), 200)}
              className="h-9 text-sm"
            />
            {showCustomerDropdown && (
              <div className="absolute top-full z-50 mt-1 max-h-48 w-full overflow-y-auto rounded-md border bg-popover shadow-lg">
                {customerSearchResults.map((c: any) => (
                  <button
                    key={`${c.source}-${c.id}`}
                    type="button"
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted"
                    onMouseDown={() => selectCustomer(c)}
                  >
                    <Badge variant={c.source === "registered" ? "default" : "outline"} className="shrink-0 px-1 py-0 text-[10px]">
                      {c.source === "registered" ? "Reg" : "Guest"}
                    </Badge>
                    <span className="truncate">{c.full_name || "—"}</span>
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">{c.phone || c.email || ""}</span>
                  </button>
                ))}
              </div>
            )}
            {selectedCustomer && (
              <Button variant="ghost" size="icon" aria-label="Remove customer" className="absolute right-1 top-1/2 h-7 w-7 -translate-y-1/2" onClick={clearCustomer}><X className="h-3.5 w-3.5" /></Button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <Input placeholder="Name" value={customerName} onChange={(e) => setCustomerName(e.target.value)} className="h-9 text-sm" disabled={!!selectedCustomer} />
            <Input placeholder="Email" value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} className="h-9 text-sm" disabled={!!selectedCustomer} />
            <Input placeholder="Address" value={customerAddress} onChange={(e) => setCustomerAddress(e.target.value)} className="h-9 text-sm" disabled={!!selectedCustomer} />
            <Input placeholder="TIN (optional)" value={customerTin} onChange={(e) => setCustomerTin(e.target.value)} className="h-9 text-sm" disabled={!!selectedCustomer} />
          </div>
          {selectedCustomer && <p className="text-[11px] text-green-700">✓ {selectedCustomer.source === "registered" ? "Registered" : "Guest"} customer</p>}
          {!selectedCustomer && customerPhone.length >= 6 && <p className="text-[11px] text-muted-foreground">New: saved automatically with the sale</p>}
        </div>
      )}

      {extraOpen("discount") && (
        <div id="pos-extra-discount" className="flex gap-1.5 rounded-md bg-muted/40 p-2">
          <Select value={discountType} onValueChange={(v) => { setDiscountType(v as any); setDiscountValue(""); }}>
            <SelectTrigger className="h-9 w-32 text-sm" aria-label="Discount type"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">No discount</SelectItem>
              <SelectItem value="percent">Percent</SelectItem>
              <SelectItem value="amount">Amount</SelectItem>
            </SelectContent>
          </Select>
          {discountType !== "none" && (
            <Input
              type="number"
              inputMode="numeric"
              aria-label="Discount"
              placeholder={discountType === "percent" ? "%" : "RWF"}
              value={discountValue}
              onChange={(e) => setDiscountValue(e.target.value)}
              className="h-9 flex-1 text-sm"
              min={0}
              max={discountType === "percent" ? 100 : subtotal}
            />
          )}
        </div>
      )}

      {extraOpen("voucher") && (
        <div id="pos-extra-voucher" className="rounded-md bg-muted/40 p-2">
          {voucherData ? (
            <div className="flex items-center justify-between text-sm">
              <span><span className="font-mono font-bold">{voucherData.code}</span><Badge variant="secondary" className="ml-2 text-xs">-{formatPrice(voucherDiscount)}</Badge></span>
              <Button type="button" variant="ghost" size="sm" aria-label="Remove eGift Card" onClick={removeVoucher}><X className="h-4 w-4" /></Button>
            </div>
          ) : (
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void applyVoucher(); }}>
              <Input placeholder="eGift Card code" value={voucherCode} onChange={(e) => setVoucherCode(e.target.value.toUpperCase())} className="h-9 font-mono text-sm" />
              <Button type="submit" variant="outline" size="sm" className="h-9" disabled={voucherLoading}>
                {voucherLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Apply"}
              </Button>
            </form>
          )}
        </div>
      )}

      {extraOpen("credit") && !isFullyPaidByVoucher && (
        <div id="pos-extra-credit" className="space-y-2 rounded-md bg-muted/40 p-2 text-sm">
          <label className="flex items-center justify-between">
            <span>The customer pays later</span>
            <Switch checked={isCredit} onCheckedChange={(v) => { setIsCredit(v); if (!v) setAmountPaid(""); }} />
          </label>
          {creditBlocked && <p className="text-xs text-destructive">Add the customer's name and phone first</p>}
          {isCredit && (
            <>
              <Input type="number" inputMode="numeric" aria-label="Amount paid now" placeholder="Amount paid now (optional)" value={amountPaid} onChange={(e) => setAmountPaid(e.target.value)} className="h-9 text-sm" min={0} max={total} />
              <p className={cn("text-xs", paidAmountTooHigh ? "text-destructive" : "text-muted-foreground")}>
                {paidAmountTooHigh ? "More than the total" : `Still to pay later: ${formatPrice(total - toAmount(amountPaid))}`}
              </p>
              {standing && openLater > 0 && (standing.owed > 0 || standing.max_owed !== null) && <CreditSummary standing={standing} amount={openLater} />}
              <p className="font-medium">Pay the rest by</p>
              <DueChips value={payLaterBy} onChange={setCreditDay} options={[{ label: "In 2 weeks", days: 14 }, { label: "In a month", days: CREDIT_DAYS }]} />
            </>
          )}
        </div>
      )}

      {extraOpen("note") && (
        <Input id="pos-extra-note" placeholder="Sale note" aria-label="Sale note" className="h-9 text-sm" value={customerNote} onChange={(e) => setCustomerNote(e.target.value)} />
      )}

      {extraOpen("source") && (
        <div id="pos-extra-source" className="flex flex-wrap gap-1.5 rounded-md bg-muted/40 p-2">
          {ORDER_SOURCES.map((s) => {
            const picked = (orderSource ?? (waRequest ? "whatsapp" : null)) === s.value;
            return (
              <button key={s.value} type="button" aria-pressed={picked} onClick={() => setOrderSource(orderSource === s.value ? null : s.value)}
                className={cn("rounded-md border bg-card px-2.5 py-1.5 text-xs", picked && "border-primary bg-primary text-primary-foreground")}>
                {s.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  const checkoutPane = (
    <div className={cn("flex min-h-0 min-w-0 flex-col bg-card", compact ? "-my-3 h-[calc(100dvh-3.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] sm:-my-6" : "h-full border-l")}>
      <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b px-3 py-2">
        {compact && (
          <Button variant="ghost" size="sm" className="-ml-2 h-9 px-2" onClick={() => setShowCheckout(false)}><ArrowLeft className="mr-1 h-4 w-4" /> Products</Button>
        )}
        <h2 className={cn("font-serif text-lg font-semibold", compact && "sr-only")}>Current sale</h2>
        {cart.length > 0 && (
          <>
            <span className="text-xs text-muted-foreground">{itemCount} item{itemCount === 1 ? "" : "s"}</span>
            <div className="ml-auto flex items-center gap-1">
              <div className="flex rounded-md border p-0.5" role="group" aria-label="Cart view">
                {([["list", List, "List view"], ["columns", Columns2, "Two-column view"]] as const).map(([view, Icon, label]) => (
                  <button key={view} type="button" aria-label={label} title={label} aria-pressed={cartView === view} onClick={() => changeCartView(view)}
                    className={cn("flex h-7 w-8 items-center justify-center rounded", cartView === view ? "bg-primary text-primary-foreground" : "text-muted-foreground")}>
                    <Icon className="h-4 w-4" />
                  </button>
                ))}
              </div>
              {cashToolsReady && <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" disabled={heldBusy || submitting} onClick={holdCurrent}>Hold</Button>}
              <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" disabled={submitting} onClick={clearCart}>Clear</Button>
            </div>
          </>
        )}
      </div>

      {cart.length === 0 ? (
        <div className="py-12 text-center text-sm text-muted-foreground">
          <Receipt className="mx-auto mb-3 h-10 w-10 opacity-50" />
          <p>No items in sale</p>
          <p className="mt-1 text-xs">Search or tap products to add</p>
        </div>
      ) : (
        <>
          <div className="min-h-24 flex-1 space-y-2 overflow-y-auto overscroll-contain px-3 py-2">
            <PosCartItems cart={cart} view={cartView} onQuantity={updateQty} onPrice={updateSellingPrice} onRemove={removeFromCart} />
            {extrasSection}
          </div>

          <div className="shrink-0 space-y-2 border-t bg-muted/20 px-3 py-2.5">
            {extrasBar}
            <div>
              {(discountAmount > 0 || voucherDiscount > 0) && (
                <div className="flex flex-wrap justify-between gap-x-3 text-xs text-muted-foreground">
                  <span>Subtotal {formatPrice(subtotal)}</span>
                  {discountAmount > 0 && <span className="text-destructive">Discount -{formatPrice(discountAmount)}</span>}
                  {voucherDiscount > 0 && <span className="text-green-700">eGift Card -{formatPrice(voucherDiscount)}</span>}
                </div>
              )}
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm">Total{taxAmount > 0 && <span className="ml-1.5 text-xs text-muted-foreground">incl. VAT {formatPrice(taxAmount)}</span>}</span>
                <span className="text-2xl font-semibold tabular-nums">{formatPrice(Math.max(0, total))}</span>
              </div>
            </div>
            {overLimit && (
              <DiscountApproval percent={percentBelow(normalTotal, preVoucherTotal)} limit={discountLimit ?? 0} status={requestStatus}
                answeredBy={discountRequest?.decided_name ?? null} busy={askingDiscount} onAsk={askForDiscount} onCancel={dropDiscountRequest} />
            )}
            {overCredit && standing && !discountBlocked && (
              <CreditApproval standing={standing} amount={openLater} status={creditStatus} answeredBy={creditRequest?.decided_name ?? null} busy={askingCredit}
                onAsk={askForCredit} onCancel={dropCreditRequest} onRepay={() => { setRepayCustomer(standing.key); setDialog("repay"); }} />
            )}
            {dueNow > 0 && !discountBlocked && !creditNeedsAdmin && (
              <PaymentPanel
                mode={mode}
                onMode={setPayMode}
                due={dueNow}
                allowSplit={cashToolsReady && !isCredit}
                allowReference={cashToolsReady}
                allowCashReceived={!isCredit}
                cashReceived={cashReceived}
                onCashReceived={setCashReceived}
                reference={paymentReference}
                onReference={setPaymentReference}
                split={splitAmounts}
                onSplit={setSplitAmounts}
                splitRemaining={split.remaining}
              />
            )}
            <Button
              className="h-12 w-full text-base"
              onClick={handleCheckout}
              disabled={submitting || !stockReady || creditBlocked || discountBlocked || creditNeedsAdmin || !paymentReady || paidAmountTooHigh}
            >
              {submitting ? (<><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Processing...</>)
                : isFullyPaidByVoucher ? "Pay with eGift Card"
                : isCredit ? "Sell on Credit" : "Complete Sale"}
            </Button>
          </div>
        </>
      )}
    </div>
  );

  return (
    <>
      <div className={cn("print:hidden", compact ? "-mx-3 sm:mx-0" : "h-[calc(100dvh-6.5rem)]")}>
        {compact ? (checkoutOpen ? checkoutPane : productsPane) : (
          <ResizablePanelGroup direction="horizontal" className="h-full min-h-0 min-w-0">
            <ResizablePanel defaultSize={60} minSize={35}>{productsPane}</ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel defaultSize={40} minSize={30}>{checkoutPane}</ResizablePanel>
          </ResizablePanelGroup>
        )}
      </div>
      {compact && !checkoutOpen && cart.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 px-3 pt-2 print:hidden" style={{ paddingBottom: "calc(var(--admin-bottom) + 0.5rem)" }}>
          <Button className="h-14 w-full justify-between px-5 text-base" onClick={() => { setShowCheckout(true); window.scrollTo(0, 0); }}>
            <span className="tabular-nums">{itemCount} item{itemCount === 1 ? "" : "s"} · {formatPrice(Math.max(0, total))}</span>
            <span>Checkout</span>
          </Button>
        </div>
      )}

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
                    <img src={receiptLogoUrl} alt={businessName} className="h-10 mx-auto mb-2 object-contain" />
                    {!logoHasName && <h3 className="font-serif text-xl font-semibold">{businessName}</h3>}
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
                    <div className="flex justify-between"><span className="text-muted-foreground">Payment</span><span className="text-right">{receiptOrder.payment_status === "unpaid" ? "Credit (Unpaid)" : receiptOrder.payment_status === "partial" ? "Partial Payment" : salePaymentLabel(receiptOrder)}</span></div>
                    {(receiptOrder.payment_status === "unpaid" || receiptOrder.payment_status === "partial") && <Badge variant="secondary" className="mt-1">CREDIT SALE</Badge>}
                  </div>

                  <Separator />
                  <div className="space-y-2 text-sm">
                    {receiptOrder.items.map((item) => (
                      <div key={cartKey(item.product_id, item.variant_id)} className="flex justify-between">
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
                    {payBy(receiptOrder) && <div className="flex justify-between"><span>Pay by</span><span>{payBy(receiptOrder)}</span></div>}
                  </div>

                  {changeDue(receiptOrder) > 0 && (
                    <div className="flex justify-between rounded-md bg-green-100 px-3 py-2 font-semibold tabular-nums text-green-900"><span>Change to give</span><span>{formatPrice(changeDue(receiptOrder))}</span></div>
                  )}

                  <Separator />
                  <p className="text-center text-xs text-muted-foreground">{receiptFooter || "Thank you for your purchase!"}</p>
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-4 print:hidden">
                <Button variant="outline" className="flex-1 min-w-[120px]" onClick={printReceipt}><Printer className="mr-2 h-4 w-4" /> Print</Button>
                <Button variant="outline" className="flex-1 min-w-[120px]" onClick={downloadReceipt}><Download className="mr-2 h-4 w-4" /> Download</Button>
                <Button className="flex-1 min-w-[120px]" onClick={() => { setReceiptOrder(null); if (!compact) searchRef.current?.focus(); }}>New Sale</Button>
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
      <HeldSalesDialog
        open={dialog === "held"}
        onOpenChange={(o) => setDialog(o ? "held" : null)}
        sales={heldSales}
        busy={heldBusy || !stockReady}
        onResume={resumeSale}
        onDelete={deleteHeld}
      />
      <TodaySalesDialog
        open={dialog === "today"}
        onOpenChange={(o) => setDialog(o ? "today" : null)}
        locationId={selectedLocation}
        locationName={locationName}
        onReceipt={openPastReceipt}
      />
      <CloseDayDialog
        open={dialog === "close"}
        onOpenChange={(o) => setDialog(o ? "close" : null)}
        locationId={selectedLocation}
        locationName={locationName}
        heldCount={heldSales.length}
      />
      {dialog === "repay" && (
        <RepaymentDialog locationId={selectedLocation} locationName={locationName} customer={repayCustomer} onClose={() => setDialog(null)}
          onSaved={() => ["pos-credit-standing", "pos-day-summary", "pos-today-sales", "admin-menu-counts", "dashboard"].forEach((key) => void queryClient.invalidateQueries({ queryKey: [key] }))} />
      )}
      {dialog === "egift" && (
        <EGiftCounterDialog locationId={selectedLocation} locationName={locationName} buyer={{ name: customerName, phone: customerPhone }} onClose={() => setDialog(null)}
          onSold={() => ["pos-day-summary", "admin-egift-cards", "dashboard"].forEach((key) => void queryClient.invalidateQueries({ queryKey: [key] }))}
          onUse={cart.length > 0 ? (card) => {
            setVoucherData(card); setVoucherCode(card.code); setDialog(null);
            setOpenExtras((open) => (open.includes("voucher") ? open : [...open, "voucher"]));
          } : undefined} />
      )}
      {dialog === "expense" && <DrawerExpenseDialog expense={null} locationId={selectedLocation} locationName={locationName} onClose={() => setDialog(null)} />}
    </>
  );
}
