import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { InventoryLedger } from "@/components/admin/reports/InventoryLedger";
import { KpiCard } from "@/components/admin/reports/KpiCard";
import { classifyHealth, StockHealthDialog, type HealthItem, type HealthStatus } from "@/components/admin/reports/StockHealthDialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatInt, formatRWF } from "@/lib/reportAggregations";
import { stockByProduct, type SaleItem, type StockRow } from "@/lib/salesReport";
import { CHART, compact, Empty, LEGEND, Panel } from "./shared";

interface Holding { name: string; quantity: number; value: number; cost: number }

function holdingsBy(rows: StockRow[], key: (r: StockRow) => string): Holding[] {
  const out = new Map<string, Holding>();
  rows.forEach((r) => {
    const h = out.get(key(r)) ?? { name: key(r), quantity: 0, value: 0, cost: 0 };
    h.quantity += r.quantity; h.value += r.value; h.cost += r.cost;
    out.set(h.name, h);
  });
  return [...out.values()];
}

export function StockTab({ stock, sold, branchName }: { stock: StockRow[]; sold: SaleItem[]; branchName: (id: string) => string }) {
  const [metric, setMetric] = useState<"value" | "quantity">("value");
  const [category, setCategory] = useState("all");
  const [health, setHealth] = useState<HealthStatus | null>(null);

  const categories = useMemo(() => [...new Set(stock.map((r) => r.product.category))].sort(), [stock]);
  const rows = useMemo(() => stock.filter((r) => category === "all" || r.product.category === category), [stock, category]);
  const products = useMemo(() => stockByProduct(rows), [rows]);

  const healthItems = useMemo<HealthItem[]>(() => {
    const units = new Map<string, number>();
    sold.forEach((i) => { if (i.product_id) units.set(i.product_id, (units.get(i.product_id) ?? 0) + i.quantity); });
    return products.map(({ product, quantity, value, cost }) => {
      const threshold = product.low_stock_threshold ?? 0;
      const soldUnits = units.get(product.id) ?? 0;
      return {
        id: product.id, name: product.name, category: product.category, stock: quantity, threshold, sold: soldUnits,
        // Average over the options, so that quantity × price is the real value.
        cost: quantity ? cost / quantity : 0, price: quantity ? value / quantity : product.price ?? 0,
        status: classifyHealth(quantity, threshold, soldUnits),
      };
    });
  }, [products, sold]);

  const count = (status: HealthStatus) => healthItems.filter((h) => h.status === status).length;
  const total = (key: "quantity" | "value" | "cost") => products.reduce((s, p) => s + p[key], 0);
  const soldUnits = healthItems.reduce((s, h) => s + h.sold, 0);
  const sellThrough = soldUnits + total("quantity") > 0 ? (soldUnits / (soldUnits + total("quantity"))) * 100 : 0;

  const descending = (a: Holding, b: Holding) => b[metric] - a[metric];
  const holdings: Holding[] = products.map((p) => ({ name: p.product.name, quantity: p.quantity, value: p.value, cost: p.cost }));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={category} onValueChange={setCategory}>
          <SelectTrigger className="w-[200px]" aria-label="Category"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            {categories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
          </SelectContent>
        </Select>
        <Tabs value={metric} onValueChange={(v) => setMetric(v as typeof metric)}>
          <TabsList><TabsTrigger value="value">RWF</TabsTrigger><TabsTrigger value="quantity">Quantity</TabsTrigger></TabsList>
        </Tabs>
        <span className="text-xs text-muted-foreground">Stock is as of now. Sold and slow stock follow the period above.</span>
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <KpiCard label="Value at selling price" value={formatRWF(total("value"))} sub={`${formatInt(products.length)} products`} />
        <KpiCard label="Value at cost" value={formatRWF(total("cost"))} sub={`Possible margin ${formatRWF(total("value") - total("cost"))}`} />
        <KpiCard label="Units in stock" value={formatInt(total("quantity"))} />
        <KpiCard label="Sell-through" value={`${sellThrough.toFixed(1)}%`} sub="Sold ÷ (sold + in stock)" />
        <KpiCard label="Healthy" value={formatInt(count("Healthy"))} sub="Tap to view" onClick={() => setHealth("Healthy")} />
        <KpiCard label="Low stock" value={formatInt(count("Low Stock"))} sub="Tap to view" onClick={() => setHealth("Low Stock")} />
        <KpiCard label="Out of stock" value={formatInt(count("Out of Stock"))} sub="Tap to view" onClick={() => setHealth("Out of Stock")} />
        <KpiCard label="No sales in period" value={formatInt(count("Dead Stock"))} sub="In stock. Tap to view" onClick={() => setHealth("Dead Stock")} />
      </div>

      <div className="grid items-start gap-3 xl:grid-cols-2">
        <Panel title="Stock by category"><Holdings rows={holdingsBy(rows, (r) => r.product.category).sort(descending).slice(0, 10)} metric={metric} /></Panel>
        <Panel title="Stock by branch"><Holdings rows={holdingsBy(rows, (r) => branchName(r.location_id)).sort(descending)} metric={metric} /></Panel>
        <Panel title="Largest holdings"><Holdings rows={[...holdings].sort(descending).slice(0, 12)} metric={metric} /></Panel>
        <Panel title="Smallest holdings" note="Products to restock or clear. Out-of-stock products are not listed.">
          <Holdings rows={holdings.filter((h) => h.quantity > 0).sort((a, b) => descending(b, a)).slice(0, 12)} metric={metric} />
        </Panel>
      </div>

      <InventoryLedger />
      <StockHealthDialog status={health} items={healthItems} onClose={() => setHealth(null)} />
    </div>
  );
}

function Holdings({ rows, metric }: { rows: Holding[]; metric: "value" | "quantity" }) {
  if (!rows.length) return <Empty>No stock here</Empty>;
  return (
    <ResponsiveContainer width="100%" height={60 + rows.length * (metric === "value" ? 36 : 28)}>
      <BarChart data={rows} layout="vertical" barCategoryGap={7} margin={{ top: 4, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid horizontal={false} stroke="hsl(var(--border))" />
        <XAxis type="number" tickLine={false} axisLine={false} tick={{ fontSize: 11 }} tickFormatter={compact} allowDecimals={false} />
        <YAxis type="category" dataKey="name" width={130} tickLine={false} axisLine={false} tick={{ fontSize: 11 }} />
        <Tooltip cursor={{ fill: "hsl(var(--muted))" }} formatter={(value: number, name: string) => [metric === "value" ? formatRWF(value) : formatInt(value), name]} />
        <Legend {...LEGEND} />
        {metric === "value"
          ? [
            <Bar key="value" dataKey="value" name="At selling price" fill={CHART.inStore} radius={[0, 3, 3, 0]} />,
            <Bar key="cost" dataKey="cost" name="At cost" fill={CHART.stock} radius={[0, 3, 3, 0]} />,
          ]
          : <Bar dataKey="quantity" name="Units" fill={CHART.inStore} radius={[0, 3, 3, 0]} />}
      </BarChart>
    </ResponsiveContainer>
  );
}
