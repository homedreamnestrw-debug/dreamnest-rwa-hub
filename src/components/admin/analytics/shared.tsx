import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/** Same colour for the same thing on every chart. */
export const CHART = { inStore: "#87481d", online: "#00839e", previous: "#b8a899", stock: "#b8a899" };

export const compact = (n: number) =>
  Math.abs(n) >= 1_000_000 ? `${+(n / 1_000_000).toFixed(1)}M` : Math.abs(n) >= 1000 ? `${Math.round(n / 1000)}K` : String(Math.round(n));

export function Panel({ title, note, action, className, children }: {
  title: string; note?: ReactNode; action?: ReactNode; className?: string; children: ReactNode;
}) {
  return (
    <Card className={cn("min-w-0", className)}>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 space-y-0 p-4 pb-2">
        <div>
          <CardTitle className="text-base">{title}</CardTitle>
          {note && <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>}
        </div>
        {action}
      </CardHeader>
      <CardContent className="p-4 pt-1">{children}</CardContent>
    </Card>
  );
}

export const Empty = ({ children = "Nothing in this period" }: { children?: ReactNode }) => (
  <p className="py-8 text-center text-sm text-muted-foreground">{children}</p>
);

/** Ranked bars with the amount written out, so the order and size are clear without a legend. */
export function BarList({ rows, format, color = CHART.inStore }: {
  rows: { label: string; value: number }[]; format: (n: number) => string; color?: string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-2.5 pt-1">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[minmax(0,7rem)_1fr_auto] items-center gap-3 text-sm">
          <span className="truncate" title={r.label}>{r.label}</span>
          <span className="h-3.5 rounded-r" style={{ width: `${Math.max(0, r.value / max) * 100}%`, backgroundColor: color }} />
          <span className="font-semibold tabular-nums">{format(r.value)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Small legend with readable text; the coloured mark beside it carries the identity. */
export const LEGEND = {
  iconSize: 10,
  wrapperStyle: { fontSize: 12 },
  formatter: (label: string) => <span className="text-foreground">{label}</span>,
};
