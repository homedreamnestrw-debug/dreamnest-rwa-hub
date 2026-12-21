import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Loader2, Monitor, Search, X, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { formatRwf } from "@/lib/whatsapp";

type Status = "new" | "converted" | "dismissed";

export interface WhatsAppRequestItem {
  product_id: string;
  variant_id: string | null;
  name: string;
  variant_name: string | null;
  quantity: number;
  unit_price: number;
}

interface WhatsAppRequest {
  id: string;
  ref: string;
  kind: "product" | "cart" | "wishlist";
  items: WhatsAppRequestItem[];
  subtotal: number;
  status: Status;
  order_id: string | null;
  created_at: string;
}

const KIND_LABEL = { product: "Product", cart: "Cart", wishlist: "Wishlist" } as const;

export default function WhatsAppOrders() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<Status>("new");
  const [search, setSearch] = useState("");

  const { data: requests, isLoading } = useQuery({
    queryKey: ["whatsapp-requests", status],
    queryFn: async () => {
      const { data, error } = await (supabase.from as any)("whatsapp_order_requests")
        .select("id, ref, kind, items, subtotal, status, order_id, created_at")
        .eq("status", status)
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data ?? []) as WhatsAppRequest[];
    },
  });

  const setRequestStatus = useMutation({
    mutationFn: async ({ id, next }: { id: string; next: Status }) => {
      const { error } = await (supabase.from as any)("whatsapp_order_requests")
        .update({ status: next, updated_at: new Date().toISOString() })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_d, v) => {
      queryClient.invalidateQueries({ queryKey: ["whatsapp-requests"] });
      toast.success(v.next === "dismissed" ? "Request dismissed" : "Request moved back to New");
    },
    onError: (e: any) => toast.error(e.message ?? "Could not update"),
  });

  const term = search.trim().toUpperCase().replace(/^DN-?/, "");
  const shown = (requests ?? []).filter((r) => !term || r.ref.replace("DN-", "").includes(term));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-2xl font-semibold">WhatsApp Orders</h1>
        <p className="text-sm text-muted-foreground">
          Requests customers sent from the website to WhatsApp. Find the reference they quote (e.g. DN-K7Q2MX), then open it in the POS to finish the sale.
        </p>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
        <Tabs value={status} onValueChange={(v) => setStatus(v as Status)}>
          <TabsList>
            <TabsTrigger value="new">New</TabsTrigger>
            <TabsTrigger value="converted">Converted</TabsTrigger>
            <TabsTrigger value="dismissed">Dismissed</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="relative w-full sm:max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input className="pl-9" placeholder="Search reference" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      {isLoading ? (
        <div className="py-12 text-center"><Loader2 className="h-6 w-6 animate-spin mx-auto" /></div>
      ) : shown.length === 0 ? (
        <Card><CardContent className="py-12 text-center text-muted-foreground">No {status} WhatsApp requests{term ? " match that reference" : ""}.</CardContent></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {shown.map((r) => (
            <Card key={r.id}>
              <CardContent className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono font-semibold">{r.ref}</p>
                    <p className="text-xs text-muted-foreground">{formatDistanceToNow(new Date(r.created_at), { addSuffix: true })}</p>
                  </div>
                  <Badge variant="outline">{KIND_LABEL[r.kind]}</Badge>
                </div>
                <ul className="text-sm space-y-1">
                  {r.items.map((it, i) => (
                    <li key={i} className="flex justify-between gap-3">
                      <span>{it.name}{it.variant_name ? ` (${it.variant_name})` : ""} ×{it.quantity}</span>
                      <span className="text-muted-foreground whitespace-nowrap">{formatRwf(it.unit_price * it.quantity)}</span>
                    </li>
                  ))}
                </ul>
                <div className="flex justify-between border-t pt-2 text-sm font-medium">
                  <span>Subtotal</span><span>{formatRwf(r.subtotal)}</span>
                </div>
                <div className="flex gap-2">
                  {r.status === "new" && (
                    <>
                      <Button size="sm" className="flex-1" onClick={() => navigate(`/admin/pos?wa=${encodeURIComponent(r.ref)}`)}>
                        <Monitor className="h-4 w-4 mr-1" /> Open in POS
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setRequestStatus.mutate({ id: r.id, next: "dismissed" })}>
                        <X className="h-4 w-4 mr-1" /> Dismiss
                      </Button>
                    </>
                  )}
                  {r.status === "dismissed" && (
                    <Button size="sm" variant="outline" onClick={() => setRequestStatus.mutate({ id: r.id, next: "new" })}>
                      <RotateCcw className="h-4 w-4 mr-1" /> Move back to New
                    </Button>
                  )}
                  {r.status === "converted" && (
                    <Button size="sm" variant="outline" onClick={() => navigate("/admin/orders")}>View orders</Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
