import { format, parseISO } from "date-fns";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DUE_SOON_DAYS, type Debtor } from "@/lib/credit";
import { formatInt } from "@/lib/reportAggregations";

const State = ({ d }: { d: Debtor }) => {
  if (!d.owed) return <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-xs font-medium text-emerald-900">Paid</span>;
  const tag = "whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium";
  if (d.late > 0) return <span className={`${tag} bg-red-100 text-red-900`}>{d.late} {d.late === 1 ? "day" : "days"} late</span>;
  if (d.late === 0) return <span className={`${tag} bg-amber-100 text-amber-900`}>Due today</span>;
  return d.late >= -DUE_SOON_DAYS
    ? <span className={`${tag} bg-amber-100 text-amber-900`}>Due this week</span>
    : <span className={`${tag} bg-emerald-100 text-emerald-900`}>On time</span>;
};
const payBy = (d: Debtor) => (d.due ? format(parseISO(d.due), "d MMM yyyy") : "");
const lastPaid = (d: Debtor) => (d.lastPayment ? `${format(new Date(d.lastPayment.at), "d MMM")}, ${formatInt(d.lastPayment.amount)}` : "None yet");

export function DebtorList({ rows, ready, onOpen, onPay, onRemind }: { rows: Debtor[]; ready: boolean; onOpen: (d: Debtor) => void; onPay: (d: Debtor) => void; onRemind?: (d: Debtor) => void }) {
  const actions = (d: Debtor) => d.owed > 0 && (
    <div className="flex justify-end gap-2">
      {onRemind && <Button size="sm" variant="ghost" onClick={() => onRemind(d)}>Remind</Button>}
      {ready && <Button size="sm" variant="outline" onClick={() => onPay(d)}>Take payment</Button>}
    </div>
  );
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
              <TableHead>Pay by</TableHead><TableHead /><TableHead>Last payment</TableHead><TableHead className="w-56" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((d) => (
              <TableRow key={d.key}>
                <TableCell className="max-w-[16rem]">{name(d)}</TableCell>
                <TableCell className="text-right font-semibold tabular-nums">{formatInt(d.owed)}</TableCell>
                <TableCell className="text-right tabular-nums">{d.open.length}</TableCell>
                <TableCell className="whitespace-nowrap">{payBy(d)}</TableCell>
                <TableCell><State d={d} /></TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">{lastPaid(d)}</TableCell>
                <TableCell className="text-right">{actions(d)}</TableCell>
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
              <div className="shrink-0 space-y-1 text-right"><p className="font-semibold tabular-nums">{formatInt(d.owed)}</p><State d={d} /></div>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">{d.due ? `Pay by ${payBy(d)}` : `Last payment: ${lastPaid(d)}`}</span>{actions(d)}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
