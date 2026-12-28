import { Fragment, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRightLeft, ChevronDown, ChevronRight, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ProductThumb } from "@/components/ui/product-thumb";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/contexts/AuthContext";
import { cn, visibleImages } from "@/lib/utils";
import { buildStockGroups, filterGroups, groupSummary, loadStock, STATUS_LABELS, statusCount, STOCK_QUERY, type StockBranch, type StockGroup, type StockLine, type StockStatus } from "@/lib/stock";
import { ChangeStockDialog } from "./ChangeStockDialog";
import { MoveStockDialog } from "./MoveStockDialog";
import { MovesOnTheWay } from "./MovesOnTheWay";
import { ChipButton } from "./ChipButton";

const TONE: Record<StockStatus, string> = {
  good: "bg-green-100 text-green-900", low: "bg-amber-100 text-amber-900", sold_out: "bg-red-100 text-red-900",
  empty_main: "bg-sky-100 text-sky-900", not_selling: "bg-muted text-muted-foreground", inactive: "bg-muted text-muted-foreground",
};

/** `menu` holds import, export and reports. */
export function StockList({ menu }: { menu?: ReactNode }) {
  const { isBranchLocked, assignedLocationId } = useAuth();
  const { data, isLoading, error, refetch } = useQuery({ queryKey: STOCK_QUERY, queryFn: loadStock, refetchOnMount: "always" });
  const [search, setSearch] = useState("");
  const [chosenBranch, setBranch] = useState<string | null>(null);
  const branch = chosenBranch ?? (isBranchLocked && assignedLocationId ? assignedLocationId : "all");
  // The Dashboard, Calendar and notifications open this page with ?view=low-stock.
  const [statuses, setStatuses] = useState<Set<StockStatus>>(() =>
    new Set(new URLSearchParams(window.location.search).get("view") === "low-stock" ? ["sold_out", "low"] : []));
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  const [changing, setChanging] = useState<StockLine | null>(null);
  const [moving, setMoving] = useState<{ line: StockLine | null; to?: string } | null>(null);

  const branches = useMemo(() => data?.branches ?? [], [data]);
  const main = branch === "all" ? branches[0]?.id ?? null : branch;
  const mainName = branches.find((b) => b.id === main)?.name ?? "";
  const groups = useMemo(() => (data ? buildStockGroups(data, main) : []), [data, main]);
  const shown = useMemo(() => filterGroups(groups, search, statuses), [groups, search, statuses]);
  const narrowed = !!search.trim() || statuses.size > 0;
  const columns = branch === "all" ? branches : branches.filter((b) => b.id === branch);
  const wholeShop = branches.length > 1;

  if (isLoading) return <p className="py-16 text-center text-muted-foreground">Loading stock...</p>;
  if (error || !data) {
    return (
      <div className="py-16 text-center text-muted-foreground">
        <p>The stock could not be loaded.</p>
        <Button variant="outline" className="mt-3" onClick={() => refetch()}>Try again</Button>
      </div>
    );
  }

  const label = (s: StockStatus) => (s === "empty_main" ? `Empty in ${mainName}` : STATUS_LABELS[s]);
  const toggle = (s: StockStatus) => setStatuses((old) => {
    const next = new Set(old);
    if (!next.delete(s)) next.add(s);
    return next;
  });
  const tag = (s: StockStatus) => <span className={cn("inline-block whitespace-nowrap rounded-md px-2 py-1 text-xs font-semibold", TONE[s])}>{label(s)}</span>;
  const isOpen = (g: StockGroup) => opened[g.product.id] ?? narrowed;
  const groupTag = (g: StockGroup) =>
    g.lines.every((l) => l.status === g.lines[0].status) ? tag(g.lines[0].status)
      : g.lines.some((l) => l.status === "sold_out" || l.status === "low")
        ? <span className={cn("inline-block whitespace-nowrap rounded-md px-2 py-1 text-xs font-semibold", TONE.sold_out)}>Check options</span>
        : tag(g.lines.find((l) => l.status === "empty_main")?.status ?? "good");
  const thumb = (g: StockGroup) => <ProductThumb src={visibleImages(g.product as any)[0]} alt={g.product.name} className="h-10 w-10" />;
  const quantity = (q: number) => <span className={cn("tabular-nums", q <= 0 && "font-semibold text-destructive")}>{q}</span>;
  // An empty store room is normal; an empty shop floor or nothing at all is not.
  const branchQuantity = (at: Record<string, number>, id: string) =>
    id === main ? quantity(at[id] ?? 0) : <span className={cn("tabular-nums", !at[id] && "text-muted-foreground")}>{at[id] ?? 0}</span>;
  const elsewhere = (l: StockLine, all: StockBranch[]) =>
    all.filter((b) => b.id !== main && (l.at[b.id] ?? 0) > 0).map((b) => `${l.at[b.id]} in ${b.name}`).join(", ");
  const onTheWay = (l: StockLine) => (l.moving > 0 ? `${l.moving} on the way` : "");
  const canBring = (l: StockLine) => l.status === "empty_main";

  const line = (l: StockLine, nested: boolean, g: StockGroup) => (
    <TableRow key={l.key} className={nested ? "bg-muted/30" : ""}>
      <TableCell className={nested ? "!pl-16" : ""}>
        {nested ? <span>{l.option?.variant_name}{l.moving > 0 && <span className="block text-xs text-muted-foreground">{onTheWay(l)}</span>}</span> : (
          <div className="flex items-center gap-3">{thumb(g)}
            <span><span className="block font-medium">{g.product.name}</span>{(l.option || l.moving > 0) && <span className="text-xs text-muted-foreground">{[l.option?.variant_name, onTheWay(l)].filter(Boolean).join(" · ")}</span>}</span>
          </div>
        )}
      </TableCell>
      {columns.map((b) => <TableCell key={b.id} className="text-right">{branchQuantity(l.at, b.id)}</TableCell>)}
      {wholeShop && <TableCell className="text-right font-semibold">{quantity(l.total)}</TableCell>}
      <TableCell className="text-right tabular-nums text-muted-foreground">{l.product.low_stock_threshold}</TableCell>
      <TableCell className="text-right tabular-nums">{l.sold30}</TableCell>
      <TableCell className="whitespace-nowrap text-right tabular-nums">{l.daysLeft === null ? "" : `${l.daysLeft} day${l.daysLeft === 1 ? "" : "s"}`}</TableCell>
      <TableCell className="text-right">
        {canBring(l) ? <button type="button" onClick={() => setMoving({ line: l, to: main ?? undefined })} title={`Bring some to ${mainName}`}>{tag(l.status)}</button> : tag(l.status)}
      </TableCell>
      <TableCell className="text-right"><Button variant="outline" size="sm" onClick={() => setChanging(l)}>Change</Button></TableCell>
    </TableRow>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-56">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input placeholder="Search product, option or SKU" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10" />
        </div>
        {wholeShop && (
          <Select value={branch} onValueChange={setBranch}>
            <SelectTrigger className="w-full sm:w-48" aria-label="Branch"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All branches</SelectItem>
              {branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        {wholeShop && (
          <Button variant="outline" className="flex-1 sm:flex-none" onClick={() => setMoving({ line: null })}>
            <ArrowRightLeft className="mr-2 h-4 w-4" /> Move stock
          </Button>
        )}
        {menu}
      </div>

      {!!data.transfers?.length && <MovesOnTheWay transfers={data.transfers} branches={branches} />}

      <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
        <ChipButton on={statuses.size === 0} onClick={() => setStatuses(new Set())}>All {groups.length}</ChipButton>
        {(["sold_out", "low", ...(wholeShop ? ["empty_main"] : []), "not_selling"] as StockStatus[]).map((s) => (
          <ChipButton key={s} on={statuses.has(s)} onClick={() => toggle(s)}>{label(s)} {statusCount(groups, s)}</ChipButton>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="rounded-lg border bg-card py-12 text-center text-muted-foreground">
          {narrowed ? "Nothing here matches." : "No products yet."}
        </p>
      ) : (
        <>
          {/* Computer */}
          <div className="hidden rounded-lg border bg-card lg:block">
            <Table className="[&_td]:py-2.5 [&_td]:px-3 [&_th]:px-3">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-1/3">Product</TableHead>
                  {columns.map((b) => <TableHead key={b.id} className="text-right">{b.name}</TableHead>)}
                  {wholeShop && <TableHead className="text-right">Total</TableHead>}
                  <TableHead className="whitespace-nowrap text-right">Alert at</TableHead>
                  <TableHead className="whitespace-nowrap text-right">Sold in 30 days</TableHead>
                  <TableHead className="text-right">Lasts</TableHead>
                  <TableHead />
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((g) => !g.lines[0].option ? line(g.lines[0], false, g) : (
                  <Fragment key={g.product.id}>
                    <TableRow className="cursor-pointer" onClick={() => setOpened({ ...opened, [g.product.id]: !isOpen(g) })}>
                      <TableCell>
                        <button type="button" aria-expanded={isOpen(g)} className="flex items-center gap-3 text-left">
                          {thumb(g)}
                          <span>
                            <span className="flex items-center gap-1 font-medium">{g.product.name}
                              {isOpen(g) ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
                            </span>
                            <span className="block text-xs text-muted-foreground">{groupSummary(g)}</span>
                          </span>
                        </button>
                      </TableCell>
                      {columns.map((b) => <TableCell key={b.id} className="text-right">{branchQuantity(g.at, b.id)}</TableCell>)}
                      {wholeShop && <TableCell className="text-right font-semibold">{quantity(g.total)}</TableCell>}
                      <TableCell />
                      <TableCell className="text-right tabular-nums">{g.sold30}</TableCell>
                      <TableCell />
                      <TableCell className="text-right">{groupTag(g)}</TableCell>
                      <TableCell />
                    </TableRow>
                    {isOpen(g) && g.lines.map((l) => line(l, true, g))}
                  </Fragment>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Phone and tablet */}
          <ul className="divide-y rounded-lg border bg-card lg:hidden">
            {shown.map((g) => {
              const single = !g.lines[0].option;
              const head = (
                <>
                  {thumb(g)}
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium leading-snug">{g.product.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {single ? [elsewhere(g.lines[0], branches), onTheWay(g.lines[0]), g.lines[0].sold30 ? `${g.lines[0].sold30} sold in 30 days` : ""].filter(Boolean).join(" · ") : groupSummary(g)}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-lg font-semibold leading-none">{quantity(branch === "all" ? g.total : g.at[branch] ?? 0)}</span>
                    {groupTag(g)}
                  </span>
                </>
              );
              return (
                <li key={g.product.id}>
                  <button type="button" className="flex w-full items-center gap-3 px-3 py-3 text-left" aria-expanded={single ? undefined : isOpen(g)}
                    onClick={() => (single ? setChanging(g.lines[0]) : setOpened({ ...opened, [g.product.id]: !isOpen(g) }))}>
                    {head}
                  </button>
                  {!single && isOpen(g) && (
                    <ul className="divide-y border-t bg-muted/30">
                      {g.lines.map((l) => (
                        <li key={l.key}>
                          <button type="button" className="flex w-full items-center gap-3 py-2.5 pl-[4.25rem] pr-3 text-left" onClick={() => setChanging(l)}>
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm">{l.option!.variant_name}</span>
                              <span className="block text-xs text-muted-foreground">{[elsewhere(l, branches), onTheWay(l), l.sold30 ? `${l.sold30} sold in 30 days` : ""].filter(Boolean).join(" · ")}</span>
                            </span>
                            <span className="font-semibold">{quantity(branch === "all" ? l.total : l.at[branch] ?? 0)}</span>
                            {tag(l.status)}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-muted-foreground">The label follows the weakest size or colour, so a sold-out option is never hidden behind a good total.</p>
        </>
      )}

      {changing && (
        <ChangeStockDialog line={changing} branches={isBranchLocked ? branches.filter((b) => b.id === assignedLocationId) : branches} startAt={main}
          onMove={wholeShop ? () => { setMoving({ line: changing }); setChanging(null); } : undefined} onClose={() => setChanging(null)} />
      )}
      {moving && <MoveStockDialog groups={groups} branches={branches} start={moving.line} startTo={moving.to} onClose={() => setMoving(null)} />}
    </div>
  );
}
