import { useMemo, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Download, Plus, Search } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { BranchFilter, useBranchName } from "@/components/admin/BranchFilter";
import { DocumentDialog } from "@/components/admin/documents/DocumentDialog";
import { DocumentEditor } from "@/components/admin/documents/DocumentEditor";
import { DocumentList, type Row } from "@/components/admin/documents/DocumentList";
import { HandOverDialog } from "@/components/admin/documents/HandOverDialog";
import { SaleDialog } from "@/components/admin/documents/SaleDialog";
import { SendDialog } from "@/components/admin/documents/SendDialog";
import { MoneyDialog } from "@/components/admin/documents/MoneyDialog";
import { ChipButton } from "@/components/admin/stock/ChipButton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import { usePublicSettings } from "@/hooks/usePublicSettings";
import {
  DOC_LABEL, docDate, docFits, docItemsText, docName, docPhone, docStage, docTag, documentsReady, goodsLeft, isDocCancelled, isLate, isOffer, linksReady, loadBareOrders, loadDocs, loadOpenDocs,
  makeOrderDocument, owedOn, paidOn, salesReady, type BareOrder, type Doc, type DocStage,
} from "@/lib/documents";
import { customerName, customerPhone } from "@/lib/orderCustomer";
import { downloadCSV, formatInt } from "@/lib/reportAggregations";
import { rangeFromPreset, TIMELINE_LABELS, TIMELINE_ORDER, type TimelinePreset } from "@/lib/timelineFilter";
import { vatPercent } from "@/lib/vat";

const PAGE = 50;
type Tab = "todo" | "offers" | "invoices" | "receipts" | "cancelled";
const TABS: [Tab, string][] = [["todo", "To do"], ["offers", "Quotes and proformas"], ["invoices", "Invoices"], ["receipts", "Receipts"], ["cancelled", "Cancelled"]];
const EMPTY: Record<Tab, string> = {
  todo: "Nothing is waiting. Quotes and invoices you still have to send, or wait for, appear here.", offers: "No quotes or proformas in this period.",
  invoices: "No invoices in this period.", receipts: "No receipts in this period.", cancelled: "Nothing was cancelled in this period.",
};
const inTab = (d: Doc, tab: Tab) => (tab === "cancelled" ? isDocCancelled(d)
  : !isDocCancelled(d) && (tab === "offers" ? isOffer(d) : tab === "invoices" ? d.document_type === "invoice" : d.document_type === "receipt"));
