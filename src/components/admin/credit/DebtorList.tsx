import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { LATE_CREDIT_DAYS, type Debtor } from "@/lib/credit";
import { formatInt } from "@/lib/reportAggregations";

const Age = ({ d }: { d: Debtor }) => {
  if (!d.owed) return <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-xs font-medium text-emerald-900">Paid</span>;
  const label = d.age === 0 ? "Today" : `${d.age} ${d.age === 1 ? "day" : "days"}`;
  return d.age > LATE_CREDIT_DAYS
    ? <span className="whitespace-nowrap rounded bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-900">{label}</span>
    : <span className="whitespace-nowrap">{label}</span>;
};
const lastPaid = (d: Debtor) => (d.lastPayment ? `${format(new Date(d.lastPayment.at), "d MMM")}, ${formatInt(d.lastPayment.amount)}` : "None yet");

export function DebtorList({ rows, ready, onOpen, onPay }: { rows: Debtor[]; ready: boolean; onOpen: (d: Debtor) => void; onPay: (d: Debtor) => void }) {
  const pay = (d: Debtor) => ready && d.owed > 0 && <Button size="sm" variant="outline" onClick={() => onPay(d)}>Take payment</Button>;
  const name = (d: Debtor) => (
    <button type="button" className="block max-w-full text-left" onClick={() => onOpen(d)}>
      <span className="block truncate font-medium underline-offset-4 hover:underline">{d.name}</span>
      <span className="block truncate text-xs text-muted-foreground">{d.phone ?? d.email ?? "No phone number"}</span>
    </button>
  );
  return (
    <>
      {/* Computer */}
      <div className="hidden rounded-lg border bg-card md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Customer</TableHead><TableHead className="text-right">Owes</TableHead><TableHead className="text-right">Open sales</TableHead>
              <TableHead>Oldest sale</TableHead><TableHead>Last payment</TableHead><TableHead className="w-36" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((d) => (
              <TableRow key={d.key}>
                <TableCell className="max-w-[16rem]">{name(d)}</TableCell>
                <TableCell className="text-right font-semibold tabular-nums">{formatInt(d.owed)}</TableCell>
                <TableCell className="text-right tabular-nums">{d.open.length}</TableCell>
                <TableCell><Age d={d} /></TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">{lastPaid(d)}</TableCell>
                <TableCell className="text-right">{pay(d)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {/* Phone */}
      <ul className="space-y-2 md:hidden">
        {rows.map((d) => (
          <li key={d.key} className="rounded-lg border bg-card p-3 text-sm">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">{name(d)}</div>
              <div className="shrink-0 space-y-1 text-right"><p className="font-semibold tabular-nums">{formatInt(d.owed)}</p><Age d={d} /></div>
            </div>
            <div className="mt-2 flex items-center justify-between gap-3">
              <span className="text-xs text-muted-foreground">Last payment: {lastPaid(d)}</span>{pay(d)}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
