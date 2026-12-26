import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Granularity } from "@/components/admin/reports/useDateRange";
import { bucketKey, bucketLabel, emptyBuckets, formatRWF } from "@/lib/reportAggregations";
import type { Period, SalesSummary } from "@/lib/salesReport";
import { CHART, compact, Empty, Panel } from "./shared";

const TITLES: Record<Granularity, string> = { day: "Sales per day", week: "Sales per week", month: "Sales per month" };

export function salesByBucket(summary: SalesSummary, range: Period, granularity: Granularity) {
  const inStore = emptyBuckets(range.from, range.to, granularity);
  const online = { ...inStore };
  const orders = { ...inStore };
  summary.sales.forEach(({ order, value }) => {
    const key = bucketKey(new Date(order.created_at), granularity);
    if (!(key in inStore)) return;
    (order.channel === "online" ? online : inStore)[key] += value;
    orders[key] += 1;
  });
  return Object.keys(inStore).map((key) => ({
    label: bucketLabel(key, granularity), inStore: inStore[key], online: online[key], total: inStore[key] + online[key], orders: orders[key],
  }));
}

export function SalesChart({ summary, range, granularity, className }: {
  summary: SalesSummary; range: Period; granularity: Granularity; className?: string;
}) {
  const data = useMemo(() => salesByBucket(summary, range, granularity), [summary, range, granularity]);
  const total = (channel: "inStore" | "online") => data.reduce((s, d) => s + d[channel], 0);
  return (
    <Panel
      className={className} title={TITLES[granularity]} note="RWF"
      action={
        <div className="flex gap-4 text-xs">
          {([["In store", "inStore"], ["Online", "online"]] as const).map(([label, key]) => (
            <span key={key} className="flex items-center gap-1.5">
              <i className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: CHART[key] }} />{label} {compact(total(key))}
            </span>
          ))}
        </div>
      }
    >
      {summary.sales.length ? (
        <ResponsiveContainer width="100%" height={270}>
          <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barCategoryGap="25%">
            <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11 }} minTickGap={18} />
            <YAxis width={44} tickLine={false} axisLine={false} tick={{ fontSize: 11 }} tickFormatter={compact} />
            <Tooltip
              cursor={{ fill: "hsl(var(--muted))" }}
              formatter={(value: number, name: string) => [formatRWF(value), name]}
              labelFormatter={(label, rows) => `${label} · ${rows?.[0]?.payload?.orders ?? 0} orders`}
            />
            <Bar dataKey="inStore" name="In store" stackId="sales" fill={CHART.inStore} stroke="hsl(var(--card))" maxBarSize={28} />
            <Bar dataKey="online" name="Online" stackId="sales" fill={CHART.online} stroke="hsl(var(--card))" radius={[3, 3, 0, 0]} maxBarSize={28} />
          </BarChart>
        </ResponsiveContainer>
      ) : <Empty>No sales in this period</Empty>}
    </Panel>
  );
}
