import { KpiCard } from "@/components/admin/reports/KpiCard";
import type { Granularity } from "@/components/admin/reports/useDateRange";
import { methodLabel } from "@/lib/pos";
import { formatInt, formatRWF, pctDelta } from "@/lib/reportAggregations";
import type { Catalog, Period, SalesSummary, StockRow } from "@/lib/salesReport";
import { cn } from "@/lib/utils";
import { AttentionCard } from "./AttentionCard";
import { GoalCard } from "./GoalCard";
import { SalesChart } from "./SalesChart";
import { BarList, Empty, Panel } from "./shared";

const orders = (n: number) => `${formatInt(n)} ${n === 1 ? "order" : "orders"}`;

export function OverviewTab({ summary: s, previous, range, granularity, catalog, stock, branch, branchName }: {
  summary: SalesSummary; previous: SalesSummary | null; range: Period; granularity: Granularity;
  catalog: Catalog; stock: StockRow[]; branch: string | null; branchName: (id: string) => string;
}) {
  const delta = (key: "salesTotal" | "received" | "grossProfit") => (previous ? pctDelta(s[key], previous[key]) : null);
  const owedParts = [
    s.waitingCount > 0 && `${formatInt(s.waitingCount)} online not yet paid`,
    s.creditCount > 0 && `${formatInt(s.creditCount)} on credit`,
  ].filter(Boolean);
  const lines: [string, number][] = [
    ["Sales", s.salesTotal], ["Product costs", -s.productCosts], ["Expenses", -s.expenses], ["Left at the end", s.netProfit],
  ];
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <KpiCard label="Sales" value={formatRWF(s.salesTotal)} delta={delta("salesTotal")} sub={orders(s.orderCount)} />
        <KpiCard label="Money received" value={formatRWF(s.received)} delta={delta("received")}
          sub={s.eGiftSold > 0 ? `${formatRWF(s.eGiftSold)} from eGift Cards` : "On the day it came in"} />
        <KpiCard label="Still to collect" value={formatRWF(s.toCollect)} sub={owedParts.join(", ") || "Nothing open"} />
        <KpiCard label="Profit after product costs" value={formatRWF(s.grossProfit)} delta={delta("grossProfit")}
          sub={`${s.margin.toFixed(0)}% of sales${s.missingCosts ? ` · ${s.missingCosts} without a cost` : ""}`} />
      </div>

      <div className="grid gap-3 lg:grid-cols-[1.55fr_1fr]">
        <SalesChart className="order-2 lg:order-1" summary={s} range={range} granularity={granularity} />
        <div className="order-1 min-w-0 lg:order-2">
          <AttentionCard catalog={catalog} stock={stock} branch={branch} branchName={branchName} />
        </div>
      </div>

      <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
        <Panel title="How the money came in" note="RWF received">
          {s.receivedByMethod.length
            ? <BarList rows={s.receivedByMethod.map((r) => ({ label: methodLabel(r.method), value: r.amount }))} format={formatInt} />
            : <Empty>No money received in this period</Empty>}
        </Panel>
        <Panel title="From sales to profit" note={branch ? "Only expenses recorded for this branch" : "RWF"}>
          <dl className="divide-y text-sm">
            {lines.map(([label, value], i) => (
              <div key={label} className={cn("flex justify-between py-2", i === lines.length - 1 && "font-semibold")}>
                <dt>{label}</dt><dd className="tabular-nums">{value < 0 ? `− ${formatInt(-value)}` : formatInt(value)}</dd>
              </div>
            ))}
          </dl>
          {s.missingCosts > 0 && (
            <p className="mt-1 text-xs text-amber-800">
              {s.missingCosts === 1 ? "1 sold product has" : `${formatInt(s.missingCosts)} sold products have`} no cost price, so the real profit is lower.
            </p>
          )}
          {s.stockPayments > 0 && (
            <p className="mt-1 text-xs text-muted-foreground">{formatRWF(s.stockPayments)} was paid for stock. It counts as product costs when the goods sell.</p>
          )}
          {s.vat > 0 && <p className="mt-1 text-xs text-muted-foreground">Sales include {formatRWF(s.vat)} VAT.</p>}
        </Panel>
        <GoalCard />
      </div>
    </div>
  );
}
