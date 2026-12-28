import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CHART, compact, Empty, Panel } from "@/components/admin/analytics/shared";
import type { Granularity } from "@/components/admin/reports/useDateRange";
import type { Expense } from "@/lib/expenses";
import { bucketKey, bucketLabel, emptyBuckets, formatRWF } from "@/lib/reportAggregations";
import type { Period } from "@/lib/salesReport";

const TITLES: Record<Granularity, string> = { day: "Costs per day", week: "Costs per week", month: "Costs per month" };

/** @param rows running costs only */
export function CostsChart({ rows, range, granularity }: { rows: Expense[]; range: Period; granularity: Granularity }) {
  const data = useMemo(() => {
    const buckets = emptyBuckets(range.from, range.to, granularity);
    rows.forEach((e) => {
      const key = bucketKey(new Date(`${e.expense_date}T12:00:00`), granularity);
      if (key in buckets) buckets[key] += Number(e.amount);
    });
    return Object.entries(buckets).map(([key, amount]) => ({ label: bucketLabel(key, granularity), amount }));
  }, [rows, range, granularity]);
  return (
    <Panel title={TITLES[granularity]} note="RWF">
      {rows.length ? (
        <ResponsiveContainer width="100%" height={270}>
          <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barCategoryGap="25%">
            <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
            <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={12} minTickGap={16} />
            <YAxis tickFormatter={compact} tickLine={false} axisLine={false} fontSize={12} width={44} />
            <Tooltip formatter={(v: number) => [formatRWF(v), "Costs"]} cursor={{ fill: "hsl(var(--muted))" }} />
            <Bar dataKey="amount" fill={CHART.inStore} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      ) : <Empty>No costs in this period</Empty>}
    </Panel>
  );
}
