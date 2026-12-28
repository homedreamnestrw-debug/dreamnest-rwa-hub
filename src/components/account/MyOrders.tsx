import { format } from "date-fns";
import { useQuery } from "@tanstack/react-query";
import { Loader2, MessageCircle, Package } from "lucide-react";
import { Link } from "react-router-dom";
import { OrderSteps } from "@/components/orders/OrderSteps";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useShopDetails } from "@/hooks/useShopDetails";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { formatRwfPrice } from "@/lib/money";
import { orderNews } from "@/lib/orderNews";
import { whatsappChatUrl } from "@/lib/whatsapp";

type MyOrder = Tables<"orders"> & {
  delivery_by?: string | null; delivery_expected?: string | null;
  order_items: { id: string; quantity: number; total: number; products: { name: string } | null; product_variants: { variant_name: string | null } | null }[];
};

export function MyOrders({ userId }: { userId: string }) {
  const { whatsapp } = useShopDetails();
  const { data: orders, isLoading, isError, refetch } = useQuery({
    queryKey: ["my-orders", userId],
    queryFn: async () => {
      const { data, error } = await supabase.from("orders")
        .select("*, order_items(id, quantity, total, products(name), product_variants(variant_name))")
        .eq("customer_id", userId).order("created_at", { ascending: false });
      if (error) throw error;
      return data as unknown as MyOrder[];
    },
  });

  if (isLoading) return <div className="py-12 text-center"><Loader2 className="mx-auto h-6 w-6 animate-spin" /></div>;
  if (isError) {
    return (
      <Card><CardContent className="py-12 text-center">
        <p className="mb-4">Your orders could not be loaded.</p><Button variant="outline" onClick={() => void refetch()}>Try again</Button>
      </CardContent></Card>
    );
  }
  if (!orders?.length) {
    return (
      <Card>
        <CardContent className="py-12 text-center">
          <Package className="mx-auto mb-4 h-12 w-12 text-muted-foreground" />
          <p className="mb-2 font-serif text-lg">No orders yet</p>
          <p className="mb-4 text-sm text-muted-foreground">Your order history will appear here.</p>
          <Button asChild><Link to="/shop">Start Shopping</Link></Button>
        </CardContent>
      </Card>
    );
  }
  return (
    <div className="space-y-4">
      {orders.map((o) => (
        <Card key={o.id}>
          <CardContent className="space-y-4 p-4 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-medium">Order #{o.order_number}</h2>
                <p className="text-sm text-muted-foreground">{format(new Date(o.created_at), "d MMMM yyyy")}</p>
              </div>
              <p className="shrink-0 font-brand text-lg font-medium">{formatRwfPrice(o.total)}</p>
            </div>
            {o.channel === "online" && o.status !== "cancelled" && o.payment_status !== "refunded" && (
              <OrderSteps status={o.status} confirmed={!!o.payment_approved} pickup={o.delivery_method === "pickup"} />
            )}
            <div className="text-sm">
              <p className="font-medium">{orderNews(o)}</p>
              {o.status === "shipped" && o.delivery_expected && <p>Expected: {o.delivery_expected}</p>}
              {o.status === "shipped" && o.delivery_by && <p>Brought by: {o.delivery_by}</p>}
            </div>
            <ul className="space-y-1 border-t pt-3 text-sm">
              {o.order_items.filter((i) => i.quantity > 0).map((i) => (
                <li key={i.id} className="flex justify-between gap-3">
                  <span className="min-w-0 break-words">{i.quantity} × {i.products?.name ?? "Product"}{i.product_variants?.variant_name && `, ${i.product_variants.variant_name}`}</span>
                  <span className="shrink-0 tabular-nums">{formatRwfPrice(i.total)}</span>
                </li>
              ))}
              {Number(o.delivery_fee) > 0 && <li className="flex justify-between gap-3 text-muted-foreground"><span>Delivery</span><span className="tabular-nums">{formatRwfPrice(o.delivery_fee)}</span></li>}
              {Number(o.discount_amount) > 0 && <li className="flex justify-between gap-3 text-muted-foreground"><span>{o.channel === "online" ? "eGift Card" : "Discount"}</span><span className="tabular-nums">-{formatRwfPrice(o.discount_amount)}</span></li>}
            </ul>
            <a className="inline-flex items-center gap-2 text-sm underline underline-offset-4" target="_blank" rel="noopener noreferrer"
              href={whatsappChatUrl(whatsapp, `Hello DreamNest! I have a question about my order #${o.order_number}.`)}>
              <MessageCircle className="h-4 w-4" /> Ask about this order
            </a>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
