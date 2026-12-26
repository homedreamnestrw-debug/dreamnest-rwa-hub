import { useMemo } from "react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { KpiCard } from "@/components/admin/reports/KpiCard";
import type { Granularity } from "@/components/admin/reports/useDateRange";
import { formatInt, formatRWF, pctDelta } from "@/lib/reportAggregations";
import type { Period, SalesSummary } from "@/lib/salesReport";
import { SalesChart, salesByBucket } from "./SalesChart";
import { BarList, CHART, compact, Empty, LEGEND, Panel } from "./shared";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const HOURS = Array.from({ length: 24 }, (_, h) => h);

export function SalesTab({ summary: s, previous, range, previousRange, granularity, statuses }: {
  summary: SalesSummary; previous: SalesSummary | null; range: Period; previousRange: Period; granularity: Granularity;
  /** Every order of the period by status, cancelled and unpaid ones included. */
  statuses: { label: string; value: number }[];
}) {
  const comparison = useMemo(() => {
    if (!previous) return null;
    const before = salesByBucket(previous, previousRange, granularity);
    return salesByBucket(s, range, granularity).map((d, i) => ({ label: d.label, now: d.total, before: before[i]?.total ?? 0 }));
  }, [s, previous, range, previousRange, granularity]);

  const channels = useMemo(() => (["in_store", "online"] as const).map((channel) => ({
    label: channel === "online" ? "Online" : "In store",
    value: s.sales.filter((x) => x.order.channel === channel).reduce((t, x) => t + x.value, 0),
  })), [s]);

  const heatmap = useMemo(() => {
    const grid = DAYS.map(() => HOURS.map(() => 0));
    s.sales.forEach(({ order, value }) => {
      const d = new Date(order.created_at);
      grid[d.getDay()][d.getHours()] += value;
    });
    return { grid, max: Math.max(1, ...grid.flat()) };
  }, [s]);

  const delta = (key: "orderCount" | "averageSale" | "itemCount" | "cancelledTotal") => (previous ? pctDelta(s[key], previous[key]) : null);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <KpiCard label="Orders" value={formatInt(s.orderCount)} delta={delta("orderCount")} />
        <KpiCard label="Average sale" value={formatRWF(s.averageSale)} delta={delta("averageSale")} />
        <KpiCard label="Items sold" value={formatInt(s.itemCount)} delta={delta("itemCount")} />
        <KpiCard label="Cancelled or refunded" value={formatRWF(s.cancelledTotal)} delta={delta("cancelledTotal")} invertDelta
          sub={`${formatInt(s.cancelledCount)} ${s.cancelledCount === 1 ? "order" : "orders"}`} />
      </div>

      <SalesChart summary={s} range={range} granularity={granularity} />

      {comparison && (
        <Panel title="Compared with the period before" note="RWF">
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={comparison} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
              <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11 }} minTickGap={18} />
              <YAxis width={44} tickLine={false} axisLine={false} tick={{ fontSize: 11 }} tickFormatter={compact} />
              <Tooltip formatter={(value: number, name: string) => [formatRWF(value), name]} />
              <Legend {...LEGEND} />
              <Line dataKey="before" name="Period before" stroke={CHART.previous} strokeWidth={2} strokeDasharray="5 4" dot={false} />
              <Line dataKey="now" name="This period" stroke={CHART.inStore} strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </Panel>
      )}

      <div className="grid items-start gap-3 lg:grid-cols-2">
        <Panel title="In store and online" note="Sales in RWF">
          {s.sales.length ? <BarList rows={channels} format={formatInt} /> : <Empty />}
        </Panel>
        <Panel title="Order status" note="Number of orders, unpaid and cancelled ones included">
          {statuses.length ? <BarList rows={statuses} format={formatInt} /> : <Empty />}
        </Panel>
      </div>

      <Panel title="Busiest days and hours" note={s.sales.length ? `Darker means more sales. The darkest hour is ${formatRWF(heatmap.max)}.` : undefined}>
        <div className="overflow-x-auto">
          <div className="grid min-w-[560px]" style={{ gridTemplateColumns: "2.25rem repeat(24, 1fr)", gap: 2 }}>
            <div />
            {HOURS.map((h) => <div key={h} className="text-center text-[10px] text-muted-foreground">{h}</div>)}
            {DAYS.flatMap((day, d) => [
              <div key={day} className="self-center text-[11px] text-muted-foreground">{day}</div>,
              ...HOURS.map((h) => {
                const value = heatmap.grid[d][h];
                return (
                  <div key={`${day}-${h}`} title={`${day} ${h}:00, ${formatRWF(value)}`} className="h-6 rounded-sm bg-muted"
                    style={value ? { backgroundColor: `hsl(25, 58%, ${88 - (value / heatmap.max) * 56}%)` } : undefined} />
                );
              }),
            ])}
          </div>
        </div>
      </Panel>
    </div>
  );
}
