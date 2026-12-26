import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatInt, formatRWF } from "@/lib/reportAggregations";
import type { SoldRow } from "./soldRows";
import { CHART, compact, Empty, LEGEND, Panel } from "./shared";

export function ProductsTab({ products, categories }: { products: SoldRow[]; categories: SoldRow[] }) {
  const [mode, setMode] = useState<"value" | "qty">("value");
  const top = useMemo(() => {
    const key = mode === "value" ? "sales" : "quantity";
    return products.filter((p) => p.quantity > 0).sort((a, b) => b[key] - a[key]).slice(0, 10);
  }, [products, mode]);
  const topCategories = useMemo(() => [...categories].sort((a, b) => b.sales - a.sales).slice(0, 8), [categories]);
  return (
    <div className="grid items-start gap-3 xl:grid-cols-2">
      <Panel title="Best-selling products" note="Before discounts on the whole sale"
        action={
          <Tabs value={mode} onValueChange={(v) => setMode(v as typeof mode)}>
            <TabsList className="h-8"><TabsTrigger value="value" className="text-xs">RWF</TabsTrigger><TabsTrigger value="qty" className="text-xs">Quantity</TabsTrigger></TabsList>
          </Tabs>
        }>
        <SoldAndStock rows={top} mode={mode} />
      </Panel>
      <Panel title="Categories" note="Sales next to the stock you hold, at selling price">
        <SoldAndStock rows={topCategories} mode="value" />
      </Panel>
    </div>
  );
}

function SoldAndStock({ rows, mode }: { rows: SoldRow[]; mode: "value" | "qty" }) {
  if (!rows.length) return <Empty />;
  const money = mode === "value";
  return (
    <ResponsiveContainer width="100%" height={60 + rows.length * 38}>
      <BarChart data={rows} layout="vertical" barCategoryGap={8} margin={{ top: 4, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid horizontal={false} stroke="hsl(var(--border))" />
        <XAxis type="number" tickLine={false} axisLine={false} tick={{ fontSize: 11 }} tickFormatter={compact} allowDecimals={false} />
        <YAxis type="category" dataKey="name" width={130} tickLine={false} axisLine={false} tick={{ fontSize: 11 }} />
        <Tooltip cursor={{ fill: "hsl(var(--muted))" }} formatter={(value: number, name: string) => [money ? formatRWF(value) : formatInt(value), name]} />
        <Legend {...LEGEND} />
        <Bar dataKey={money ? "sales" : "quantity"} name="Sold" fill={CHART.inStore} radius={[0, 3, 3, 0]} />
        <Bar dataKey={money ? "stockValue" : "stockQuantity"} name="In stock" fill={CHART.stock} radius={[0, 3, 3, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