const bareFits = (o: BareOrder, search: string) => {
  const words = search.trim().toLowerCase();
  const digits = words.replace(/\D/g, "").replace(/^(250|0)/, "");
  return String(o.order_number) === words.replace(/^#/, "") || customerName(o).toLowerCase().includes(words) || o.order_items.some((i) => i.products?.name.toLowerCase().includes(words))
    || (/^[\d\s+]+$/.test(words) && digits.length > 3 && !!customerPhone(o)?.replace(/\D/g, "").includes(digits));
};

export default function Invoices() {
  const queryClient = useQueryClient();
  const branchName = useBranchName();
  const { data: settings } = usePublicSettings();
  const [params, setParams] = useSearchParams();
  const openId = params.get("open");
  const open = (id: string | null) => setParams(id ? { open: id } : {}, { replace: true });
  const [tab, setTab] = useState<Tab>("todo");
  const [search, setSearch] = useState("");
  const [timeline, setTimeline] = useState<TimelinePreset>("last_30");
  const [custom, setCustom] = useState({ from: "", to: "" });
  const [branch, setBranch] = useState("all");
  const [shown, setShown] = useState(PAGE);
  const [editing, setEditing] = useState<Doc | "new" | null>(null);
  const [money, setMoney] = useState<Doc | null>(null);
  const [selling, setSelling] = useState<Doc | null>(null);
  const [handing, setHanding] = useState<Doc | null>(null);
  const [sending, setSending] = useState<{ doc: Doc; reminder: boolean } | null>(null);
  const [making, setMaking] = useState<string | null>(null);

  const searching = search.trim().replace(/^#/, "").length > 0;
  const live = !searching && tab === "todo";
  // A search looks through every document, whatever the tab and the period.
  const period = searching ? "all" : timeline;
  const ready = useQuery({ queryKey: ["documents", "ready"], queryFn: documentsReady, staleTime: Infinity });
  const links = useQuery({ queryKey: ["documents", "links-ready"], queryFn: linksReady, staleTime: Infinity });
  const sales = useQuery({ queryKey: ["documents", "sales-ready"], queryFn: salesReady, staleTime: Infinity });
  const waiting = useQuery({ queryKey: ["documents", "open"], queryFn: loadOpenDocs, refetchInterval: 60_000 });
  const past = useQuery({
    queryKey: ["documents", "past", period, period === "custom" && custom], enabled: !live, placeholderData: keepPreviousData,
    queryFn: async () => {
      const bounds = rangeFromPreset(period, custom);
      const [docs, bare] = await Promise.all([loadDocs(bounds), loadBareOrders(bounds)]);
      return { docs, bare };
    },
  });
  const canSave = ready.data === true, canSell = canSave && sales.data === true;
  const source = live ? waiting : past;
  const now = new Date(source.dataUpdatedAt || Date.now());
  const here = (location: string | null) => branch === "all" || location === branch;
  const todo = (waiting.data ?? []).filter((d) => here(d.location_id));
  const at = (stage: DocStage) => todo.filter((d) => docStage(d) === stage);

  const list = useMemo((): Row[] => {
    const mine = (location: string | null) => branch === "all" || location === branch;
    const docs = (past.data?.docs ?? []).filter((d) => mine(d.location_id) && (searching ? docFits(d, search) : inTab(d, tab)));
    const bare = (past.data?.bare ?? []).filter((o) => mine(o.location_id) && (searching ? bareFits(o, search) : tab === (o.channel === "online" ? "invoices" : "receipts")));
    return [...docs.map((doc) => ({ doc, at: doc.created_at })), ...bare.map((o) => ({ bare: o, at: o.created_at }))].sort((a, b) => b.at.localeCompare(a.at)) as Row[];
  }, [past.data, branch, searching, search, tab]);

  const lateFirst = (rows: Doc[]) => [...rows].sort((a, b) => Number(isLate(b, now)) - Number(isLate(a, now)) || (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"));
  const sections: [string, string, Doc[]][] = [
    ["To send", "check the prices, then send", at("send")], ["Waiting for money", "late ones first", lateFirst(at("money"))],
    ["Waiting for an answer", "quotes and proformas that were sent", lateFirst(at("answer"))], ["Accepted", "ready to become a sale", at("accepted")], ["Goods to hand over", "sold, but the customer does not have everything yet", at("goods")],
  ];
  const visible: Row[] = live ? sections.flatMap(([, , rows]) => rows.map((doc) => ({ doc }))) : list;
  const unpaid = at("money"), late = unpaid.filter((d) => isLate(d, now));
  const sum = (rows: Doc[], of: (d: Doc) => number) => rows.reduce((total, d) => total + of(d), 0);

  const changed = () => {
    ["documents", "document-changes", "admin-orders", "credit", "dashboard", "admin-menu-counts", "document-products", "document-stock", "stock"].forEach((key) => void queryClient.invalidateQueries({ queryKey: [key] }));
  };
  const make = async (o: BareOrder) => {
    setMaking(o.id);
    try {
      const id = await makeOrderDocument(o.id, o.channel === "online" ? "invoice" : "receipt");
      changed();
      open(id);
    } catch (e) {
      toast({ title: "Not made", description: (e as { message?: string }).message || "Please check the connection and try again.", variant: "destructive" });
    } finally {
      setMaking(null);
    }
  };
  const exportCsv = () => downloadCSV(`documents-${format(now, "yyyy-MM-dd")}.csv`, visible.flatMap(({ doc: d }) => (d ? [{
    Number: d.document_number, Type: DOC_LABEL[d.document_type], Date: format(docDate(d), "yyyy-MM-dd"), State: docTag(d, now).text, Customer: docName(d), Phone: docPhone(d) ?? "",
    TIN: d.client_tin ?? "", Products: docItemsText(d.invoice_items), "Order or sale": d.orders?.order_number ?? "", Branch: branchName(d.location_id), Discount: d.discount, Delivery: d.delivery_fee ?? 0,
    VAT: d.tax_amount, Total: d.total, Paid: paidOn(d), "Still to pay": owedOn(d), "EBM number": d.ebm_number ?? "",
  }] : [])));
  const draw = (rows: Row[]) => <DocumentList rows={rows} now={now} canSave={canSave} canSell={canSell} onSale={setSelling} onHandOver={setHanding} branchName={branchName} busy={making} onOpen={open} onMoney={setMoney} onRemind={(doc) => setSending({ doc, reminder: true })} onMake={(o) => void make(o)} />;
  const card = (label: string, amount: number, note: string, alarm = false) => (
    <div className="rounded-lg border bg-card p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={alarm && amount > 0 ? "text-xl font-semibold tabular-nums text-red-700" : "text-xl font-semibold tabular-nums"}>{formatInt(amount)}</p>
      <p className="text-xs text-muted-foreground">{note}</p>
    </div>
  );
  const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="w-full font-serif text-2xl font-semibold sm:w-auto sm:flex-1">Invoices</h1>
        {visible.some((r) => r.doc) && <Button variant="outline" onClick={exportCsv}><Download className="mr-2 h-4 w-4" /> Export</Button>}
        {canSave && <Button onClick={() => setEditing("new")}><Plus className="mr-2 h-4 w-4" /> New document</Button>}
      </div>
      {ready.data === false && (
        <p role="status" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">You can look at documents and download them. Making and changing them works once the documents database update has been run in Supabase.</p>
      )}
      {ready.data && links.data === false && (
        <p role="status" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">Private links, deposits and the history of reminders work once the database update for sending documents has been run in Supabase.</p>
      )}
      {ready.data && links.data && sales.data === false && (
        <p role="status" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">Turning an accepted quote into a sale works once the database update for it has been run in Supabase.</p>
      )}
      {waiting.data && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 max-sm:[&>*:last-child]:col-span-2">
          {card("Still to be paid", sum(unpaid, owedOn), count(unpaid.length, "invoice"))}
          {card("Late", sum(late, owedOn), count(late.length, "invoice"), true)}
          {card("Quotes waiting for an answer", sum(at("answer"), (d) => Number(d.total)), count(at("answer").length, "quote or proforma", "quotes and proformas"))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {TABS.map(([id, label]) => <ChipButton key={id} on={!searching && tab === id} onClick={() => { setTab(id); setSearch(""); setShown(PAGE); }}>{label}{id === "todo" && waiting.data ? ` ${todo.length}` : ""}</ChipButton>)}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search all documents" placeholder="Search number, name, phone or product" value={search} onChange={(e) => { setSearch(e.target.value); setShown(PAGE); }} className="pl-10" />
        </div>
        <BranchFilter value={branch} onChange={setBranch} />
        {!live && !searching && (
          <Select value={timeline} onValueChange={(v) => { setTimeline(v as TimelinePreset); setShown(PAGE); }}>
            <SelectTrigger aria-label="Period" className="w-full sm:w-44"><SelectValue /></SelectTrigger>
            <SelectContent>{TIMELINE_ORDER.map((p) => <SelectItem key={p} value={p}>{TIMELINE_LABELS[p]}</SelectItem>)}</SelectContent>
          </Select>
        )}
        {!live && !searching && timeline === "custom" && (["from", "to"] as const).map((k) => (
          <Input key={k} type="date" aria-label={k === "from" ? "From" : "Until"} value={custom[k]} onChange={(e) => setCustom({ ...custom, [k]: e.target.value })} className="w-[47%] sm:w-40" />
        ))}
      </div>

      {source.isError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/50 bg-destructive/5 p-4 text-sm">
          {source.data ? "The newest documents could not be loaded, so this list may be old." : "The documents could not be loaded, so none are shown."}
          <Button size="sm" variant="outline" onClick={() => void source.refetch()}>Try again</Button>
        </div>
      )}
      {!source.data ? !source.isError && <p className="py-16 text-center text-sm text-muted-foreground">Loading the documents…</p>
        : visible.length === 0 ? (
          <p className="rounded-lg border bg-card px-4 py-12 text-center text-sm text-muted-foreground">
            {past.isPlaceholderData && !live ? "Loading the documents…" : searching ? "No document fits this search." : EMPTY[tab]}
          </p>
        ) : live ? sections.map(([title, note, rows]) => rows.length > 0 && (
          <section key={title} className="space-y-2">
            <h2 className="font-sans text-sm font-semibold">{title} <span className="ml-1 font-normal text-muted-foreground">{rows.length} · {note}</span></h2>
            {draw(rows.map((doc) => ({ doc })))}
          </section>
        )) : (
          <>
            {draw(visible.slice(0, shown))}
            {visible.length > shown && <Button variant="outline" className="w-full" onClick={() => setShown(shown + PAGE)}>Show more, {visible.length - shown} left</Button>}
          </>
        )}

      {openId && !editing && !money && !sending && !selling && !handing && (
        <DocumentDialog key={openId} id={openId} canSave={canSave} canSell={canSell} onSale={setSelling} onHandOver={setHanding} onClose={() => open(null)} onEdit={setEditing} onMoney={setMoney} onSend={(doc) => setSending({ doc, reminder: false })} onOpen={open} onChanged={changed} />
      )}
      {editing && settings && (
        <DocumentEditor doc={editing === "new" ? null : editing} vatRate={vatPercent(settings)} canAskDeposit={links.data === true} onClose={() => setEditing(null)}
          onSaved={(id) => { setEditing(null); changed(); open(id); }} />
      )}
      {sending && settings && <SendDialog {...sending} settings={settings} onClose={() => setSending(null)} onSent={changed} />}
      {selling && <SaleDialog doc={selling} onClose={() => setSelling(null)} onChangeDoc={() => { setEditing(selling); setSelling(null); }} onSaved={(sale) => { setSelling(null); changed(); if (sale) open(sale.invoice_id); }} />}
      {handing?.orders && <HandOverDialog order={handing.orders} goods={goodsLeft(handing)} onClose={() => setHanding(null)} onSaved={() => { setHanding(null); changed(); }} />}
      {money && <MoneyDialog doc={money} onClose={() => setMoney(null)} onSaved={() => { setMoney(null); changed(); }} />}
    </div>
  );
}
