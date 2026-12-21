import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Search, Eye, ArrowDownAZ, ArrowUpAZ } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { Constants } from "@/integrations/supabase/types";
import { OrderDetailDialog } from "@/components/admin/OrderDetailDialog";
import { CancellationDialog } from "@/components/admin/CancellationDialog";
import { loadStaffNames } from "@/lib/staffNames";
import { BranchFilter, useBranchName } from "@/components/admin/BranchFilter";
import {
  TIMELINE_LABELS, TIMELINE_ORDER, TimelinePreset,
  rangeFromPreset, inRange,
} from "@/lib/timelineFilter";

export default function Orders() {
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [timeline, setTimeline] = useState<TimelinePreset>("this_month");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [sortDir, setSortDir] = useState<"desc" | "asc">("desc");
  const [detailOrderId, setDetailOrderId] = useState<string | null>(null);
  const [cancelOrder, setCancelOrder] = useState<any | null>(null);
  const [staffNames, setStaffNames] = useState<Record<string, string>>({});
  const [branch, setBranch] = useState("all");
  const branchName = useBranchName();

  useEffect(() => { loadStaffNames().then(setStaffNames); }, []);

  const fetchOrders = async () => {
    const { data } = await supabase
      .from("orders")
      .select("*")
      .order("created_at", { ascending: false });
    setOrders(data || []);
    setLoading(false);
  };

  useEffect(() => { fetchOrders(); }, []);

  const updateStatus = async (id: string, status: string) => {
    if (status === "cancelled") {
      const order = orders.find((item) => item.id === id);
      if (order) setCancelOrder(order);
      return;
    }
    const { error } = await supabase.from("orders").update({ status: status as any }).eq("id", id);
    if (error) { toast({ title: "Error", description: error.message, variant: "destructive" }); return; }
    toast({ title: `Order updated to ${status}` });
    fetchOrders();
  };

  const formatRWF = (n: number) => new Intl.NumberFormat("en-RW", { style: "currency", currency: "RWF", minimumFractionDigits: 0 }).format(n);

  const statusColor: Record<string, string> = {
    pending: "bg-yellow-100 text-yellow-800",
    processing: "bg-blue-100 text-blue-800",
    shipped: "bg-purple-100 text-purple-800",
    delivered: "bg-green-100 text-green-800",
    cancelled: "bg-red-100 text-red-800",
  };

  // Count pending payment approvals for badge
  const pendingApprovalCount = orders.filter(o => !o.payment_approved && o.channel === "online" && o.status !== "cancelled").length;

  const getCustomerDisplay = (o: any) => {
    if (o.guest_name) return o.guest_name;
    if (o.guest_phone) return o.guest_phone;
    if (o.customer_id) return "Registered";
    return "—";
  };

  const creatorDisplay = (o: any) => {
    if (o.served_by) return staffNames[o.served_by] || "Staff";
    if (o.channel === "online") return "Customer (online)";
    return "—";
  };

  const range = useMemo(
    () => rangeFromPreset(timeline, { from: customFrom, to: customTo }),
    [timeline, customFrom, customTo]
  );

  const filtered = useMemo(() => {
    const searchLower = search.toLowerCase();
    const list = orders.filter((o) => {
      const matchSearch =
        o.order_number?.toString().includes(search) ||
        (o.guest_name || "").toLowerCase().includes(searchLower) ||
        (o.guest_phone || "").includes(search) ||
        (o.guest_email || "").toLowerCase().includes(searchLower);
      const matchStatus = statusFilter === "all" || o.status === statusFilter;
      const matchDate = timeline === "all" ? true : inRange(o.created_at, range);
      const matchBranch = branch === "all" || o.location_id === branch;
      return matchSearch && matchStatus && matchDate && matchBranch;
    });
    list.sort((a, b) => {
      const t = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      return sortDir === "desc" ? -t : t;
    });
    return list;
  }, [orders, search, statusFilter, timeline, range, sortDir, branch]);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <h1 className="font-serif text-2xl font-semibold">Orders</h1>
        {pendingApprovalCount > 0 && (
          <a href="/admin/finance" className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-amber-100 text-amber-800 hover:bg-amber-200 transition-colors">
            <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
            {pendingApprovalCount} pending payment{pendingApprovalCount > 1 ? "s" : ""}
          </a>
        )}
      </div>

      <div className="toolbar-row">
        <div className="relative min-w-0 flex-1 basis-48 sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Search by order #, name, phone..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10" />
        </div>
        <BranchFilter value={branch} onChange={setBranch} />
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full sm:w-40"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses</SelectItem>
            {Constants.public.Enums.order_status.map((s) => <SelectItem key={s} value={s} className="capitalize">{s}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={timeline} onValueChange={(v) => setTimeline(v as TimelinePreset)}>
          <SelectTrigger className="w-full sm:w-44"><SelectValue /></SelectTrigger>
          <SelectContent>
            {TIMELINE_ORDER.map((p) => (
              <SelectItem key={p} value={p}>{TIMELINE_LABELS[p]}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {timeline === "custom" && (
          <>
            <Input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} className="w-[47%] sm:w-40" />
            <Input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} className="w-[47%] sm:w-40" />
          </>
        )}
        <Button
          variant="outline"
          size="sm"
          onClick={() => setSortDir(sortDir === "desc" ? "asc" : "desc")}
          title={sortDir === "desc" ? "Newest first" : "Oldest first"}
        >
          {sortDir === "desc" ? <ArrowDownAZ className="h-4 w-4 mr-1" /> : <ArrowUpAZ className="h-4 w-4 mr-1" />}
          {sortDir === "desc" ? "Newest" : "Oldest"}
        </Button>
      </div>

      <p className="text-xs text-muted-foreground">
        Showing {filtered.length} of {orders.length} · {TIMELINE_LABELS[timeline]}
      </p>

      {/* Mobile card list */}
      <div className="space-y-2 md:hidden">
        {loading ? (
          <p className="py-8 text-center text-muted-foreground">Loading...</p>
        ) : filtered.length === 0 ? (
          <p className="py-8 text-center text-muted-foreground">No orders found</p>
        ) : filtered.map((o) => (
          <button
            key={o.id}
            onClick={() => setDetailOrderId(o.id)}
            className="w-full rounded-lg border bg-card p-3 text-left"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">#{o.order_number}</span>
              <span className="tabular-nums">{formatRWF(o.total)}</span>
            </div>
            <p className="mt-0.5 text-sm text-muted-foreground break-words">
              {getCustomerDisplay(o)}
              {!o.customer_id && o.guest_name && (
                <Badge variant="outline" className="ml-1.5 text-[10px] px-1 py-0">Guest</Badge>
              )}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <Badge variant="secondary" className="capitalize text-xs">{o.channel}</Badge>
              <Badge variant="outline" className="capitalize">{o.payment_status}</Badge>
              <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium capitalize ${statusColor[o.status] || ""}`}>
                {o.status}
              </span>
              {!o.payment_approved && o.channel === "online" && o.status !== "cancelled" && (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-amber-100 text-amber-800">Booked</span>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">
                {branchName(o.location_id)} · {creatorDisplay(o)} · {new Date(o.created_at).toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
              </span>
              <div onClick={(e) => e.stopPropagation()}>
                <Select value={o.status} onValueChange={(v) => updateStatus(o.id, v)}>
                  <SelectTrigger className="h-9 w-36"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {Constants.public.Enums.order_status.map((s) => <SelectItem key={s} value={s} className="capitalize">{s}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </button>
        ))}
      </div>

      <div className="hidden md:block rounded-md border overflow-x-auto scroll-touch">
        <Table>

          <TableHeader>
            <TableRow>
              <TableHead>Order #</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Created by</TableHead>
              <TableHead>Branch</TableHead>
              <TableHead>Channel</TableHead>
              <TableHead>Total</TableHead>
              <TableHead>Payment</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Update</TableHead>
              <TableHead className="w-12"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow><TableCell colSpan={10} className="text-center py-8 text-muted-foreground">Loading...</TableCell></TableRow>
            ) : filtered.length === 0 ? (
              <TableRow><TableCell colSpan={10} className="text-center py-8 text-muted-foreground">No orders found</TableCell></TableRow>
            ) : filtered.map((o) => (
              <TableRow key={o.id} className="cursor-pointer hover:bg-muted/50" onClick={() => setDetailOrderId(o.id)}>
                <TableCell className="font-medium">#{o.order_number}</TableCell>
                <TableCell>
                  <div className="text-sm">
                    <span>{getCustomerDisplay(o)}</span>
                    {!o.customer_id && o.guest_name && (
                      <Badge variant="outline" className="ml-1.5 text-[10px] px-1 py-0">Guest</Badge>
                    )}
                  </div>
                </TableCell>
                <TableCell className="text-sm whitespace-nowrap">{creatorDisplay(o)}</TableCell>
                <TableCell className="text-sm whitespace-nowrap">
                  {branchName(o.location_id)}
                  {o.channel === "online" && <span className="block text-[10px] text-muted-foreground">fulfilling store</span>}
                </TableCell>
                <TableCell>
                  <Badge variant="secondary" className="capitalize text-xs">{o.channel}</Badge>
                </TableCell>
                <TableCell>{formatRWF(o.total)}</TableCell>
                <TableCell>
                  <div className="flex items-center gap-1">
                    <Badge variant="outline" className="capitalize">{o.payment_status}</Badge>
                    {o.payment_method === "voucher" && (
                      <Badge variant="secondary" className="text-[10px] px-1 py-0 bg-violet-100 text-violet-800">Voucher</Badge>
                    )}
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-1.5">
                    <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium capitalize ${statusColor[o.status] || ""}`}>
                      {o.status}
                    </span>
                    {!o.payment_approved && o.channel === "online" && o.status !== "cancelled" && (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-amber-100 text-amber-800">
                        Booked
                      </span>
                    )}
                  </div>
                </TableCell>
                <TableCell className="text-muted-foreground text-sm whitespace-nowrap">{new Date(o.created_at).toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</TableCell>
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <Select value={o.status} onValueChange={(v) => updateStatus(o.id, v)}>
                    <SelectTrigger className="h-8 w-32"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {Constants.public.Enums.order_status.map((s) => <SelectItem key={s} value={s} className="capitalize">{s}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </TableCell>
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setDetailOrderId(o.id)}>
                    <Eye className="h-4 w-4" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <OrderDetailDialog
        orderId={detailOrderId}
        open={!!detailOrderId}
        onOpenChange={(open) => !open && setDetailOrderId(null)}
        onOrderChanged={fetchOrders}
      />
      <CancellationDialog
        target={cancelOrder ? {
          orderId: cancelOrder.id,
          reference: `Order #${cancelOrder.order_number}`,
          order: cancelOrder,
        } : null}
        onOpenChange={(open) => !open && setCancelOrder(null)}
        onCancelled={() => {
          setCancelOrder(null);
          fetchOrders();
        }}
      />
    </div>
  );
}
