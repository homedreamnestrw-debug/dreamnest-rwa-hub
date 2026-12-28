import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { customerName, customerPhone, withAccounts } from "@/lib/orderCustomer";
import { methodLabel } from "@/lib/pos";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Search, CheckCircle2, Eye, Clock, ShieldCheck } from "lucide-react";
import { CreditRequests } from "@/components/admin/credit/CreditRequests";
import { DiscountRequests } from "@/components/admin/DiscountRequests";
import { OrderActions } from "@/components/admin/orders/OrderActions";
import { OrderDetailDialog } from "@/components/admin/OrderDetailDialog";

export default function Finance() {
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [detailOrderId, setDetailOrderId] = useState<string | null>(null);

  const fetchOrders = async () => {
    const { data } = await supabase
      .from("orders")
      .select("*, credit_payments(amount)")
      .eq("payment_approved", false)
      .eq("channel", "online")
      .neq("status", "cancelled")
      .order("created_at", { ascending: false });
    setOrders(await withAccounts(data || []).catch(() => data || []));
    setLoading(false);
  };

  useEffect(() => { fetchOrders(); }, []);

  const formatRWF = (n: number) =>
    new Intl.NumberFormat("en-RW", { style: "currency", currency: "RWF", minimumFractionDigits: 0 }).format(n);

  const filtered = orders.filter((o) => {
    const s = search.toLowerCase();
    return (
      o.order_number?.toString().includes(search) ||
      customerName(o).toLowerCase().includes(s) ||
      (customerPhone(o) || "").includes(search) ||
      (o.guest_email || "").toLowerCase().includes(s)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-serif text-2xl font-semibold flex items-center gap-2">
            <ShieldCheck className="h-6 w-6 text-primary" />
            Payment Approvals
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Confirm online orders before they are sent
          </p>
        </div>
        <Badge variant="secondary" className="text-sm px-3 py-1">
          {orders.length} pending
        </Badge>
      </div>

      <DiscountRequests />
      <CreditRequests />

      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Search by order #, name, phone..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-10"
        />
      </div>

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Order #</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Payment Method</TableHead>
              <TableHead>Total</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">Loading...</TableCell>
              </TableRow>
            ) : filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center py-12 text-muted-foreground">
                  <CheckCircle2 className="h-8 w-8 mx-auto mb-2 text-green-500" />
                  No pending payment approvals
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((o) => (
                <TableRow key={o.id}>
                  <TableCell className="font-medium">#{o.order_number}</TableCell>
                  <TableCell>
                    <div className="text-sm">
                      <span>{customerName(o)}</span>
                      <p className="text-xs text-muted-foreground">{customerPhone(o)}</p>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className="capitalize">
                      {o.payment_method === "cash" ? "Cash on delivery" : methodLabel(o.payment_method) || "—"}
                    </Badge>
                  </TableCell>
                  <TableCell className="font-medium">{formatRWF(o.total)}</TableCell>
                  <TableCell className="text-muted-foreground text-sm">
                    {new Date(o.created_at).toLocaleDateString()}
                  </TableCell>
                  <TableCell>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800">
                      <Clock className="h-3 w-3" />
                      Awaiting Approval
                    </span>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => setDetailOrderId(o.id)}
                      >
                        <Eye className="h-4 w-4" />
                      </Button>
                      <OrderActions order={o} onChanged={fetchOrders} />
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <OrderDetailDialog
        orderId={detailOrderId}
        open={!!detailOrderId}
        onOpenChange={(open) => !open && setDetailOrderId(null)}
        onOrderChanged={fetchOrders}
      />
    </div>
  );
}
